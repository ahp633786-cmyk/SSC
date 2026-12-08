"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AdminShell, Badge, FINANCE_TABS, SubNav, downloadCsv, fmtDate, rupees, sel, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface Pay {
  id: string; createdAt: string; status: string; amountPaise: number; method: string | null; providerOrderId: string; providerPaymentId: string | null;
  orderId: string; orderStatus: string; email: string; invoiceNumber: string | null; refundedPaise: number;
}
const tone = (s: string) => (s === "CAPTURED" ? "green" : s === "FAILED" ? "red" : s === "REFUNDED" ? "amber" : "gray") as "green" | "red" | "amber" | "gray";

/** Every payment attempt, with search, and a refund button for paid orders. */
export default function Payments() {
  const qc = useQueryClient();
  const [q, setQ] = useState(""); const [debounced, setDebounced] = useState(""); const [status, setStatus] = useState(""); const [page, setPage] = useState(0);
  const [refunding, setRefunding] = useState<Pay | null>(null);
  useEffect(() => { const t = setTimeout(() => { setDebounced(q.trim()); setPage(0); }, 300); return () => clearTimeout(t); }, [q]);
  const params = new URLSearchParams(Object.entries({ q: debounced, status, page: String(page) }).filter(([, v]) => v));
  const list = useQuery({ queryKey: ["fin-payments", params.toString()], queryFn: () => api<{ total: number; pageSize: number; rows: Pay[] }>(`/admin/finance/payments?${params}`) });
  const d = list.data;
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Finance</h1>
      <SubNav items={FINANCE_TABS} />
      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email, payment id, order id or invoice no." className={`${sel} min-w-72 flex-1`} aria-label="Search payments" />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} className={sel} aria-label="Status">
          <option value="">Any status</option><option value="CAPTURED">Paid</option><option value="CREATED">Started, not paid</option><option value="FAILED">Failed</option><option value="REFUNDED">Refunded</option>
        </select>
        <Button variant="outline" disabled={!d?.rows.length} onClick={() => d && downloadCsv("payments.csv", ["Date", "Email", "Status", "Order status", "Amount (Rs)", "Refunded (Rs)", "Method", "Razorpay payment id", "Invoice"],
          d.rows.map((p) => [p.createdAt, p.email, p.status, p.orderStatus, rupees(p.amountPaise), rupees(p.refundedPaise), p.method, p.providerPaymentId, p.invoiceNumber]))}>Download CSV</Button>
      </div>
      <ErrorText error={list.error} />
      {refunding && <RefundForm pay={refunding} onDone={() => { setRefunding(null); void qc.invalidateQueries({ queryKey: ["fin-payments"] }); void qc.invalidateQueries({ queryKey: ["fin-refunds"] }); }} />}
      <p className="text-sm text-muted">{d ? `${d.total} payments` : "…"}</p>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>Date</th><th className={th}>Student</th><th className={th}>Amount</th><th className={th}>Status</th><th className={th}>Method</th><th className={th}>Razorpay ids</th><th className={th}>Invoice</th><th className={th}></th></tr></thead>
          <tbody>
            {d?.rows.map((p) => {
              const left = p.amountPaise - p.refundedPaise;
              const refundable = (p.orderStatus === "PAID" || p.orderStatus === "PARTIALLY_REFUNDED") && p.status === "CAPTURED" && left > 0;
              return (
                <tr key={p.id} className="border-t">
                  <td className={td}>{fmtDate(p.createdAt)}</td>
                  <td className={td}>{p.email}</td>
                  <td className={td}><p className="font-medium">{formatINR(p.amountPaise)}</p>{p.refundedPaise > 0 && <p className="text-xs text-danger">−{formatINR(p.refundedPaise)} refunded</p>}</td>
                  <td className={td}><Badge tone={tone(p.status)}>{p.status}</Badge>{p.orderStatus === "PARTIALLY_REFUNDED" && <p className="text-xs text-muted">part refunded</p>}</td>
                  <td className={td}>{p.method ?? "—"}</td>
                  <td className={`${td} font-mono text-xs`}>{p.providerPaymentId ?? "—"}<br /><span className="text-muted">{p.providerOrderId}</span></td>
                  <td className={td}>{p.invoiceNumber ?? "—"}</td>
                  <td className={td}>{refundable && <button className="text-danger underline" onClick={() => setRefunding(p)}>Refund</button>}</td>
                </tr>
              );
            })}
            {d && !d.rows.length && <tr><td className={td} colSpan={8}>No payments found.</td></tr>}
          </tbody>
        </table>
      </Card>
      {d && d.total > d.pageSize && (
        <div className="flex items-center gap-3 text-sm">
          <Button variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span>Page {page + 1} of {Math.ceil(d.total / d.pageSize)}</span>
          <Button variant="outline" disabled={(page + 1) * d.pageSize >= d.total} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </AdminShell>
  );
}

function RefundForm({ pay, onDone }: { pay: Pay; onDone: () => void }) {
  const left = pay.amountPaise - pay.refundedPaise;
  const [amount, setAmount] = useState((left / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [revoke, setRevoke] = useState(true);
  const paise = Math.round(Number(amount) * 100);
  const full = paise === left;
  const m = useMutation({
    mutationFn: () => api<{ refundId: string }>("/admin/finance/refunds", { method: "POST", json: { orderId: pay.orderId, amountPaise: paise, reason: reason.trim(), revokeAccess: full || revoke } }),
    onSuccess: onDone,
  });
  return (
    <Card className="space-y-3 border-red-200">
      <h2 className="font-semibold">Refund {pay.email}</h2>
      <p className="text-sm text-muted">Paid {formatINR(pay.amountPaise)}{pay.refundedPaise ? `, already refunded ${formatINR(pay.refundedPaise)}` : ""}. Up to {formatINR(left)} can be refunded. The money goes back through Razorpay to the student's original payment method (usually 5 to 7 working days).</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Amount (₹)<br /><input type="number" min="0.01" step="0.01" max={(left / 100).toFixed(2)} value={amount} onChange={(e) => setAmount(e.target.value)} className={`${sel} w-36`} /></label>
        <label className="min-w-64 flex-1 text-sm">Reason (kept in the audit log)<br /><input value={reason} onChange={(e) => setReason(e.target.value)} className={`${sel} w-full`} placeholder="e.g. Bought by mistake" /></label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={full || revoke} disabled={full} onChange={(e) => setRevoke(e.target.checked)} /> Remove the student's access to this test {full && "(always for a full refund)"}</label>
      <ErrorText error={m.error} />
      <div className="flex gap-2">
        <Button disabled={m.isPending || reason.trim().length < 3 || !(paise > 0 && paise <= left)} onClick={() => m.mutate()}>{m.isPending ? "Refunding…" : `Refund ${formatINR(paise > 0 ? paise : 0)}`}</Button>
        <Button variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </Card>
  );
}
