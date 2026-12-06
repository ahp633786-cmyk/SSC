import { Injectable, Logger } from "@nestjs/common";
import { createHmac } from "node:crypto";
import { env } from "../../config/env";
import { safeEqual } from "../../common/crypto";
import { AppError } from "../../common/errors";

export interface WebhookEvent { id: string; type: string; providerOrderId?: string; providerPaymentId?: string; amountPaise?: number; currency?: string; method?: string; raw: unknown }
export interface ProviderPayment { id: string; orderId: string; status: "created" | "authorized" | "captured" | "refunded" | "failed"; amountPaise: number; currency: string; method?: string }

/** Provider abstraction: Cashfree and Stripe adapters implement the same surface. */
export interface PaymentProvider {
  readonly name: "RAZORPAY" | "CASHFREE" | "STRIPE";
  createOrder(input: { receipt: string; amountPaise: number; notes: Record<string, string> }): Promise<{ providerOrderId: string }>;
  verifyClientSignature(p: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean;
  fetchPayment(providerPaymentId: string): Promise<ProviderPayment>;
  capture(providerPaymentId: string, amountPaise: number): Promise<ProviderPayment>;
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent;
  refund(providerPaymentId: string, amountPaise: number): Promise<{ refundId: string }>;
}

type RzpPayment = { id: string; order_id: string; status: ProviderPayment["status"]; amount: number; currency: string; method?: string };
const toPayment = (p: RzpPayment): ProviderPayment => ({ id: p.id, orderId: p.order_id, status: p.status, amountPaise: p.amount, currency: p.currency, method: p.method });

/** Razorpay over its REST API (Basic auth with the key pair). */
@Injectable()
export class RazorpayProvider implements PaymentProvider {
  readonly name = "RAZORPAY" as const;
  private readonly logger = new Logger(RazorpayProvider.name);

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const e = env();
    if (!e.RAZORPAY_KEY_ID || !e.RAZORPAY_KEY_SECRET) throw new AppError("PAYMENTS_NOT_CONFIGURED", 503);
    const res = await fetch(`${e.RAZORPAY_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${e.RAZORPAY_KEY_ID}:${e.RAZORPAY_KEY_SECRET}`).toString("base64")}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      this.logger.warn(`Razorpay ${method} ${path.replace(/\/[a-z]+_[A-Za-z0-9]+/g, "/:id")} failed: ${res.status} ${detail.slice(0, 200)}`);
      throw new AppError(res.status === 401 ? "PAYMENTS_NOT_CONFIGURED" : "PAYMENT_PROVIDER_ERROR", res.status === 401 ? 503 : 502);
    }
    return (await res.json()) as T;
  }

  async createOrder(input: { receipt: string; amountPaise: number; notes: Record<string, string> }) {
    const order = await this.call<{ id: string }>("POST", "/orders", { amount: input.amountPaise, currency: "INR", receipt: input.receipt.slice(0, 40), notes: input.notes });
    return { providerOrderId: order.id };
  }

  async fetchPayment(providerPaymentId: string) {
    if (!/^pay_[A-Za-z0-9]{6,32}$/.test(providerPaymentId)) throw new AppError("PAYMENT_SIGNATURE_INVALID", 400);
    return toPayment(await this.call<RzpPayment>("GET", `/payments/${providerPaymentId}`));
  }

  async capture(providerPaymentId: string, amountPaise: number) {
    return toPayment(await this.call<RzpPayment>("POST", `/payments/${providerPaymentId}/capture`, { amount: amountPaise, currency: "INR" }));
  }

  /** Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
  verifyClientSignature(p: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean {
    if (!env().RAZORPAY_KEY_SECRET) return false;
    const expected = createHmac("sha256", env().RAZORPAY_KEY_SECRET).update(`${p.providerOrderId}|${p.providerPaymentId}`).digest("hex");
    return safeEqual(expected, p.signature);
  }

  /** Webhook signature: HMAC_SHA256(raw request body, webhook_secret), constant-time compared. */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent {
    const signature = headers["x-razorpay-signature"];
    const eventId = headers["x-razorpay-event-id"];
    if (typeof signature !== "string" || typeof eventId !== "string" || !env().RAZORPAY_WEBHOOK_SECRET) throw new AppError("WEBHOOK_SIGNATURE_INVALID", 400);
    const expected = createHmac("sha256", env().RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest("hex");
    if (!safeEqual(expected, signature)) throw new AppError("WEBHOOK_SIGNATURE_INVALID", 400);
    const body = JSON.parse(rawBody.toString("utf8")) as {
      event: string;
      payload?: { payment?: { entity?: RzpPayment } };
    };
    const p = body.payload?.payment?.entity;
    return { id: eventId, type: body.event, providerOrderId: p?.order_id, providerPaymentId: p?.id, amountPaise: p?.amount, currency: p?.currency, method: p?.method, raw: body };
  }

  async refund(providerPaymentId: string, amountPaise: number) {
    const r = await this.call<{ id: string }>("POST", `/payments/${providerPaymentId}/refund`, { amount: amountPaise, speed: "normal" });
    return { refundId: r.id };
  }
}
