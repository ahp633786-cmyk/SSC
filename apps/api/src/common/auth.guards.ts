import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { TokenService } from "../modules/auth/token.service";
import { PrismaService } from "../infra/prisma.service";
import { AuthUser, IS_PUBLIC, ROLES, RoleName } from "./auth.decorators";
import { Errors } from "./errors";

/** Global guard: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly tokens: TokenService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw Errors.unauthorized();
    req.user = await this.tokens.verifyAccessToken(header.slice(7));
    return true;
  }
}

/** Global guard: enforces @Roles(...) when present. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<RoleName[]>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (!required?.length) return true;
    const user = ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user || !required.some((r) => user.roles.includes(r))) throw Errors.forbidden();
    return true;
  }
}

/** Only approved coaches may publish or use AI generation. */
@Injectable()
export class CoachApprovedGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const user = ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user) throw Errors.unauthorized();
    const coach = await this.prisma.coachProfile.findUnique({ where: { userId: user.id }, select: { approvalStatus: true } });
    if (coach?.approvalStatus !== "APPROVED") throw Errors.coachNotApproved();
    return true;
  }
}
