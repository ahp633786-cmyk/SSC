"use client";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Card } from "@/components/ui/button";
import { api, ApiError, formatINR, session } from "@/lib/api";

interface Quote { quoteId: string; subtotalPaise: number; discountPaise: number; gstPaise: number; totalPaise: number }
interface OrderRes { orderId: string; providerOrderId: string; amountPaise: number; keyId: string }
interface RzpResponse { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
interface RzpInstance { open(): void; on(event: "payment.failed", cb: (r: { error: { description?: string } }) => void): void }
declare global { interface Window { Razorpay?: new (options: Record<string, unknown>) => RzpInstance } }

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement("script"), { src: "https://checkout.razorpay.com/v1/checkout.js", async: true });
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("checkout"));
    document.head.appendChild(s);
  });
}

/**
 * Price check, then Razorpay Checkout. The server sets every amount; after payment the
 * server verifies with Razorpay before unlocking, and the webhook does the same as a backup.
 */
export function BuyTest({ testId, productId, pricePaise, onUnlocked }: { testId: string; productId: string; pricePaise: number; onUnlocked: () => void }) {
  const t = useTranslations("buy");
  const e = useTranslations("errors");
  const locale = useLocale();
  const [coupon, setCoupon] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "paying" | "confirming">("idle");
  const [msg, setMsg] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const inr = (p: number) => formatINR(p, locale);
  const errText = (x: unknown) => (x instanceof ApiError ? x.problem.detail ?? (e.has(x.problem.code) ? e(x.problem.code) : e("generic")) : e("network"));

  async function getQuote() {
    setState("busy"); setMsg(null);
    try { setQuote(await api<Quote>("/checkout/quote", { method: "POST", lang: locale, json: { productId, couponCode: coupon.trim() || undefined } })); }
    catch (x) { setMsg({ kind: "error", text: errText(x) }); }
    finally { setState("idle"); }
  }

  async function waitForAccess() {
    for (let i = 0; i < 15; i++) {
      const a = await api<{ entitled: boolean }>(`/tests/${testId}/access`).catch(() => ({ entitled: false }));
      if (a.entitled) return true;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return false;
  }

  async function pay() {
    if (!quote) return;
    setState("paying"); setMsg(null);
    try {
      const order = await api<OrderRes>("/orders", { method: "POST", lang: locale, headers: { "Idempotency-Key": crypto.randomUUID() }, json: { quoteId: quote.quoteId } });
      await loadCheckout();
      const rzp = new window.Razorpay!({
        key: order.keyId, order_id: order.providerOrderId, amount: order.amountPaise, currency: "INR",
        name: "SSC Ranker Pro", description: "Mock test", prefill: { email: session.user?.email ?? "" }, theme: { color: "#9b111e" },
        handler: async (r: RzpResponse) => {
          setState("confirming");
          try {
            const res = await api<{ status: string }>("/orders/confirm", { method: "POST", lang: locale, json: { providerOrderId: r.razorpay_order_id, providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } });
            if (res.status === "PAID" || (await waitForAccess())) { setMsg({ kind: "info", text: t("success") }); onUnlocked(); }
            else setMsg({ kind: "info", text: t("confirming") });
          } catch (x) { setMsg({ kind: "error", text: errText(x) }); }
          finally { setState("idle"); }
        },
        modal: { ondismiss: () => { setState("idle"); setMsg({ kind: "info", text: t("cancelled") }); } },
      });
      rzp.on("payment.failed", (r) => setMsg({ kind: "error", text: t("failed", { reason: r.error.description ?? "" }) }));
      rzp.open();
    } catch (x) {
      setState("idle");
      setMsg({ kind: "error", text: x instanceof Error && x.message === "checkout" ? e("network") : errText(x) });
    }
  }

  return (
    <Card className="space-y-4">
      <p className="text-sm text-muted">{t("locked")}</p>
      <p className="text-2xl font-bold">{inr(pricePaise)} <span className="text-sm font-normal text-muted">+ GST</span></p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-48 flex-1 text-sm">{t("coupon")}
          <input value={coupon} onChange={(x) => { setCoupon(x.target.value.toUpperCase()); setQuote(null); }} maxLength={32} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <Button variant="outline" disabled={state !== "idle"} onClick={() => void getQuote()}>{t("apply")}</Button>
      </div>
      {quote && (
        <dl className="grid grid-cols-2 gap-y-1 rounded-lg bg-gray-50 p-3 text-sm">
          <dt>{t("subtotal")}</dt><dd className="text-right">{inr(quote.subtotalPaise)}</dd>
          {quote.discountPaise > 0 && <><dt>{t("discount")}</dt><dd className="text-right text-success">− {inr(quote.discountPaise)}</dd></>}
          <dt>{t("gst")}</dt><dd className="text-right">{inr(quote.gstPaise)}</dd>
          <dt className="font-semibold">{t("total")}</dt><dd className="text-right font-semibold">{inr(quote.totalPaise)}</dd>
        </dl>
      )}
      {quote && <Button className="w-full" disabled={state !== "idle"} onClick={() => void pay()}>{state === "paying" ? t("paying") : state === "confirming" ? t("confirming") : t("pay", { amount: inr(quote.totalPaise) })}</Button>}
      {msg && <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-danger" : "text-sm text-success"}>{msg.text}</p>}
    </Card>
  );
}
