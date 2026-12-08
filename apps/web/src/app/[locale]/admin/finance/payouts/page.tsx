"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell, Badge, FINANCE_TABS, Stat, SubNav, downloadCsv, fmtDate, rupees, sel, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface Balance { coachId: string; name: string; earnedPaise: number; paidOutPaise: number; pendingPaise: number; balancePaise: number; lastPaidAt: string | null }
interface Payout { id: string; coachId: string; coach: string; createdAt: string; periodStart: string; periodEnd: string; grossPaise: number; tdsPaise: number; netPaise: number; status: "PENDING" | "PROCESSING" | "PAID" | "FAILED"; utr: string | null; paidAt: string | null; note: string | null }
const tone = { PENDING: "amber", PROCESSING: "amber", PAID: "green", FAILED: "red" } as const;

/**
 * Coach payouts in two steps: create a payout for what a coach is owed (TDS is held back),
 * send the money from your bank, then mark it paid with the bank's UTR number.
 */
export default function Payouts() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fin-payouts"], queryFn: () => api<{ balances: Balance[]; payouts: Payout[] }>("/admin/finance/payouts") });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["fin-payouts"] });
  const [creating, setCreating] = useState<Balance | null>(null);
  const mark = useMutation({
    mutationFn: ({ id, status, utr }: { id: string; status: "PAID" | "FAILED"; utr?: string }) => api(`/admin/finance/payouts/${id}`, { method: "POST", json: { status, utr } }),
    onSuccess: refresh,
  });
  function markPaid(p: Payout) {
    const utr = window.prompt(`Enter the bank UTR / reference number for the ${formatINR(p.netPaise)} transfer to ${p.coach}:`);
    if (utr && utr.trim()) mark.mutate({ id: p.id, status: "PAID", utr: utr.trim() });
  }
  function markFailed(p: Payout) {
    if (window.confirm(`Mark this payout to ${p.coach} as failed? The amount goes back to their unpaid balance.`)) mark.mutate({ id: p.id, status: "FAILED" });
  }
  const d = q.data;
  const owed = d?.balances.reduce((a, b) => a + Math.max(0, b.balancePaise), 0) ?? 0;
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Finance</h1>
      <SubNav items={FINANCE_TABS} />
      <ErrorText error={mark.error ?? q.error} />
      {d && (
        <>
          <section className="grid gap-3 sm:grid-cols-3">
            <Stat label="Owed to coaches, not yet in a payout" value={formatINR(owed)} />
            <Stat label="Payouts waiting to be sent" value={formatINR(d.payouts.filter((p) => p.status === "PENDING" || p.status === "PROCESSING").reduce((a, p) => a + p.netPaise, 0))} />
            <Stat label="Paid to coaches so far" value={formatINR(d.payouts.filter((p) => p.status === "PAID").reduce((a, p) => a + p.netPaise, 0))} note="After TDS" />
          </section>
          {creating && <CreatePayout coach={creating} onDone={() => { setCreating(null); refresh(); }} />}
          <Card className="overflow-x-auto p-0">
            <h2 className="p-4 pb-2 font-semibold">Coach balances</h2>
            <table className="w-full text-sm">
              <thead className="bg-gray-50"><tr><th className={th}>Coach</th><th className={`${th} text-right`}>Earned (after refunds)</th><th className={`${th} text-right`}>Paid</th><th className={`${th} text-right`}>In a payout</th><th className={`${th} text-right`}>Unpaid balance</th><th className={th}>Last paid</th><th className={th}></th></tr></thead>
              <tbody>
                {d.balances.map((b) => (
                  <tr key={b.coachId} className="border-t">
                    <td className={td}>{b.name}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatINR(b.earnedPaise)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatINR(b.paidOutPaise)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatINR(b.pendingPaise)}</td>
                    <td className={`${td} text-right font-semibold tabular-nums ${b.balancePaise < 0 ? "text-danger" : ""}`}>{formatINR(b.balancePaise)}</td>
                    <td className={td}>{fmtDate(b.lastPaidAt)}</td>
                    <td className={td}>{b.balancePaise > 0 && <button className="text-primary underline" onClick={() => setCreating(b)}>Create payout</button>}</td>
                  </tr>
                ))}
                {!d.balances.length && <tr><td className={td} colSpan={7}>No approved coaches yet.</td></tr>}
              </tbody>
            </table>
          </Card>
          <Card className="overflow-x-auto p-0">
            <div className="flex items-center justify-between p-4 pb-2">
              <h2 className="font-semibold">Payout history</h2>
              <Button variant="outline" disabled={!d.payouts.length} onClick={() => downloadCsv("coach-payouts.csv", ["Created", "Coach", "Period from", "Period to", "Gross (Rs)", "TDS (Rs)", "Net paid (Rs)", "Status", "UTR", "Paid on", "Note"],
                d.payouts.map((p) => [p.createdAt, p.coach, p.periodStart.slice(0, 10), p.periodEnd.slice(0, 10), rupees(p.grossPaise), rupees(p.tdsPaise), rupees(p.netPaise), p.status, p.utr, p.paidAt, p.note]))}>Download CSV</Button>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-gray-50"><tr><th className={th}>Created</th><th className={th}>Coach</th><th className={`${th} text-right`}>Gross</th><th className={`${th} text-right`}>TDS</th><th className={`${th} text-right`}>Net to send</th><th className={th}>Status</th><th className={th}>UTR</th><th className={th}></th></tr></thead>
              <tbody>
                {d.payouts.map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className={td}>{fmtDate(p.createdAt)}{p.note && <p className="text-xs text-muted">{p.note}</p>}</td>
                    <td className={td}>{p.coach}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatINR(p.grossPaise)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatINR(p.tdsPaise)}</td>
                    <td className={`${td} text-right font-semibold tabular-nums`}>{formatINR(p.netPaise)}</td>
                    <td className={td}><Badge tone={tone[p.status]}>{p.status}</Badge>{p.paidAt && <p className="text-xs text-muted">{fmtDate(p.paidAt)}</p>}</td>
                    <td className={`${td} font-mono text-xs`}>{p.utr ?? "—"}</td>
                    <td className={td}>{(p.status === "PENDING" || p.status === "PROCESSING") && (
                      <span className="flex gap-2"><button className="text-primary underline" disabled={mark.isPending} onClick={() => markPaid(p)}>Mark paid</button>
                        <button className="text-danger underline" disabled={mark.isPending} onClick={() => markFailed(p)}>Failed</button></span>)}</td>
                  </tr>
                ))}
                {!d.payouts.length && <tr><td className={td} colSpan={8}>No payouts yet.</td></tr>}
              </tbody>
            </table>
          </Card>
          <p className="text-xs text-muted">The money itself is sent from your bank (NEFT/IMPS/UPI). This page keeps the record. TDS under section 194-O is usually 0.1% for e-commerce operators; check the current rate with your CA.</p>
        </>
      )}
    </AdminShell>
  );
}

function CreatePayout({ coach, onDone }: { coach: Balance; onDone: () => void }) {
  const [amount, setAmount] = useState((coach.balancePaise / 100).toFixed(2));
  const [tds, setTds] = useState("0.1");
  const [note, setNote] = useState("");
  const paise = Math.round(Number(amount) * 100);
  const tdsPaise = Math.round((paise * Number(tds)) / 100);
  const m = useMutation({
    mutationFn: () => api("/admin/finance/payouts", { method: "POST", json: { coachId: coach.coachId, amountPaise: paise, tdsPercent: Number(tds), note: note.trim() || undefined } }),
    onSuccess: onDone,
  });
  const valid = paise > 0 && paise <= coach.balancePaise && Number(tds) >= 0 && Number(tds) <= 30;
  return (
    <Card className="space-y-3 border-primary/40">
      <h2 className="font-semibold">New payout for {coach.name}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Amount (₹), up to {formatINR(coach.balancePaise)}<br /><input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${sel} w-40`} /></label>
        <label className="text-sm">TDS %<br /><input type="number" min="0" max="30" step="0.1" value={tds} onChange={(e) => setTds(e.target.value)} className={`${sel} w-24`} /></label>
        <label className="min-w-56 flex-1 text-sm">Note (optional)<br /><input value={note} onChange={(e) => setNote(e.target.value)} className={`${sel} w-full`} placeholder="e.g. December 2026" /></label>
      </div>
      {valid && <p className="text-sm">TDS held back: <b>{formatINR(tdsPaise)}</b> · Send to the coach: <b>{formatINR(paise - tdsPaise)}</b></p>}
      <ErrorText error={m.error} />
      <div className="flex gap-2">
        <Button disabled={!valid || m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Saving…" : "Create payout"}</Button>
        <Button variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </Card>
  );
}
