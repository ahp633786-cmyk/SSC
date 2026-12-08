import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { z } from "zod";
import { AuditService } from "../../common/audit.service";
import { CurrentUser, Roles, type AuthUser } from "../../common/auth.decorators";
import { AppError, Errors } from "../../common/errors";
import { zod } from "../../common/zod.pipe";
import { PrismaService } from "../../infra/prisma.service";
import { CommerceModule } from "../commerce/commerce.module";
import { RevenueSplitService } from "../commerce/revenue-split.service";
import { AdminPortalController } from "./admin-portal.controller";
import { AdminOpsController, CatalogController } from "./admin-ops.controller";
import { AnalyticsService } from "./analytics.service";
import { FinanceService } from "./finance.service";

const Percent = z.number().min(0).max(100).multipleOf(0.01);
const SetDefaultSplit = z.object({ coachSharePercent: Percent, reason: z.string().trim().min(3).max(300) }).strict();
const SetCoachSplit = z.object({ coachSharePercent: Percent.nullable(), reason: z.string().trim().min(3).max(300) }).strict();
const Decision = z.object({ reason: z.string().trim().max(500).optional() }).strict();

@Controller({ path: "admin", version: "1" })
@Roles("ADMIN")
class AdminController {
  constructor(private readonly prisma: PrismaService, private readonly split: RevenueSplitService, private readonly audit: AuditService) {}

  // ── Revenue split (admin sets the coach share % dynamically) ──
  @Get("revenue-split")
  overview() { return this.split.overview(); }

  @Put("revenue-split/default")
  setDefault(@CurrentUser() u: AuthUser, @Body(zod(SetDefaultSplit)) b: z.infer<typeof SetDefaultSplit>) {
    return this.split.setDefault(u.id, b.coachSharePercent, b.reason);
  }

  @Put("coaches/:id/revenue-split")
  setCoach(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(SetCoachSplit)) b: z.infer<typeof SetCoachSplit>) {
    return this.split.setCoachOverride(u.id, id, b.coachSharePercent, b.reason);
  }

  // ── Coach approvals ──
  @Get("coaches")
  async coaches() {
    const rows = await this.prisma.coachProfile.findMany({
      where: { approvalStatus: "APPROVED" }, orderBy: { displayName: "asc" }, take: 500,
      select: { userId: true, displayName: true, revenueShareBps: true },
    });
    return rows.map((c) => ({ coachId: c.userId, displayName: c.displayName, overridePercent: c.revenueShareBps === null ? null : c.revenueShareBps / 100 }));
  }

  @Get("coaches/pending")
  pending() {
    return this.prisma.coachProfile.findMany({ where: { approvalStatus: "PENDING" }, include: { user: { select: { email: true, createdAt: true, emailVerifiedAt: true } } } });
  }

  @Post("coaches/:id/approve") @HttpCode(204)
  async approve(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    const c = await this.prisma.coachProfile.findUnique({ where: { userId: id } });
    if (!c) throw Errors.notFound("COACH");
    await this.prisma.coachProfile.update({ where: { userId: id }, data: { approvalStatus: "APPROVED", approvedById: u.id, approvedAt: new Date(), rejectionReason: null } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "COACH_APPROVED", entityType: "coach", entityId: id, before: { status: c.approvalStatus } });
  }

  @Post("coaches/:id/reject") @HttpCode(204)
  async reject(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(Decision)) b: z.infer<typeof Decision>) {
    const c = await this.prisma.coachProfile.findUnique({ where: { userId: id } });
    if (!c) throw Errors.notFound("COACH");
    await this.prisma.coachProfile.update({ where: { userId: id }, data: { approvalStatus: "REJECTED", rejectionReason: b.reason } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "COACH_REJECTED", entityType: "coach", entityId: id, after: { reason: b.reason } });
  }

  @Post("users/:id/suspend") @HttpCode(204)
  async suspend(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(Decision)) b: z.infer<typeof Decision>) {
    if (id === u.id) throw new AppError("CANNOT_SUSPEND_SELF");
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { status: "SUSPENDED" } }),
      this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "USER_SUSPENDED", entityType: "user", entityId: id, after: { reason: b.reason } });
  }

  // ── Dashboard metrics ──
  @Get("metrics/overview")
  async metrics() {
    const since = (days: number) => new Date(Date.now() - days * 86_400_000);
    const [students, coaches, pendingCoaches, newToday, activeAttempts, revenue30, byLanguage] = await Promise.all([
      this.prisma.userRole.count({ where: { role: { name: "STUDENT" } } }),
      this.prisma.coachProfile.count({ where: { approvalStatus: "APPROVED" } }),
      this.prisma.coachProfile.count({ where: { approvalStatus: "PENDING" } }),
      this.prisma.user.count({ where: { createdAt: { gte: since(1) } } }),
      this.prisma.attempt.count({ where: { status: "IN_PROGRESS" } }),
      this.prisma.order.aggregate({ where: { status: { in: ["PAID", "PARTIALLY_REFUNDED"] }, paidAt: { gte: since(30) } }, _sum: { totalPaise: true } }),
      this.prisma.user.groupBy({ by: ["preferredLanguage"], _count: { _all: true } }),
    ]);
    return {
      students, coaches, pendingCoaches, newRegistrationsToday: newToday, concurrentTestTakers: activeAttempts,
      revenueLast30DaysPaise: revenue30._sum.totalPaise ?? 0,
      usersByLanguage: Object.fromEntries(byLanguage.map((r) => [r.preferredLanguage, r._count._all])),
    };
  }
}

@Module({ imports: [CommerceModule], controllers: [AdminController, AdminPortalController, AdminOpsController, CatalogController], providers: [AnalyticsService, FinanceService] })
export class AdminModule {}
