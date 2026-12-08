import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { Prisma } from "@srp/db";
import { z } from "zod";
import { AuditService } from "../../common/audit.service";
import { CurrentUser, Public, Roles, type AuthUser } from "../../common/auth.decorators";
import { AppError, Errors } from "../../common/errors";
import { zod } from "../../common/zod.pipe";
import { PrismaService } from "../../infra/prisma.service";
import { AnalyticsService } from "./analytics.service";
import { FinanceService } from "./finance.service";

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const Page = z.coerce.number().int().min(0).max(10_000).default(0);
const Slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60);
const Name = z.object({ en: z.string().trim().min(1).max(120), hi: z.string().trim().min(1).max(120) }).strict();

const ExamInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,40}$/),
  slug: Slug,
  name: Name,
  description: z.object({ en: z.string().trim().max(500).optional(), hi: z.string().trim().max(500).optional() }).strict().optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
}).strict();
const NamedInput = z.object({ slug: Slug, name: Name }).strict();

const RefundInput = z.object({
  orderId: z.string().uuid(),
  amountPaise: z.number().int().positive().optional(),
  reason: z.string().trim().min(3).max(500),
  revokeAccess: z.boolean().optional(),
  requestId: z.string().uuid().optional(),
}).strict();
const PayoutInput = z.object({
  coachId: z.string().uuid(),
  amountPaise: z.number().int().positive().optional(),
  tdsPercent: z.number().min(0).max(30).default(0.1),
  note: z.string().trim().max(300).optional(),
}).strict();
const PayoutMark = z.object({ status: z.enum(["PAID", "FAILED"]), utr: z.string().trim().min(4).max(40).optional(), note: z.string().trim().max(300).optional() }).strict();
const Reason = z.object({ reason: z.string().trim().max(500).optional() }).strict();

/** Super-admin analytics, finance and content endpoints. */
@Controller({ path: "admin", version: "1" })
@Roles("ADMIN")
export class AdminOpsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly analytics: AnalyticsService,
    private readonly finance: FinanceService,
  ) {}

  // ── Analytics ──
  @Get("analytics/users") users() { return this.analytics.users(); }
  @Get("analytics/coaches") coaches() { return this.analytics.coaches(); }
  @Get("analytics/revenue")
  revenue(@Query(zod(z.object({ period: z.enum(["day", "week", "month", "year"]).default("day") }))) q: { period: "day" | "week" | "month" | "year" }) {
    return this.analytics.revenue(q.period);
  }
  @Get("analytics/system") system() { return this.analytics.system(); }

  // ── Finance ──
  @Get("finance/payments")
  payments(@Query(zod(z.object({ status: z.enum(["CREATED", "AUTHORIZED", "CAPTURED", "FAILED", "REFUNDED"]).optional(), q: z.string().trim().max(100).optional(), page: Page }))) q: { status?: string; q?: string; page: number }) {
    return this.finance.payments({ status: q.status, search: q.q || undefined, page: q.page });
  }
  @Get("finance/refunds") refunds() { return this.finance.refunds(); }
  @Post("finance/refunds")
  refund(@CurrentUser() u: AuthUser, @Body(zod(RefundInput)) b: z.infer<typeof RefundInput>) { return this.finance.refund(u.id, b); }
  @Post("finance/refunds/:id/reject") @HttpCode(204)
  rejectRefund(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(Reason)) b: z.infer<typeof Reason>) { return this.finance.rejectRefund(u.id, id, b.reason); }
  @Get("finance/transactions")
  transactions(@Query(zod(z.object({ account: z.string().max(40).optional(), type: z.enum(["CHARGE", "REFUND", "PAYOUT", "COMMISSION"]).optional(), page: Page }))) q: { account?: string; type?: string; page: number }) {
    return this.finance.transactions({ account: q.account || undefined, type: q.type, page: q.page });
  }
  @Get("finance/gst")
  gst(@Query(zod(z.object({ from: Month, to: Month }))) q: { from: string; to: string }) {
    if (q.from > q.to) throw new AppError("RANGE_INVALID");
    return this.analytics.gst(q.from, q.to);
  }
  @Get("finance/payouts")
  async payouts() { const [balances, payouts] = await Promise.all([this.finance.payoutBalances(), this.finance.payouts()]); return { balances, payouts }; }
  @Post("finance/payouts")
  createPayout(@CurrentUser() u: AuthUser, @Body(zod(PayoutInput)) b: z.infer<typeof PayoutInput>) { return this.finance.createPayout(u.id, b); }
  @Post("finance/payouts/:id") @HttpCode(204)
  markPayout(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(PayoutMark)) b: z.infer<typeof PayoutMark>) { return this.finance.markPayout(u.id, id, b); }

  // ── Accounts ──
  /** Soft delete: personal data is wiped, the login is closed, money records stay for tax law. */
  @Post("users/:id/delete") @HttpCode(204)
  async deleteUser(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(Reason)) b: z.infer<typeof Reason>) {
    if (id === u.id) throw new AppError("CANNOT_DELETE_SELF");
    const user = await this.prisma.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
    if (!user || user.deletedAt) throw Errors.notFound("USER");
    if (user.roles.some((r) => r.role.name === "ADMIN")) throw new AppError("CANNOT_DELETE_ADMIN");
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { email: `deleted-${id}@deleted.invalid`, phoneEnc: null, phoneHash: null, passwordHash: null, mfaSecretEnc: null, status: "DELETED", deletedAt: now },
      });
      await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
      await tx.oAuthAccount.deleteMany({ where: { userId: id } });
      await tx.studentProfile.updateMany({ where: { userId: id }, data: { fullName: "Deleted user" } });
      await tx.coachProfile.updateMany({ where: { userId: id }, data: { approvalStatus: "REJECTED", rejectionReason: "Account deleted" } });
      await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "USER_DELETED", entityType: "user", entityId: id, before: { email: user.email }, after: { reason: b.reason } }, tx);
    });
  }

  // ── Exams ──
  @Get("content/exams")
  async exams() {
    const rows = await this.prisma.exam.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }], include: { translations: true, _count: { select: { tests: true, subjects: true } } } });
    return rows.map((e) => examView(e));
  }
  @Post("content/exams")
  async createExam(@CurrentUser() u: AuthUser, @Body(zod(ExamInput)) b: z.infer<typeof ExamInput>) {
    const e = await this.unique(() => this.prisma.exam.create({
      data: { code: b.code, slug: b.slug, isActive: b.isActive, sortOrder: b.sortOrder, translations: { create: translations(b) } },
    }));
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "EXAM_CREATED", entityType: "exam", entityId: e.id, after: b });
    return e;
  }
  @Patch("content/exams/:id")
  async updateExam(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(ExamInput)) b: z.infer<typeof ExamInput>) {
    const before = await this.prisma.exam.findUnique({ where: { id }, include: { translations: true } });
    if (!before) throw Errors.notFound("EXAM");
    await this.unique(() => this.prisma.$transaction([
      this.prisma.exam.update({ where: { id }, data: { code: b.code, slug: b.slug, isActive: b.isActive, sortOrder: b.sortOrder } }),
      ...translations(b).map((t) => this.prisma.examTranslation.upsert({ where: { examId_languageCode: { examId: id, languageCode: t.languageCode } }, create: { ...t, examId: id }, update: t })),
    ]));
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "EXAM_UPDATED", entityType: "exam", entityId: id, before: examView({ ...before, _count: { tests: 0, subjects: 0 } }), after: b });
    return { ok: true };
  }
  @Delete("content/exams/:id") @HttpCode(204)
  async deleteExam(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    const e = await this.prisma.exam.findUnique({ where: { id }, include: { _count: { select: { tests: true, subjects: true } } } });
    if (!e) throw Errors.notFound("EXAM");
    if (e._count.tests || e._count.subjects) throw new AppError("IN_USE", 409);
    await this.prisma.exam.delete({ where: { id } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "EXAM_DELETED", entityType: "exam", entityId: id, before: { code: e.code } });
  }

  // ── Categories and tags (same shape) ──
  @Get("content/categories")
  async categories() {
    const rows = await this.prisma.category.findMany({ orderBy: { slug: "asc" }, include: { _count: { select: { tests: true } } } });
    return rows.map((c) => ({ id: c.id, slug: c.slug, name: c.name, uses: c._count.tests }));
  }
  @Post("content/categories")
  async createCategory(@CurrentUser() u: AuthUser, @Body(zod(NamedInput)) b: z.infer<typeof NamedInput>) {
    const c = await this.unique(() => this.prisma.category.create({ data: b }));
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "CATEGORY_CREATED", entityType: "category", entityId: c.id, after: b });
    return c;
  }
  @Patch("content/categories/:id")
  async updateCategory(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(NamedInput)) b: z.infer<typeof NamedInput>) {
    const before = await this.prisma.category.findUnique({ where: { id } });
    if (!before) throw Errors.notFound("CATEGORY");
    const c = await this.unique(() => this.prisma.category.update({ where: { id }, data: b }));
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "CATEGORY_UPDATED", entityType: "category", entityId: id, before: { slug: before.slug, name: before.name }, after: b });
    return c;
  }
  @Delete("content/categories/:id") @HttpCode(204)
  async deleteCategory(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    const c = await this.prisma.category.findUnique({ where: { id }, include: { _count: { select: { tests: true } } } });
    if (!c) throw Errors.notFound("CATEGORY");
    if (c._count.tests) throw new AppError("IN_USE", 409);
    await this.prisma.category.delete({ where: { id } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "CATEGORY_DELETED", entityType: "category", entityId: id, before: { slug: c.slug } });
  }

  @Get("content/tags")
  async tags() {
    const rows = await this.prisma.tag.findMany({ orderBy: { slug: "asc" }, include: { _count: { select: { questions: true } } } });
    return rows.map((t) => ({ id: t.id, slug: t.slug, name: t.name, uses: t._count.questions }));
  }
  @Post("content/tags")
  async createTag(@CurrentUser() u: AuthUser, @Body(zod(NamedInput)) b: z.infer<typeof NamedInput>) {
    const t = await this.unique(() => this.prisma.tag.create({ data: b }));
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "TAG_CREATED", entityType: "tag", entityId: t.id, after: b });
    return t;
  }
  @Patch("content/tags/:id")
  async updateTag(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(NamedInput)) b: z.infer<typeof NamedInput>) {
    const before = await this.prisma.tag.findUnique({ where: { id } });
    if (!before) throw Errors.notFound("TAG");
    const t = await this.unique(() => this.prisma.tag.update({ where: { id }, data: b }));
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "TAG_UPDATED", entityType: "tag", entityId: id, before: { slug: before.slug, name: before.name }, after: b });
    return t;
  }
  @Delete("content/tags/:id") @HttpCode(204)
  async deleteTag(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    const t = await this.prisma.tag.findUnique({ where: { id }, include: { _count: { select: { questions: true } } } });
    if (!t) throw Errors.notFound("TAG");
    if (t._count.questions) throw new AppError("IN_USE", 409);
    await this.prisma.tag.delete({ where: { id } });
    await this.audit.record({ actorId: u.id, actorRole: "ADMIN", action: "TAG_DELETED", entityType: "tag", entityId: id, before: { slug: t.slug } });
  }

  private async unique<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("ALREADY_EXISTS", 409);
      throw e;
    }
  }
}

/** Public list of active exams for the home page, dashboard and coach test builder. */
@Controller({ version: "1" })
export class CatalogController {
  constructor(private readonly prisma: PrismaService) {}
  @Public() @Get("catalog")
  async catalog() {
    const [exams, categories] = await Promise.all([
      this.prisma.exam.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }], include: { translations: true } }),
      this.prisma.category.findMany({ orderBy: { slug: "asc" } }),
    ]);
    return {
      exams: exams.map((e) => ({ id: e.id, code: e.code, slug: e.slug, name: Object.fromEntries(e.translations.map((t) => [t.languageCode, t.name])), description: Object.fromEntries(e.translations.map((t) => [t.languageCode, t.description ?? ""])) })),
      categories: categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name })),
    };
  }
}

function translations(b: z.infer<typeof ExamInput>) {
  return (["en", "hi"] as const).map((l) => ({ languageCode: l, name: b.name[l], description: b.description?.[l] || null }));
}
function examView(e: { id: string; code: string; slug: string; isActive: boolean; sortOrder: number; translations: Array<{ languageCode: string; name: string; description: string | null }>; _count: { tests: number; subjects: number } }) {
  return {
    id: e.id, code: e.code, slug: e.slug, isActive: e.isActive, sortOrder: e.sortOrder, tests: e._count.tests, subjects: e._count.subjects,
    name: Object.fromEntries(e.translations.map((t) => [t.languageCode, t.name])),
    description: Object.fromEntries(e.translations.map((t) => [t.languageCode, t.description ?? ""])),
  };
}
