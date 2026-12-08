import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "@srp/db";
import { env } from "../../config/env";
import { PrismaService } from "../../infra/prisma.service";
import { RedisService } from "../../infra/redis.service";
import { AuditService } from "../../common/audit.service";
import { AppError, Errors } from "../../common/errors";
import { RazorpayProvider, type WebhookEvent } from "../payments/razorpay.provider";
import { applyCoupon, computeGst, financialYear } from "./pricing";
import { RevenueSplitService, splitAmount } from "./revenue-split.service";

interface Quote { quoteId: string; userId: string; productId: string; couponId: string | null; subtotalPaise: number; discountPaise: number; gstPaise: number; totalPaise: number; placeOfSupply: string | null }

/**
 * The browser never decides what anyone pays or owns. Prices are recomputed here,
 * and entitlements are granted only from a signature-verified webhook whose amount
 * matches the order exactly.
 */
@Injectable()
export class CommerceService {
  private readonly logger = new Logger(CommerceService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly provider: RazorpayProvider,
    private readonly split: RevenueSplitService,
    private readonly audit: AuditService,
  ) {}

  async quote(userId: string, productId: string, couponCode?: string): Promise<Quote> {
    const [product, profile, user] = await Promise.all([
      this.prisma.product.findUnique({ where: { id: productId } }),
      this.prisma.studentProfile.findUnique({ where: { userId }, select: { stateCode: true } }),
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerifiedAt: true } }),
    ]);
    if (!user.emailVerifiedAt) throw Errors.emailNotVerified();
    if (!product || !product.isActive) throw Errors.notFound("PRODUCT");

    let coupon = null as Awaited<ReturnType<typeof this.prisma.coupon.findUnique>>;
    if (couponCode) {
      const now = new Date();
      coupon = await this.prisma.coupon.findUnique({ where: { code: couponCode } });
      const valid = coupon && coupon.isActive && coupon.validFrom <= now && coupon.validTo >= now
        && (coupon.maxUses === null || coupon.usedCount < coupon.maxUses)
        && (coupon.productIds.length === 0 || coupon.productIds.includes(product.id));
      if (!valid) throw new AppError("COUPON_INVALID", 422);
      const usedByMe = await this.prisma.couponRedemption.count({ where: { couponId: coupon!.id, userId } });
      if (usedByMe >= coupon!.perUserLimit) throw new AppError("COUPON_ALREADY_USED", 422);
    }
    const subtotal = product.pricePaise;
    const discount = applyCoupon(subtotal, coupon);
    const taxable = subtotal - discount;
    const { gst } = computeGst(taxable, product.gstRateBps, profile?.stateCode, env().PLATFORM_STATE_CODE);
    const q: Quote = {
      quoteId: randomUUID(), userId, productId, couponId: coupon?.id ?? null,
      subtotalPaise: subtotal, discountPaise: discount, gstPaise: gst, totalPaise: taxable + gst, placeOfSupply: profile?.stateCode ?? null,
    };
    await this.redis.set(`quote:${q.quoteId}`, JSON.stringify(q), "EX", 900);
    return q;
  }

  async createOrder(userId: string, quoteId: string, idempotencyKey: string) {
    const existing = await this.prisma.order.findUnique({ where: { idempotencyKey }, include: { payments: true } });
    if (existing) {
      if (existing.userId !== userId) throw Errors.forbidden();
      return { orderId: existing.id, providerOrderId: existing.payments[0]?.providerOrderId, amountPaise: existing.totalPaise, keyId: env().RAZORPAY_KEY_ID };
    }
    const raw = await this.redis.get(`quote:${quoteId}`);
    if (!raw) throw new AppError("QUOTE_EXPIRED", 410);
    const q = JSON.parse(raw) as Quote;
    if (q.userId !== userId) throw Errors.forbidden();
    const product = await this.prisma.product.findUniqueOrThrow({ where: { id: q.productId } });

    const order = await this.prisma.order.create({
      data: {
        userId, subtotalPaise: q.subtotalPaise, discountPaise: q.discountPaise, gstPaise: q.gstPaise, totalPaise: q.totalPaise,
        couponId: q.couponId, placeOfSupply: q.placeOfSupply, idempotencyKey,
        items: { create: { productId: product.id, pricePaise: product.pricePaise, coachId: product.coachId } },
      },
    });
    const { providerOrderId } = await this.provider.createOrder({ receipt: order.id, amountPaise: order.totalPaise, notes: { orderId: order.id } });
    await this.prisma.payment.create({ data: { orderId: order.id, provider: "RAZORPAY", providerOrderId, amountPaise: order.totalPaise } });
    return { orderId: order.id, providerOrderId, amountPaise: order.totalPaise, keyId: env().RAZORPAY_KEY_ID };
  }

  /**
   * Called after Checkout returns. The signature proves the browser saw a real payment;
   * we then ask Razorpay directly (server to server) for the payment and grant access only
   * if it is captured, belongs to this order and has the exact amount. The webhook does the
   * same thing independently, so whichever arrives first fulfils the order exactly once.
   */
  async confirmClient(userId: string, p: { providerOrderId: string; providerPaymentId: string; signature: string }) {
    const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: p.providerOrderId }, include: { order: true } });
    if (!payment || payment.order.userId !== userId) throw Errors.notFound("ORDER");
    if (!this.provider.verifyClientSignature(p)) throw new AppError("PAYMENT_SIGNATURE_INVALID", 400);
    if (payment.order.status !== "PAID") {
      let rp = await this.provider.fetchPayment(p.providerPaymentId);
      if (rp.orderId !== p.providerOrderId) throw new AppError("PAYMENT_SIGNATURE_INVALID", 400);
      if (rp.status === "authorized") rp = await this.provider.capture(rp.id, payment.amountPaise);
      if (rp.status === "captured") {
        await this.fulfil({ providerOrderId: rp.orderId, providerPaymentId: rp.id, amountPaise: rp.amountPaise, currency: rp.currency, method: rp.method });
      }
    }
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: payment.orderId }, select: { id: true, status: true } });
    return { orderId: order.id, status: order.status };
  }

  /** What the test page needs: price, the product to buy, and whether this user already has access. */
  async testAccess(userId: string, testId: string) {
    const test = await this.prisma.test.findUnique({ where: { id: testId }, include: { translations: true } });
    if (!test || test.status !== "PUBLISHED") throw Errors.notFound("TEST");
    const product = test.isFree ? null : await this.prisma.product.findUnique({ where: { type_refId: { type: "TEST", refId: test.id } } });
    const now = new Date();
    const entitled = test.isFree || !!(await this.prisma.entitlement.findFirst({
      where: { userId, refId: testId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true },
    }));
    return {
      testId: test.id, isFree: test.isFree, pricePaise: test.pricePaise, productId: product?.isActive ? product.id : null, entitled,
      title: Object.fromEntries(test.translations.map((t) => [t.languageCode, t.title])),
      totalQuestions: test.totalQuestions, durationSeconds: test.durationSeconds, marksCorrect: Number(test.marksCorrect), marksNegative: Number(test.marksNegative),
    };
  }

  /** Coach earnings from the ledger: their share of every paid sale, using the split in force at payment time. */
  async coachEarnings(coachId: string) {
    const [sum, items] = await Promise.all([
      this.prisma.transaction.aggregate({ where: { coachId, ledgerAccount: "coach_payable" }, _sum: { amountPaise: true }, _count: true }),
      this.prisma.orderItem.findMany({
        where: { coachId, order: { status: { in: ["PAID", "PARTIALLY_REFUNDED"] } } }, orderBy: { order: { paidAt: "desc" } }, take: 50,
        select: { id: true, pricePaise: true, coachShareBps: true, order: { select: { paidAt: true, subtotalPaise: true, discountPaise: true } }, product: { select: { refId: true } } },
      }),
    ]);
    const tests = await this.prisma.testTranslation.findMany({ where: { testId: { in: items.map((i) => i.product.refId) } } });
    return {
      totalPaise: sum._sum.amountPaise ?? 0,
      sales: sum._count,
      recent: items.map((i) => {
        const o = i.order;
        const taxable = o.subtotalPaise ? Math.round((i.pricePaise / o.subtotalPaise) * (o.subtotalPaise - o.discountPaise)) : 0;
        return {
          id: i.id, paidAt: o.paidAt, taxablePaise: taxable, sharePercent: (i.coachShareBps ?? 0) / 100,
          coachPaise: splitAmount(taxable, i.coachShareBps ?? 0).coachPaise,
          title: Object.fromEntries(tests.filter((t) => t.testId === i.product.refId).map((t) => [t.languageCode, t.title])),
        };
      }),
    };
  }

  /** Platform-wide money summary for the admin. */
  async revenueSummary() {
    const [orders, ledger] = await Promise.all([
      this.prisma.order.aggregate({ where: { status: { in: ["PAID", "PARTIALLY_REFUNDED"] } }, _sum: { totalPaise: true, gstPaise: true, discountPaise: true }, _count: true }),
      this.prisma.transaction.groupBy({ by: ["ledgerAccount"], where: { ledgerAccount: { in: ["platform_revenue", "coach_payable"] } }, _sum: { amountPaise: true } }),
    ]);
    const get = (k: string) => ledger.find((l) => l.ledgerAccount === k)?._sum.amountPaise ?? 0;
    return {
      paidOrders: orders._count, grossPaise: orders._sum.totalPaise ?? 0, gstPaise: orders._sum.gstPaise ?? 0,
      discountPaise: orders._sum.discountPaise ?? 0, platformPaise: get("platform_revenue"), coachPaise: get("coach_payable"),
    };
  }

  async handleWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const event = this.provider.parseWebhook(rawBody, headers);
    try {
      await this.prisma.webhookEvent.create({ data: { id: event.id, provider: "RAZORPAY", type: event.type, payload: event.raw as Prisma.InputJsonValue } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { duplicate: true };
      throw e;
    }
    if (event.type === "payment.captured" || event.type === "order.paid") await this.fulfil(event);
    else if (event.type === "payment.failed" && event.providerOrderId) {
      await this.prisma.payment.updateMany({ where: { providerOrderId: event.providerOrderId }, data: { status: "FAILED" } });
    }
    await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date() } });
    return { ok: true };
  }

  private async fulfil(event: Pick<WebhookEvent, "providerOrderId" | "providerPaymentId" | "amountPaise" | "currency" | "method">) {
    if (!event.providerOrderId) return;
    await this.prisma.$transaction(async (tx) => {
      // Row lock: the webhook and the browser confirmation may arrive together; only one fulfils.
      await tx.$queryRaw`SELECT o.id FROM orders o JOIN payments p ON p."orderId" = o.id WHERE p."providerOrderId" = ${event.providerOrderId} FOR UPDATE OF o`;
      const payment = await tx.payment.findUnique({ where: { providerOrderId: event.providerOrderId }, include: { order: { include: { items: { include: { product: true } } } } } });
      if (!payment) { this.logger.warn(`Webhook for unknown order ${event.providerOrderId}`); return; }
      const order = payment.order;
      if (order.status === "PAID") return;
      if (event.amountPaise !== order.totalPaise || (event.currency && event.currency !== "INR")) {
        await this.audit.record({ action: "PAYMENT_AMOUNT_MISMATCH", entityType: "order", entityId: order.id, after: { expected: order.totalPaise, got: event.amountPaise } }, tx);
        return;
      }
      const now = new Date();
      await tx.payment.update({ where: { id: payment.id }, data: { status: "CAPTURED", providerPaymentId: event.providerPaymentId, method: event.method } });
      await tx.order.update({ where: { id: order.id }, data: { status: "PAID", paidAt: now } });

      const taxableTotal = order.subtotalPaise - order.discountPaise;
      await tx.transaction.create({ data: { type: "CHARGE", orderId: order.id, amountPaise: order.totalPaise, ledgerAccount: "cash" } });
      await tx.transaction.create({ data: { type: "CHARGE", orderId: order.id, amountPaise: order.gstPaise, ledgerAccount: "gst_payable" } });

      for (const item of order.items) {
        // Pro-rate the discount across lines, then apply the admin-set split in force right now.
        const lineTaxable = order.subtotalPaise ? Math.round((item.pricePaise / order.subtotalPaise) * taxableTotal) : 0;
        if (item.coachId) {
          const bps = await this.split.effectiveBps(item.coachId, tx);
          const { coachPaise, platformPaise } = splitAmount(lineTaxable, bps);
          await tx.orderItem.update({ where: { id: item.id }, data: { coachShareBps: bps } });
          await tx.transaction.create({ data: { type: "CHARGE", orderId: order.id, coachId: item.coachId, amountPaise: coachPaise, ledgerAccount: "coach_payable" } });
          await tx.transaction.create({ data: { type: "COMMISSION", orderId: order.id, coachId: item.coachId, amountPaise: platformPaise, ledgerAccount: "platform_revenue" } });
        } else {
          await tx.transaction.create({ data: { type: "CHARGE", orderId: order.id, amountPaise: lineTaxable, ledgerAccount: "platform_revenue" } });
        }
        const p = item.product;
        await tx.entitlement.create({
          data: { userId: order.userId, productType: p.type, refId: p.refId, sourceOrderId: order.id, expiresAt: p.validityDays ? new Date(now.getTime() + p.validityDays * 86_400_000) : null },
        });
      }

      if (order.couponId) {
        await tx.couponRedemption.create({ data: { couponId: order.couponId, userId: order.userId, orderId: order.id } });
        await tx.coupon.update({ where: { id: order.couponId }, data: { usedCount: { increment: 1 } } });
      }

      const fy = financialYear(now);
      const counter = await tx.invoiceCounter.upsert({ where: { financialYear: fy }, create: { financialYear: fy, lastNumber: 1 }, update: { lastNumber: { increment: 1 } } });
      const gst = computeGst(taxableTotal, 1800, order.placeOfSupply, env().PLATFORM_STATE_CODE);
      await tx.invoice.create({
        data: {
          orderId: order.id, invoiceNumber: `SRP/${fy}/${String(counter.lastNumber).padStart(6, "0")}`,
          placeOfSupply: order.placeOfSupply ?? env().PLATFORM_STATE_CODE, taxablePaise: taxableTotal,
          cgstPaise: gst.cgst, sgstPaise: gst.sgst, igstPaise: gst.igst,
        },
      });
      await this.audit.record({ actorId: order.userId, action: "ORDER_PAID", entityType: "order", entityId: order.id, after: { totalPaise: order.totalPaise } }, tx);
    });
  }

  async orders(userId: string) {
    const orders = await this.prisma.order.findMany({
      where: { userId, status: { in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] } }, orderBy: { createdAt: "desc" }, take: 100,
      include: { items: { include: { product: { select: { refId: true, type: true } } } }, invoice: true, refundRequests: { where: { status: "PROCESSED" }, select: { amountPaise: true } } },
    });
    const titles = await this.prisma.testTranslation.findMany({ where: { testId: { in: orders.flatMap((o) => o.items.map((i) => i.product.refId)) } } });
    return orders.map((o) => ({
      id: o.id, status: o.status, refundedPaise: o.refundRequests.reduce((a, r) => a + (r.amountPaise ?? 0), 0), paidAt: o.paidAt, subtotalPaise: o.subtotalPaise, discountPaise: o.discountPaise, gstPaise: o.gstPaise, totalPaise: o.totalPaise,
      invoice: o.invoice && { number: o.invoice.invoiceNumber, cgstPaise: o.invoice.cgstPaise, sgstPaise: o.invoice.sgstPaise, igstPaise: o.invoice.igstPaise, placeOfSupply: o.invoice.placeOfSupply },
      items: o.items.map((i) => ({ testId: i.product.refId, pricePaise: i.pricePaise, title: Object.fromEntries(titles.filter((t) => t.testId === i.product.refId).map((t) => [t.languageCode, t.title])) })),
    }));
  }
}
