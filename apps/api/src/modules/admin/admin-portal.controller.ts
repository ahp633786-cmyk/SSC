import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { Prisma } from "@srp/db";
import { z } from "zod";
import { AuditService } from "../../common/audit.service";
import { CurrentUser, Roles, type AuthUser } from "../../common/auth.decorators";
import { AppError, Errors } from "../../common/errors";
import { zod } from "../../common/zod.pipe";
import { PrismaService } from "../../infra/prisma.service";

const Search = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(["STUDENT", "COACH", "ADMIN"]).optional(),
  status: z.string().max(20).optional(),
}).strict();
const CouponInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/),
  type: z.enum(["PERCENT", "FLAT"]),
  value: z.number().int().positive(),
  minOrderPaise: z.number().int().min(0).default(0),
  maxUses: z.number().int().positive().nullable().default(null),
  perUserLimit: z.number().int().min(1).max(100).default(1),
  validFrom: z.string().datetime(),
  validTo: z.string().datetime(),
}).strict().refine((c) => c.type !== "PERCENT" || c.value <= 100, "Percent must be 1 to 100").refine((c) => c.validTo > c.validFrom, "End must be after start");
const Reason = z.object({ reason: z.string().trim().max(500).optional() }).strict();

/** Admin portal lists and actions. Every change is written to the audit log. */
@Controller({ path: "admin", version: "1" })
@Roles("ADMIN")
export class AdminPortalController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get("users")
  async users(@Query(zod(Search)) f: z.infer<typeof Search>) {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(f.q ? { OR: [{ email: { contains: f.q, mode: "insensitive" } }, { student: { fullName: { contains: f.q, mode: "insensitive" } } }, { coach: { displayName: { contains: f.q, mode: "insensitive" } } }] } : {}),
      ...(f.role ? { roles: { some: { role: { name: f.role } } } } : {}),
      ...(f.status === "ACTIVE" || f.status === "SUSPENDED" ? { status: f.status } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where, orderBy: { createdAt: "desc" }, take: 100,
        select: {
          id: true, email: true, status: true, createdAt: true, lastLoginAt: true, emailVerifiedAt: true, preferredLanguage: true,
          roles: { select: { role: { select: { name: true } } } },
          student: { select: { fullName: true, stateCode: true } },
          coach: { select: { displayName: true, approvalStatus: true } },
          _count: { select: { attempts: true, orders: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      total,
      users: rows.map((u) => ({
        id: u.id, email: u.email, status: u.status, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, emailVerified: !!u.emailVerifiedAt,
        language: u.preferredLanguage, roles: u.roles.map((r) => r.role.name),
        name: u.student?.fullName ?? u.coach?.displayName ?? null, state: u.student?.stateCode ?? null,
        coachStatus: u.coach?.approvalStatus ?? null, attempts: u._count.attempts, orders: u._count.orders,
      })),
    };
  }

  @Post("users/:id/restore") @HttpCode(204)
  async restore(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { deletedAt: true } });
    if (!user || user.deletedAt) throw Errors.notFound("USER");
    await this.prisma.user.update({ where: { id }, data: { status: "ACTIVE" } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "USER_RESTORED", entityType: "user", entityId: id });
  }

  @Get("coaches/all")
  async coaches(@Query("status", zod(z.enum(["PENDING", "APPROVED", "REJECTED", "SUSPENDED"]).optional())) status?: string) {
    const rows = await this.prisma.coachProfile.findMany({
      where: status ? { approvalStatus: status as "PENDING" } : {},
      orderBy: { user: { createdAt: "desc" } }, take: 300,
      select: {
        userId: true, displayName: true, approvalStatus: true, rejectionReason: true, revenueShareBps: true, approvedAt: true,
        user: { select: { email: true, createdAt: true, status: true, emailVerifiedAt: true } },
        _count: { select: { tests: true, questions: true } },
      },
    });
    const earned = await this.prisma.transaction.groupBy({ by: ["coachId"], where: { ledgerAccount: "coach_payable", coachId: { in: rows.map((r) => r.userId) } }, _sum: { amountPaise: true } });
    return rows.map((c) => ({
      coachId: c.userId, displayName: c.displayName, email: c.user.email, status: c.approvalStatus, rejectionReason: c.rejectionReason,
      userStatus: c.user.status, emailVerified: !!c.user.emailVerifiedAt, joinedAt: c.user.createdAt, approvedAt: c.approvedAt,
      overridePercent: c.revenueShareBps === null ? null : c.revenueShareBps / 100, tests: c._count.tests, questions: c._count.questions,
      earnedPaise: earned.find((e) => e.coachId === c.userId)?._sum.amountPaise ?? 0,
    }));
  }

  @Get("tests")
  async tests(@Query("status", zod(z.enum(["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"]).optional())) status?: string) {
    const rows = await this.prisma.test.findMany({
      where: status ? { status: status as "DRAFT" } : {}, orderBy: { createdAt: "desc" }, take: 300,
      select: {
        id: true, status: true, isFree: true, pricePaise: true, totalQuestions: true, durationSeconds: true, createdAt: true, publishedAt: true, languagesAvailable: true,
        translations: { select: { languageCode: true, title: true } }, coach: { select: { displayName: true } },
        exam: { select: { translations: { select: { languageCode: true, name: true } } } }, _count: { select: { attempts: true } },
      },
    });
    return rows.map((t) => ({
      id: t.id, status: t.status, isFree: t.isFree, pricePaise: t.pricePaise, totalQuestions: t.totalQuestions, minutes: Math.round(t.durationSeconds / 60),
      createdAt: t.createdAt, publishedAt: t.publishedAt, languages: t.languagesAvailable, attempts: t._count.attempts, coach: t.coach?.displayName ?? null,
      title: Object.fromEntries(t.translations.map((x) => [x.languageCode, x.title])), exam: Object.fromEntries(t.exam.translations.map((x) => [x.languageCode, x.name])),
    }));
  }

  /** Takes a test off sale (students who bought it keep access). */
  @Post("tests/:id/unpublish") @HttpCode(204)
  async unpublish(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(Reason)) b: z.infer<typeof Reason>) {
    const t = await this.prisma.test.findUnique({ where: { id } });
    if (!t) throw Errors.notFound("TEST");
    await this.prisma.test.update({ where: { id }, data: { status: "UNLISTED" } });
    await this.prisma.product.updateMany({ where: { type: "TEST", refId: id }, data: { isActive: false } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "TEST_UNPUBLISHED_BY_ADMIN", entityType: "test", entityId: id, after: { reason: b.reason } });
  }

  @Get("orders")
  async orders() {
    const rows = await this.prisma.order.findMany({
      where: { status: { in: ["PAID", "REFUNDED", "PARTIALLY_REFUNDED"] } }, orderBy: { createdAt: "desc" }, take: 200,
      select: {
        id: true, status: true, paidAt: true, subtotalPaise: true, discountPaise: true, gstPaise: true, totalPaise: true, placeOfSupply: true,
        user: { select: { email: true } }, invoice: { select: { invoiceNumber: true } }, coupon: { select: { code: true } },
        items: { select: { coachShareBps: true, pricePaise: true, coachId: true, product: { select: { refId: true } } } },
        payments: { select: { method: true, providerPaymentId: true }, take: 1 },
      },
    });
    const titles = await this.prisma.testTranslation.findMany({ where: { testId: { in: rows.flatMap((o) => o.items.map((i) => i.product.refId)) }, languageCode: "en" } });
    const coaches = await this.prisma.coachProfile.findMany({ where: { userId: { in: rows.flatMap((o) => o.items.map((i) => i.coachId).filter((x): x is string => !!x)) } }, select: { userId: true, displayName: true } });
    return rows.map((o) => ({
      id: o.id, status: o.status, paidAt: o.paidAt, email: o.user.email, invoice: o.invoice?.invoiceNumber ?? null, coupon: o.coupon?.code ?? null,
      subtotalPaise: o.subtotalPaise, discountPaise: o.discountPaise, gstPaise: o.gstPaise, totalPaise: o.totalPaise, placeOfSupply: o.placeOfSupply,
      method: o.payments[0]?.method ?? null, paymentId: o.payments[0]?.providerPaymentId ?? null,
      items: o.items.map((i) => ({ title: titles.find((t) => t.testId === i.product.refId)?.title ?? "", coach: coaches.find((c) => c.userId === i.coachId)?.displayName ?? null, sharePercent: i.coachShareBps === null ? null : i.coachShareBps / 100 })),
    }));
  }

  @Get("coupons")
  coupons() {
    return this.prisma.coupon.findMany({ orderBy: { validFrom: "desc" }, take: 200 });
  }

  @Post("coupons")
  async createCoupon(@CurrentUser() u: AuthUser, @Body(zod(CouponInput)) b: z.infer<typeof CouponInput>) {
    try {
      const c = await this.prisma.coupon.create({ data: { ...b, validFrom: new Date(b.validFrom), validTo: new Date(b.validTo) } });
      await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "COUPON_CREATED", entityType: "coupon", entityId: c.id, after: { code: c.code, type: c.type, value: c.value } });
      return c;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("COUPON_CODE_TAKEN", 409);
      throw e;
    }
  }

  @Patch("coupons/:id")
  async toggleCoupon(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(z.object({ isActive: z.boolean() }).strict())) b: { isActive: boolean }) {
    const c = await this.prisma.coupon.update({ where: { id }, data: { isActive: b.isActive } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: b.isActive ? "COUPON_ENABLED" : "COUPON_DISABLED", entityType: "coupon", entityId: id });
    return c;
  }

  @Get("audit")
  async auditLog() {
    const rows = await this.prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, createdAt: true, action: true, entityType: true, entityId: true, actorRole: true, actorId: true } });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.actorId).filter((x): x is string => !!x) } }, select: { id: true, email: true } });
    return rows.map((r) => ({ ...r, id: String(r.id), actorEmail: users.find((u) => u.id === r.actorId)?.email ?? null }));
  }
}
