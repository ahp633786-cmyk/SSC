import { Body, Controller, HttpCode, Post, Req, Res, Patch } from "@nestjs/common";
import type { Request, Response } from "express";
import {
  ForgotPasswordInput, LoginInput, RegisterCoachInput, RegisterStudentInput, ResetPasswordInput, UpdateLanguageInput,
} from "@srp/contracts";
import { z } from "zod";
import { env } from "../../config/env";
import { CurrentUser, Public, type AuthUser } from "../../common/auth.decorators";
import { hashIp, safeEqual } from "../../common/crypto";
import { Errors } from "../../common/errors";
import { zod } from "../../common/zod.pipe";
import { PrismaService } from "../../infra/prisma.service";
import { AuthService, type ClientContext, type IssuedSession } from "./auth.service";

// __Host- prefix: Secure, Path=/, no Domain - cannot be set or read by subdomains.
const REFRESH_COOKIE = env().NODE_ENV === "production" ? "__Host-srp_rt" : "srp_rt";
const CSRF_COOKIE = env().NODE_ENV === "production" ? "__Host-srp_csrf" : "srp_csrf";

const ctxOf = (req: Request): ClientContext => ({ userAgent: req.headers["user-agent"], ipHash: hashIp(req.ip) });

@Controller({ path: "auth", version: "1" })
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly prisma: PrismaService) {}

  @Public() @Post("register")
  register(@Body(zod(RegisterStudentInput)) body: RegisterStudentInput, @Req() req: Request) {
    return this.auth.registerStudent(body, ctxOf(req)).then(({ userId }) => ({ userId, verificationEmailSent: true }));
  }

  @Public() @Post("register/coach")
  registerCoach(@Body(zod(RegisterCoachInput)) body: RegisterCoachInput, @Req() req: Request) {
    return this.auth.registerCoach(body, ctxOf(req)).then(({ userId, approvalStatus }) => ({ userId, approvalStatus, verificationEmailSent: true }));
  }

  @Public() @Post("login") @HttpCode(200)
  async login(@Body(zod(LoginInput)) body: LoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.withCookies(res, await this.auth.login(body, ctxOf(req)));
  }

  /** CSRF: SameSite=Strict cookie + Origin allow-list + double-submit token header. */
  @Public() @Post("refresh") @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const origin = req.headers.origin;
    if (origin && !env().CORS_ORIGINS.includes(origin)) throw Errors.forbidden();
    const cookieCsrf: string | undefined = req.cookies?.[CSRF_COOKIE];
    const headerCsrf = req.headers["x-csrf-token"];
    if (!cookieCsrf || typeof headerCsrf !== "string" || !safeEqual(cookieCsrf, headerCsrf)) throw Errors.forbidden();
    const rt: string | undefined = req.cookies?.[REFRESH_COOKIE];
    if (!rt) throw Errors.unauthorized();
    return this.withCookies(res, await this.auth.refresh(rt, ctxOf(req)));
  }

  @Public() @Post("logout") @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, { path: "/" });
    res.clearCookie(CSRF_COOKIE, { path: "/" });
  }

  @Public() @Post("verify-email") @HttpCode(204)
  verifyEmail(@Body(zod(z.object({ token: z.string().min(20).max(128) }).strict())) body: { token: string }) {
    return this.auth.verifyEmail(body.token);
  }

  @Public() @Post("forgot-password") @HttpCode(202)
  async forgot(@Body(zod(ForgotPasswordInput)) body: z.infer<typeof ForgotPasswordInput>) {
    await this.auth.forgotPassword(body.email);
    return { ok: true };
  }

  @Public() @Post("reset-password") @HttpCode(204)
  reset(@Body(zod(ResetPasswordInput)) body: z.infer<typeof ResetPasswordInput>) {
    return this.auth.resetPassword(body.token, body.password);
  }

  @Patch("language")
  async setLanguage(@CurrentUser() user: AuthUser, @Body(zod(UpdateLanguageInput)) body: z.infer<typeof UpdateLanguageInput>) {
    await this.prisma.user.update({ where: { id: user.id }, data: { preferredLanguage: body.preferredLanguage } });
    return { preferredLanguage: body.preferredLanguage };
  }

  private withCookies(res: Response, s: IssuedSession) {
    const secure = env().NODE_ENV === "production";
    res.cookie(REFRESH_COOKIE, s.refreshToken, { httpOnly: true, secure, sameSite: "strict", path: "/", expires: s.refreshExpiresAt });
    const csrf = s.refreshToken.slice(0, 24) + Math.random().toString(36).slice(2, 10);
    res.cookie(CSRF_COOKIE, csrf, { httpOnly: false, secure, sameSite: "strict", path: "/", expires: s.refreshExpiresAt });
    return s.tokens;
  }
}
