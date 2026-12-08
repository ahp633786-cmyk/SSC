import { Injectable, Logger } from "@nestjs/common";
import * as argon2 from "argon2";
import { randomUUID } from "node:crypto";
import type { LoginInput, RegisterCoachInput, RegisterStudentInput, AuthTokens } from "@srp/contracts";
import { Prisma, RoleName } from "@srp/db";
import { env } from "../../config/env";
import { PrismaService } from "../../infra/prisma.service";
import { RedisService } from "../../infra/redis.service";
import { AuditService } from "../../common/audit.service";
import { randomToken, sha256 } from "../../common/crypto";
import { Errors } from "../../common/errors";
import { TokenService } from "./token.service";

// OWASP-recommended Argon2id parameters (64 MiB, 3 iterations, 1 lane).
const ARGON2_OPTS = { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 } as const;
// Pre-computed hash used to keep login timing equal for unknown emails.
const DUMMY_HASH_PROMISE = argon2.hash("timing-equaliser-not-a-password", ARGON2_OPTS);

export interface ClientContext { userAgent?: string; ipHash?: string; deviceFingerprint?: string }
export interface IssuedSession { tokens: AuthTokens; refreshToken: string; refreshExpiresAt: Date }

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  async registerStudent(input: RegisterStudentInput, ctx: ClientContext) {
    const user = await this.createUser(input.email, input.password, input.preferredLanguage, "STUDENT", (tx, userId) =>
      tx.studentProfile.create({
        data: {
          userId,
          fullName: input.fullName,
          stateCode: input.stateCode,
          category: input.category,
          dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : undefined,
        },
      }).then(() => undefined),
    );
    await this.audit.record({ actorId: user.id, actorRole: "STUDENT", action: "USER_REGISTERED", entityType: "user", entityId: user.id, ipHash: ctx.ipHash });
    return { userId: user.id, verificationToken: await this.issueEmailVerification(user.id) };
  }

  async registerCoach(input: RegisterCoachInput, ctx: ClientContext) {
    const slugBase = input.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "coach";
    const user = await this.createUser(input.email, input.password, input.preferredLanguage, "COACH", (tx, userId) =>
      tx.coachProfile.create({
        data: { userId, displayName: input.displayName, bio: input.bio, slug: `${slugBase}-${userId.slice(-6)}` },
      }).then(() => undefined),
    );
    await this.audit.record({ actorId: user.id, actorRole: "COACH", action: "COACH_REGISTERED", entityType: "user", entityId: user.id, ipHash: ctx.ipHash });
    return { userId: user.id, approvalStatus: "PENDING" as const, verificationToken: await this.issueEmailVerification(user.id) };
  }

  private async createUser(
    email: string,
    password: string,
    preferredLanguage: string,
    role: RoleName,
    profile: (tx: Prisma.TransactionClient, userId: string) => Promise<void>,
  ) {
    const passwordHash = await argon2.hash(password, ARGON2_OPTS);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const roleRow = await tx.role.findUniqueOrThrow({ where: { name: role } });
        const user = await tx.user.create({
          data: { email, passwordHash, preferredLanguage, roles: { create: { roleId: roleRow.id } } },
        });
        await profile(tx, user.id);
        await tx.consent.create({ data: { userId: user.id, purpose: "TERMS_AND_PRIVACY", version: "2026-11" } });
        return user;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw Errors.emailTaken();
      throw e;
    }
  }

  async login(input: LoginInput, ctx: ClientContext): Promise<IssuedSession> {
    const ipKey = ctx.ipHash ?? "unknown";
    if (!(await this.redis.allow(`login:ip:${ipKey}`, 5, 60)) || !(await this.redis.allow(`login:acct:${input.email}`, 10, 3600))) {
      throw Errors.rateLimited();
    }
    const user = await this.prisma.user.findUnique({ where: { email: input.email }, include: { roles: { include: { role: true } } } });
    const hash = user?.passwordHash ?? (await DUMMY_HASH_PROMISE);
    const ok = await argon2.verify(hash, input.password).catch(() => false);
    if (!user || !user.passwordHash || !ok || user.status !== "ACTIVE") {
      await this.audit.record({ actorId: user?.id, action: "LOGIN_FAILED", entityType: "user", entityId: user?.id, ipHash: ctx.ipHash });
      throw Errors.invalidCredentials();
    }
    if (argon2.needsRehash(user.passwordHash, ARGON2_OPTS)) {
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await argon2.hash(input.password, ARGON2_OPTS) } });
    }
    if (input.preferredLanguage && input.preferredLanguage !== user.preferredLanguage) {
      await this.prisma.user.update({ where: { id: user.id }, data: { preferredLanguage: input.preferredLanguage } });
      user.preferredLanguage = input.preferredLanguage;
    }
    if (user.singleDeviceMode) {
      await this.prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.record({ actorId: user.id, action: "LOGIN_SUCCEEDED", entityType: "user", entityId: user.id, ipHash: ctx.ipHash });
    return this.issueSession(user.id, randomUUID(), { ...ctx, deviceFingerprint: input.deviceFingerprint });
  }

  /** Rotating refresh tokens with reuse detection: presenting a used token revokes the whole family. */
  async refresh(refreshToken: string, ctx: ClientContext): Promise<IssuedSession> {
    const session = await this.prisma.session.findUnique({ where: { refreshTokenHash: sha256(refreshToken) } });
    if (!session) throw Errors.unauthorized();
    if (session.revokedAt) {
      // Grace window: two tabs (or a reload mid-refresh) may present the same token within
      // seconds of its rotation. That is not theft, so continue the family instead of killing it.
      if (await this.redis.get(`rt:rotated:${session.id}`)) {
        if (session.expiresAt < new Date()) throw Errors.unauthorized();
        return this.issueSession(session.userId, session.familyId, { ...ctx, deviceFingerprint: session.deviceFingerprint ?? undefined });
      }
      await this.prisma.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.record({ actorId: session.userId, action: "REFRESH_TOKEN_REUSE", entityType: "session", entityId: session.id, ipHash: ctx.ipHash });
      throw Errors.unauthorized();
    }
    if (session.expiresAt < new Date()) throw Errors.unauthorized();
    await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    await this.redis.set(`rt:rotated:${session.id}`, "1", "EX", 30);
    return this.issueSession(session.userId, session.familyId, { ...ctx, deviceFingerprint: session.deviceFingerprint ?? undefined });
  }

  async logout(refreshToken: string | undefined) {
    if (!refreshToken) return;
    await this.prisma.session.updateMany({ where: { refreshTokenHash: sha256(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async issueSession(userId: string, familyId: string, ctx: ClientContext): Promise<IssuedSession> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: { include: { role: true } } } });
    if (user.status !== "ACTIVE") throw Errors.unauthorized();
    const refreshToken = randomToken(48);
    const refreshExpiresAt = new Date(Date.now() + env().REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const session = await this.prisma.session.create({
      data: {
        userId,
        familyId,
        refreshTokenHash: sha256(refreshToken),
        deviceFingerprint: ctx.deviceFingerprint,
        userAgent: ctx.userAgent?.slice(0, 300),
        ipHash: ctx.ipHash,
        expiresAt: refreshExpiresAt,
      },
    });
    const roles = user.roles.map((r) => r.role.name);
    const lang = user.preferredLanguage === "hi" ? "hi" : "en";
    const accessToken = await this.tokens.signAccessToken({ id: user.id, roles, sessionId: session.id, lang });
    return {
      refreshToken,
      refreshExpiresAt,
      tokens: {
        accessToken,
        accessTokenExpiresIn: env().ACCESS_TOKEN_TTL_SECONDS,
        user: { id: user.id, email: user.email, roles, preferredLanguage: lang, emailVerified: !!user.emailVerifiedAt },
      },
    };
  }

  async issueEmailVerification(userId: string): Promise<string> {
    const token = randomToken(32);
    await this.prisma.verificationToken.create({
      data: { userId, purpose: "EMAIL_VERIFY", tokenHash: sha256(token), expiresAt: new Date(Date.now() + 24 * 3_600_000) },
    });
    // The notifications worker emails `${APP_URL}/verify-email?token=...` in the user's language.
    return token;
  }

  async verifyEmail(token: string) {
    const row = await this.prisma.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.purpose !== "EMAIL_VERIFY" || row.usedAt || row.expiresAt < new Date()) throw Errors.unauthorized();
    await this.prisma.$transaction([
      this.prisma.verificationToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
  }

  /** Always succeeds from the caller's view, so it cannot be used to discover registered emails. */
  async forgotPassword(email: string) {
    if (!(await this.redis.allow(`forgot:${email}`, 3, 3600))) return;
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return;
    const token = randomToken(32);
    await this.prisma.verificationToken.create({
      data: { userId: user.id, purpose: "PASSWORD_RESET", tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
    });
    this.logger.log(`Password reset requested for user ${user.id}`); // token is emailed by the worker, never logged
  }

  async resetPassword(token: string, password: string) {
    const row = await this.prisma.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.purpose !== "PASSWORD_RESET" || row.usedAt || row.expiresAt < new Date()) throw Errors.unauthorized();
    const passwordHash = await argon2.hash(password, ARGON2_OPTS);
    await this.prisma.$transaction([
      this.prisma.verificationToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: row.userId }, data: { passwordHash } }),
      this.prisma.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.record({ actorId: row.userId, action: "PASSWORD_RESET", entityType: "user", entityId: row.userId });
  }
}
