import { Injectable } from "@nestjs/common";
import { createHmac } from "node:crypto";
import Razorpay from "razorpay";
import { env } from "../../config/env";
import { safeEqual } from "../../common/crypto";
import { AppError } from "../../common/errors";

export interface WebhookEvent { id: string; type: string; providerOrderId?: string; providerPaymentId?: string; amountPaise?: number; currency?: string; method?: string; raw: unknown }

/** Provider abstraction: Cashfree and Stripe adapters implement the same surface. */
export interface PaymentProvider {
  readonly name: "RAZORPAY" | "CASHFREE" | "STRIPE";
  createOrder(input: { receipt: string; amountPaise: number; notes: Record<string, string> }): Promise<{ providerOrderId: string }>;
  verifyClientSignature(p: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean;
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent;
  refund(providerPaymentId: string, amountPaise: number): Promise<{ refundId: string }>;
}

@Injectable()
export class RazorpayProvider implements PaymentProvider {
  readonly name = "RAZORPAY" as const;
  private client?: Razorpay;

  private rzp(): Razorpay {
    const e = env();
    if (!e.RAZORPAY_KEY_ID || !e.RAZORPAY_KEY_SECRET) throw new AppError("PAYMENTS_NOT_CONFIGURED", 503);
    return (this.client ??= new Razorpay({ key_id: e.RAZORPAY_KEY_ID, key_secret: e.RAZORPAY_KEY_SECRET }));
  }

  async createOrder(input: { receipt: string; amountPaise: number; notes: Record<string, string> }) {
    const order = await this.rzp().orders.create({ amount: input.amountPaise, currency: "INR", receipt: input.receipt.slice(0, 40), notes: input.notes });
    return { providerOrderId: order.id };
  }

  /** Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
  verifyClientSignature(p: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean {
    const expected = createHmac("sha256", env().RAZORPAY_KEY_SECRET).update(`${p.providerOrderId}|${p.providerPaymentId}`).digest("hex");
    return safeEqual(expected, p.signature);
  }

  /** Webhook signature: HMAC_SHA256(raw request body, webhook_secret), constant-time compared. */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent {
    const signature = headers["x-razorpay-signature"];
    const eventId = headers["x-razorpay-event-id"];
    if (typeof signature !== "string" || typeof eventId !== "string") throw new AppError("WEBHOOK_SIGNATURE_INVALID", 400);
    const expected = createHmac("sha256", env().RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest("hex");
    if (!safeEqual(expected, signature)) throw new AppError("WEBHOOK_SIGNATURE_INVALID", 400);
    const body = JSON.parse(rawBody.toString("utf8")) as {
      event: string;
      payload?: { payment?: { entity?: { id: string; order_id: string; amount: number; currency: string; method?: string } } };
    };
    const p = body.payload?.payment?.entity;
    return { id: eventId, type: body.event, providerOrderId: p?.order_id, providerPaymentId: p?.id, amountPaise: p?.amount, currency: p?.currency, method: p?.method, raw: body };
  }

  async refund(providerPaymentId: string, amountPaise: number) {
    const r = await this.rzp().payments.refund(providerPaymentId, { amount: amountPaise, speed: "normal" });
    return { refundId: r.id };
  }
}
