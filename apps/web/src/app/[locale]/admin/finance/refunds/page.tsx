"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminShell, Badge, FINANCE_TABS, Stat, SubNav, downloadCsv, fmtDate, rupees, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface Refund {
  id: string; createdAt: string; processedAt: string | null; status: "REQUESTED" | "APPROVED" | "REJECTED" | "PROCESSED"; reason: string;
  amountPaise: number | null; orderId: string; orderTotalPaise: number; invoiceNumber: string | null; email: string; providerRefundId: string | null; reviewedBy: string | null;
}
const tone = { PROCESSED: "green", REQUESTED: "amber", APPROVED: "amber", REJECTED: "red" } as const;

/** Refund history and any student refund requests waiting for a decision. To start a refund, use Payments. */
export default function Refunds() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["fin-refunds"], queryFn: () => api<Refund[]>("/admin/finance/refunds") });
  const act = useMutation({
    mutationFn: ({ r, approve }: { r: Refund; approve: boolean }) => approve
      ? api("/admin/finance/refunds", { method: "POST", json: { orderId: r.orderId, reason: r.reason.length >= 3 ? r.reason : "Approved request", requestId: r.id } })
      : api(`/admin/finance/refunds/${r.id}/reject`, { method: "POST", json: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["fin-refunds"] }),
  });
  const rows = list.data ?? [];
  const done = rows.filter((r) => r.status === "PROCESSED");
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Finance</h1>
      <SubNav items={FINANCE_TABS} />
      <ErrorText error={act.error ?? list.error} />
      <section className="grid gap-3 sm:grid-cols-3">
        <Stat label="Refunds processed" value={done.length} />
        <Stat label="Amount refunded" value={formatINR(done.reduce((a, r) => a + (r.amountPaise ?? 0), 0))} />
        <Stat label="Requests waiting" value={rows.filter((r) => r.status === "REQUESTED").length} />
      </section>
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">To refund an order, find it on the Payments tab and press Refund.</p>
        <Button variant="outline" disabled={!rows.length} onClick={() => downloadCsv("refunds.csv", ["Requested", "Processed", "Email", "Invoice", "Status", "Amount (Rs)", "Order total (Rs)", "Reason", "Razorpay refund id", "By"],
          rows.map((r) => [r.createdAt, r.processedAt, r.email, r.invoiceNumber, r.status, r.amountPaise === null ? "" : rupees(r.amountPaise), rupees(r.orderTotalPaise), r.reason, r.providerRefundId, r.reviewedBy]))}>Download CSV</Button>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>Date</th><th className={th}>Student</th><th className={th}>Invoice</th><th className={th}>Amount</th><th className={th}>Status</th><th className={th}>Reason</th><th className={th}>Razorpay refund</th><th className={th}>By</th><th className={th}></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className={td}>{fmtDate(r.processedAt ?? r.createdAt)}</td>
                <td className={td}>{r.email}</td>
                <td className={td}>{r.invoiceNumber ?? "—"}</td>
                <td className={td}>{r.amountPaise === null ? "—" : formatINR(r.amountPaise)}<p className="text-xs text-muted">of {formatINR(r.orderTotalPaise)}</p></td>
                <td className={td}><Badge tone={tone[r.status]}>{r.status}</Badge></td>
                <td className={td}>{r.reason}</td>
                <td className={`${td} font-mono text-xs`}>{r.providerRefundId ?? "—"}</td>
                <td className={td}>{r.reviewedBy ?? "—"}</td>
                <td className={td}>{r.status === "REQUESTED" && (
                  <span className="flex gap-2"><button className="text-primary underline" disabled={act.isPending} onClick={() => act.mutate({ r, approve: true })}>Refund in full</button>
                    <button className="text-danger underline" disabled={act.isPending} onClick={() => act.mutate({ r, approve: false })}>Reject</button></span>)}</td>
              </tr>
            ))}
            {list.data && !rows.length && <tr><td className={td} colSpan={9}>No refunds yet.</td></tr>}
          </tbody>
        </table>
      </Card>
    </AdminShell>
  );
}
