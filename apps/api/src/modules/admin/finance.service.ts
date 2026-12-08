import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@srp/db";
import { AuditService } from "../../common/audit.service";
import { AppError, Errors } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";
import { RedisService } from "../../infra/redis.service";
import { RazorpayProvider } from "../payments/razorpay.provider";

const PAGE = 50;
const n = (v: unknown) => Number(v ?? 0);

/** Payments, refunds, the ledger and coach payouts. All money in paise. */
@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly provider: RazorpayProvider,
    private readonly audit: AuditService,
  ) {}

  // ───────────── Payments ─────────────
  async payments(q: { status?: string; search?: string; page: number }) {
    const where: Prisma.PaymentWhereInput = {
      ...(q.status ? { status: q.status as Prisma.EnumPaymentStatusFilter["equals"] } : {}),
      ...(q.search ? { OR: [
        { providerPaymentId: { contains: q.search } }, { providerOrderId: { contains: q.search } },
        { order: { user: { email: { contains: q.search, mode: "insensitive" } } } },
        { order: { invoice: { invoiceNumber: { contains: q.search } } } },
      ] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where, orderBy: { createdAt: "desc" }, skip: q.page * PAGE, take: PAGE,
        include: { order: { select: { id: true, status: true, totalPaise: true, user: { select: { email: true } }, invoice: { select: { invoiceNumber: true } }, refundRequests: { where: { status: "PROCESSED" }, select: { amountPaise: true } } } } },
      }),
    ]);
    return {
      total, page: q.page, pageSize: PAGE,
      rows: rows.map((p) => ({
        id: p.id, createdAt: p.createdAt, status: p.status, amountPaise: p.amountPaise, method: p.method,
        providerOrderId: p.providerOrderId, providerPaymentId: p.providerPaymentId,
        orderId: p.order.id, orderStatus: p.order.status, email: p.order.user.email, invoiceNumber: p.order.invoice?.invoiceNumber ?? null,
        refundedPaise: p.order.refundRequests.reduce((a, r) => a + (r.amountPaise ?? 0), 0),
      })),
    };
  }

  // ───────────── Refunds ─────────────
  async refunds() {
    const rows = await this.prisma.refundRequest.findMany({
      orderBy: { createdAt: "desc" }, take: 200,
      include: { user: { select: { email: true } }, order: { select: { totalPaise: true, invoice: { select: { invoiceNumber: true } } } } },
    });
    const reviewers = await this.emails(rows.map((r) => r.reviewedById));
    return rows.map((r) => ({
      id: r.id, createdAt: r.createdAt, processedAt: r.processedAt, status: r.status, reason: r.reason,
      amountPaise: r.amountPaise, orderId: r.orderId, orderTotalPaise: r.order.totalPaise, invoiceNumber: r.order.invoice?.invoiceNumber ?? null,
      email: r.user.email, providerRefundId: r.providerRefundId, reviewedBy: r.reviewedById ? reviewers.get(r.reviewedById) ?? null : null,
    }));
  }

  /**
   * Refund all or part of a paid order. Money goes back through Razorpay first; only when Razorpay
   * accepts it do we write the ledger reversal, update the order and (for a full refund) remove access.
   */
  async refund(adminId: string, input: { orderId: string; amountPaise?: number; reason: string; revokeAccess?: boolean; requestId?: string }) {
    const lockKey = `lock:refund:${input.orderId}`;
    if (!(await this.redis.set(lockKey, adminId, "EX", 120, "NX"))) throw new AppError("REFUND_IN_PROGRESS", HttpStatus.CONFLICT);
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: input.orderId },
        include: { payments: { where: { status: "CAPTURED" } }, refundRequests: { where: { status: "PROCESSED" } } },
      });
      if (!order) throw Errors.notFound("ORDER");
      if (order.status !== "PAID" && order.status !== "PARTIALLY_REFUNDED") throw new AppError("ORDER_NOT_REFUNDABLE", HttpStatus.CONFLICT);
      const payment = order.payments.find((p) => p.providerPaymentId);
      if (!payment?.providerPaymentId) throw new AppError("ORDER_NOT_REFUNDABLE", HttpStatus.CONFLICT);
      const already = order.refundRequests.reduce((a, r) => a + (r.amountPaise ?? 0), 0);
      const remaining = order.totalPaise - already;
      const amount = input.amountPaise ?? remaining;
      if (amount <= 0 || amount > remaining) throw new AppError("REFUND_AMOUNT_INVALID");

      let refundId: string;
      try {
        refundId = (await this.provider.refund(payment.providerPaymentId, amount)).refundId;
      } catch (e) {
        this.logger.error(`Refund failed for order ${order.id}: ${(e as Error).message}`);
        if (e instanceof AppError) throw e;
        throw new AppError("REFUND_PROVIDER_FAILED", HttpStatus.BAD_GATEWAY);
      }

      const full = amount === remaining;
      const ratio = amount / order.totalPaise;
      await this.prisma.$transaction(async (tx) => {
        const charges = await tx.transaction.findMany({ where: { orderId: order.id, type: { in: ["CHARGE", "COMMISSION"] }, ledgerAccount: { not: "cash" } } });
        await tx.transaction.create({ data: { type: "REFUND", orderId: order.id, amountPaise: -amount, ledgerAccount: "cash" } });
        for (const c of charges) {
          const back = Math.round(c.amountPaise * ratio);
          if (back) await tx.transaction.create({ data: { type: "REFUND", orderId: order.id, coachId: c.coachId, amountPaise: -back, ledgerAccount: c.ledgerAccount } });
        }
        const data = { amountPaise: amount, providerRefundId: refundId, status: "PROCESSED" as const, processedAt: new Date(), reviewedById: adminId };
        if (input.requestId) await tx.refundRequest.update({ where: { id: input.requestId }, data: { ...data } });
        else await tx.refundRequest.create({ data: { ...data, orderId: order.id, userId: order.userId, reason: input.reason } });
        await tx.order.update({ where: { id: order.id }, data: { status: full ? "REFUNDED" : "PARTIALLY_REFUNDED" } });
        if (full || input.revokeAccess) {
          await tx.entitlement.updateMany({ where: { sourceOrderId: order.id, revokedAt: null }, data: { revokedAt: new Date() } });
        }
        await tx.payment.update({ where: { id: payment.id }, data: { status: full ? "REFUNDED" : "CAPTURED" } }).catch(() => undefined);
        await this.audit.record({
          actorId: adminId, actorRole: "ADMIN", action: "ORDER_REFUNDED", entityType: "order", entityId: order.id,
          after: { amountPaise: amount, full, refundId, reason: input.reason, accessRemoved: full || !!input.revokeAccess },
        }, tx);
      });
      return { refundId, amountPaise: amount, orderStatus: full ? "REFUNDED" : "PARTIALLY_REFUNDED" };
    } finally {
      await this.redis.del(lockKey);
    }
  }

  async rejectRefund(adminId: string, id: string, reason?: string) {
    const r = await this.prisma.refundRequest.findUnique({ where: { id } });
    if (!r) throw Errors.notFound("REFUND");
    if (r.status !== "REQUESTED") throw new AppError("REFUND_ALREADY_DECIDED", HttpStatus.CONFLICT);
    await this.prisma.refundRequest.update({ where: { id }, data: { status: "REJECTED", reviewedById: adminId } });
    await this.audit.record({ actorId: adminId, actorRole: "ADMIN", action: "REFUND_REJECTED", entityType: "refund", entityId: id, after: { reason } });
  }

  // ───────────── Ledger ─────────────
  async transactions(q: { account?: string; type?: string; page: number }) {
    const where: Prisma.TransactionWhereInput = {
      ...(q.account ? { ledgerAccount: q.account } : {}),
      ...(q.type ? { type: q.type as Prisma.EnumTxnTypeFilter["equals"] } : {}),
    };
    const [total, rows, balances] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: q.page * PAGE, take: PAGE }),
      this.prisma.transaction.groupBy({ by: ["ledgerAccount"], _sum: { amountPaise: true }, _count: true }),
    ]);
    const coachIds = [...new Set(rows.map((r) => r.coachId).filter((x): x is string => !!x))];
    const coaches = new Map((await this.prisma.coachProfile.findMany({ where: { userId: { in: coachIds } }, select: { userId: true, displayName: true } })).map((c) => [c.userId, c.displayName]));
    const invoices = new Map((await this.prisma.invoice.findMany({ where: { orderId: { in: rows.map((r) => r.orderId).filter((x): x is string => !!x) } }, select: { orderId: true, invoiceNumber: true } })).map((i) => [i.orderId, i.invoiceNumber]));
    return {
      total, page: q.page, pageSize: PAGE,
      balances: balances.map((b) => ({ account: b.ledgerAccount, entries: b._count, balancePaise: b._sum.amountPaise ?? 0 })).sort((a, b) => a.account.localeCompare(b.account)),
      rows: rows.map((r) => ({
        id: r.id, createdAt: r.createdAt, type: r.type, account: r.ledgerAccount, amountPaise: r.amountPaise,
        orderId: r.orderId, invoiceNumber: r.orderId ? invoices.get(r.orderId) ?? null : null, coach: r.coachId ? coaches.get(r.coachId) ?? null : null,
      })),
    };
  }

  // ───────────── Coach payouts ─────────────
  /** What each coach has earned (after refunds), what has been paid or is being paid, and what is still owed. */
  async payoutBalances() {
    const rows = await this.prisma.$queryRaw<Array<{ coachId: string; name: string; earned: bigint; paidOut: bigint; pending: bigint; lastPaid: Date | null }>>`
      SELECT c."userId" AS "coachId", c."displayName" AS name,
        (SELECT coalesce(sum(tx."amountPaise"), 0) FROM transactions tx WHERE tx."coachId" = c."userId" AND tx."ledgerAccount" = 'coach_payable') AS earned,
        (SELECT coalesce(sum(p."grossPaise"), 0) FROM coach_payouts p WHERE p."coachId" = c."userId" AND p.status = 'PAID') AS "paidOut",
        (SELECT coalesce(sum(p."grossPaise"), 0) FROM coach_payouts p WHERE p."coachId" = c."userId" AND p.status IN ('PENDING', 'PROCESSING')) AS pending,
        (SELECT max(p."paidAt") FROM coach_payouts p WHERE p."coachId" = c."userId" AND p.status = 'PAID') AS "lastPaid"
      FROM coach_profiles c WHERE c."approvalStatus" = 'APPROVED' ORDER BY c."displayName"`;
    return rows.map((r) => ({
      coachId: r.coachId, name: r.name, earnedPaise: n(r.earned), paidOutPaise: n(r.paidOut), pendingPaise: n(r.pending),
      balancePaise: n(r.earned) - n(r.paidOut) - n(r.pending), lastPaidAt: r.lastPaid,
    }));
  }

  async payouts() {
    const rows = await this.prisma.coachPayout.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { coach: { select: { displayName: true } } } });
    return rows.map((p) => ({
      id: p.id, coachId: p.coachId, coach: p.coach.displayName, createdAt: p.createdAt, periodStart: p.periodStart, periodEnd: p.periodEnd,
      grossPaise: p.grossPaise, tdsPaise: p.tdsPaise, netPaise: p.netPaise, status: p.status, utr: p.utr, paidAt: p.paidAt, note: p.note,
    }));
  }

  async createPayout(adminId: string, input: { coachId: string; amountPaise?: number; tdsPercent: number; note?: string }) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "userId" FROM coach_profiles WHERE "userId" = ${input.coachId}::uuid FOR UPDATE`;
      const bal = (await this.payoutBalances()).find((b) => b.coachId === input.coachId);
      if (!bal) throw Errors.notFound("COACH");
      const gross = input.amountPaise ?? bal.balancePaise;
      if (gross <= 0 || gross > bal.balancePaise) throw new AppError("PAYOUT_AMOUNT_INVALID");
      const tds = Math.round((gross * input.tdsPercent) / 100);
      const last = await tx.coachPayout.findFirst({ where: { coachId: input.coachId, status: { not: "FAILED" } }, orderBy: { createdAt: "desc" } });
      const first = await tx.transaction.findFirst({ where: { coachId: input.coachId }, orderBy: { createdAt: "asc" } });
      const today = new Date();
      const p = await tx.coachPayout.create({
        data: {
          coachId: input.coachId, periodStart: last?.periodEnd ?? first?.createdAt ?? today, periodEnd: today,
          grossPaise: gross, commissionPaise: 0, tdsPaise: tds, netPaise: gross - tds, note: input.note,
        },
      });
      await this.audit.record({ actorId: adminId, actorRole: "ADMIN", action: "PAYOUT_CREATED", entityType: "payout", entityId: p.id, after: { coachId: input.coachId, gross, tds } }, tx);
      return p;
    });
  }

  async markPayout(adminId: string, id: string, input: { status: "PAID" | "FAILED"; utr?: string; note?: string }) {
    const p = await this.prisma.coachPayout.findUnique({ where: { id } });
    if (!p) throw Errors.notFound("PAYOUT");
    if (p.status === "PAID" || p.status === "FAILED") throw new AppError("PAYOUT_ALREADY_CLOSED", HttpStatus.CONFLICT);
    if (input.status === "PAID" && !input.utr) throw new AppError("UTR_REQUIRED");
    await this.prisma.$transaction(async (tx) => {
      await tx.coachPayout.update({ where: { id }, data: { status: input.status, utr: input.utr ?? null, paidAt: input.status === "PAID" ? new Date() : null, note: input.note ?? p.note } });
      if (input.status === "PAID") {
        await tx.transaction.create({ data: { type: "PAYOUT", coachId: p.coachId, amountPaise: p.netPaise, ledgerAccount: "coach_payouts" } });
        if (p.tdsPaise) await tx.transaction.create({ data: { type: "PAYOUT", coachId: p.coachId, amountPaise: p.tdsPaise, ledgerAccount: "tds_payable" } });
      }
      await this.audit.record({ actorId: adminId, actorRole: "ADMIN", action: input.status === "PAID" ? "PAYOUT_PAID" : "PAYOUT_FAILED", entityType: "payout", entityId: id, after: { utr: input.utr } }, tx);
    });
  }

  private async emails(ids: Array<string | null>) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    const users = await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, email: true } });
    return new Map(users.map((u) => [u.id, u.email]));
  }
}
