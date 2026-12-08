"use client";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { SiteHeader } from "@/components/SiteHeader";
import { Button, Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, formatINR } from "@/lib/api";

interface Order {
  id: string; status: string; refundedPaise: number; paidAt: string; subtotalPaise: number; discountPaise: number; gstPaise: number; totalPaise: number;
  invoice: { number: string; cgstPaise: number; sgstPaise: number; igstPaise: number; placeOfSupply: string } | null;
  items: Array<{ testId: string; pricePaise: number; title: Partial<Record<"en" | "hi", string>> }>;
}

/** Student purchases with GST invoice details; Print gives a paper or PDF copy. */
export default function OrdersPage() {
  const t = useTranslations("buy");
  const locale = useLocale() as "en" | "hi";
  const inr = (p: number) => formatINR(p, locale);
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api<Order[]>("/orders") });
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">{t("myPurchases")}</h1>
          {!!orders.data?.length && <Button variant="outline" className="print:hidden" onClick={() => window.print()}>{t("print")}</Button>}
        </div>
        {orders.data?.length === 0 && <p className="text-muted">{t("noPurchases")}</p>}
        {orders.data?.map((o) => (
          <Card key={o.id} className="space-y-3 break-inside-avoid">
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="font-semibold">{t("invoice")} {o.invoice?.number}</span>
              <span className="text-muted">{t("paidOn")} {new Date(o.paidAt).toLocaleString(locale === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata" })}</span>
            </div>
            {o.items.map((i) => (
              <div key={i.testId} className="flex justify-between text-sm">
                <Link href={`/app/tests/${i.testId}`} className="underline">{i.title[locale] ?? i.title.en ?? i.title.hi}</Link>
                <span>{inr(i.pricePaise)}</span>
              </div>
            ))}
            <dl className="grid grid-cols-2 gap-y-1 border-t pt-2 text-sm">
              {o.discountPaise > 0 && <><dt>{t("discount")}</dt><dd className="text-right">− {inr(o.discountPaise)}</dd></>}
              {o.invoice && o.invoice.igstPaise > 0 && <><dt>{t("igst")} 18%</dt><dd className="text-right">{inr(o.invoice.igstPaise)}</dd></>}
              {o.invoice && o.invoice.cgstPaise > 0 && <><dt>{t("cgst")} 9%</dt><dd className="text-right">{inr(o.invoice.cgstPaise)}</dd><dt>{t("sgst")} 9%</dt><dd className="text-right">{inr(o.invoice.sgstPaise)}</dd></>}
              <dt className="font-semibold">{t("total")}</dt><dd className="text-right font-semibold">{inr(o.totalPaise)}</dd>
              {o.refundedPaise > 0 && <><dt className="text-danger">{o.status === "REFUNDED" ? t("refundedFull") : t("refundedPart")}</dt><dd className="text-right text-danger">− {inr(o.refundedPaise)}</dd></>}
              {o.invoice && <><dt className="text-muted">{t("placeOfSupply")}</dt><dd className="text-right text-muted">{o.invoice.placeOfSupply}</dd></>}
            </dl>
          </Card>
        ))}
      </main>
    </>
  );
}
