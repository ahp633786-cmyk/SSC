"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell, FINANCE_TABS, Stat, SubNav, downloadCsv, rupees, sel, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface Gst {
  rows: Array<{ month: string; placeOfSupply: string; invoices: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }>;
  refunds: Array<{ month: string; amountPaise: number; count: number }>;
}
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
// Indian financial year starts in April.
const fyStart = () => { const n = new Date(); return ym(new Date(n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1, 3, 1)); };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

/** Monthly GST summary by place of supply (state code), for filing GSTR-1 and GSTR-3B. */
export default function GstReport() {
  const [from, setFrom] = useState(fyStart()); const [to, setTo] = useState(ym(new Date()));
  const q = useQuery({ queryKey: ["fin-gst", from, to], queryFn: () => api<Gst>(`/admin/finance/gst?from=${from}&to=${to}`), enabled: !!from && !!to && from <= to });
  const d = q.data;
  const sum = (k: "taxablePaise" | "cgstPaise" | "sgstPaise" | "igstPaise") => d?.rows.reduce((a, r) => a + r[k], 0) ?? 0;
  const months = [...new Set(d?.rows.map((r) => r.month) ?? [])];
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Finance</h1>
      <SubNav items={FINANCE_TABS} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">From<br /><input type="month" value={from} onChange={(e) => setFrom(e.target.value)} className={sel} /></label>
        <label className="text-sm">To<br /><input type="month" value={to} onChange={(e) => setTo(e.target.value)} className={sel} /></label>
        <Button variant="outline" disabled={!d?.rows.length} onClick={() => d && downloadCsv(`gst-${from}-to-${to}.csv`, ["Month", "Place of supply (state code)", "Invoices", "Taxable value (Rs)", "CGST (Rs)", "SGST (Rs)", "IGST (Rs)", "Total tax (Rs)"],
          d.rows.map((r) => [r.month, r.placeOfSupply, r.invoices, rupees(r.taxablePaise), rupees(r.cgstPaise), rupees(r.sgstPaise), rupees(r.igstPaise), rupees(r.cgstPaise + r.sgstPaise + r.igstPaise)]))}>Download CSV</Button>
      </div>
      {from > to && <p className="text-sm text-danger">The start month must be before the end month.</p>}
      <ErrorText error={q.error} />
      {d && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="Taxable value" value={formatINR(sum("taxablePaise"))} />
            <Stat label="CGST" value={formatINR(sum("cgstPaise"))} note="Sales inside your state" />
            <Stat label="SGST" value={formatINR(sum("sgstPaise"))} note="Sales inside your state" />
            <Stat label="IGST" value={formatINR(sum("igstPaise"))} note="Sales to other states" />
            <Stat label="Refunded in period" value={formatINR(d.refunds.reduce((a, r) => a + r.amountPaise, 0))} note="Issue credit notes for these" />
          </section>
          {months.map((m) => {
            const rows = d.rows.filter((r) => r.month === m);
            const refund = d.refunds.find((r) => r.month === m);
            return (
              <Card key={m} className="overflow-x-auto p-0">
                <h2 className="p-4 pb-2 font-semibold">{monthName(m)}</h2>
                <table className="w-full text-sm">
                  <thead className="bg-gray-50"><tr><th className={th}>Place of supply</th><th className={th}>Invoices</th><th className={`${th} text-right`}>Taxable value</th><th className={`${th} text-right`}>CGST</th><th className={`${th} text-right`}>SGST</th><th className={`${th} text-right`}>IGST</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.placeOfSupply} className="border-t">
                        <td className={td}>{r.placeOfSupply}</td><td className={td}>{r.invoices}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatINR(r.taxablePaise)}</td><td className={`${td} text-right tabular-nums`}>{formatINR(r.cgstPaise)}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatINR(r.sgstPaise)}</td><td className={`${td} text-right tabular-nums`}>{formatINR(r.igstPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {refund && <p className="px-4 py-2 text-sm text-danger">{refund.count} refund{refund.count === 1 ? "" : "s"} this month: {formatINR(refund.amountPaise)}</p>}
              </Card>
            );
          })}
          {!months.length && <p className="text-sm text-muted">No invoices in this period.</p>}
          <p className="text-xs text-muted">All sales are B2C at 18% GST (SAC 999293). Give this CSV to your CA for GSTR-1 (B2C summary by state) and GSTR-3B. Refunds need credit notes.</p>
        </>
      )}
    </AdminShell>
  );
}
