"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Card } from "@/components/ui/button";
import { api, ApiError, formatINR } from "@/lib/api";

interface Overview {
  defaultCoachSharePercent: number;
  platformSharePercent: number;
  overrides: Array<{ coachId: string; displayName: string; coachSharePercent: number }>;
  history: Array<{ id: string; coachId: string | null; oldPercent: number | null; newPercent: number | null; reason: string; effectiveAt: string }>;
}

/** Admin sets the coach revenue share. Changes apply to orders paid after saving; past orders keep their snapshot. */
export default function RevenueSplitPage() {
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: ["revenue-split"], queryFn: () => api<Overview>("/admin/revenue-split") });
  const { data: money } = useQuery({ queryKey: ["revenue-summary"], queryFn: () => api<{ paidOrders: number; grossPaise: number; gstPaise: number; discountPaise: number; platformPaise: number; coachPaise: number }>("/admin/revenue/summary") });
  const { data: coaches } = useQuery({ queryKey: ["admin-coaches"], queryFn: () => api<Array<{ coachId: string; displayName: string; overridePercent: number | null }>>("/admin/coaches") });
  const [percent, setPercent] = useState<string>("");
  const [reason, setReason] = useState("");
  const [coachId, setCoachId] = useState("");
  const [coachPercent, setCoachPercent] = useState("");
  const [coachReason, setCoachReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const onDone = (o: Overview) => { qc.setQueryData(["revenue-split"], o); void qc.invalidateQueries({ queryKey: ["admin-coaches"] }); setMsg("Saved"); };
  const onErr = (e: unknown) => setMsg(e instanceof ApiError ? e.problem.detail ?? e.problem.code : "Error");
  const saveDefault = useMutation({ mutationFn: () => api<Overview>("/admin/revenue-split/default", { method: "PUT", json: { coachSharePercent: Number(percent), reason } }), onSuccess: onDone, onError: onErr });
  const saveCoach = useMutation({
    mutationFn: () => api<Overview>(`/admin/coaches/${coachId}/revenue-split`, { method: "PUT", json: { coachSharePercent: coachPercent === "" ? null : Number(coachPercent), reason: coachReason } }),
    onSuccess: onDone, onError: onErr,
  });

  if (error) return <p className="p-8 text-danger">{error instanceof ApiError ? error.problem.code : "Error"}</p>;
  const pct = Number(percent);
  const preview = percent !== "" && pct >= 0 && pct <= 100;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">Revenue split</h1>
      {money && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {([["Paid orders", String(money.paidOrders)], ["Collected (incl. GST)", formatINR(money.grossPaise)], ["GST to pay", formatINR(money.gstPaise)], ["Platform share", formatINR(money.platformPaise)], ["Owed to coaches", formatINR(money.coachPaise)]] as const).map(([k, v]) => (
            <Card key={k} className="p-4"><p className="text-xs text-muted">{k}</p><p className="mt-1 text-lg font-bold">{v}</p></Card>
          ))}
        </div>
      )}
      <Card>
        <h2 className="font-semibold">Platform default</h2>
        <p className="mt-1 text-sm text-muted">
          Coaches currently keep <strong>{data?.defaultCoachSharePercent ?? "…"}%</strong> of the taxable amount (after discount, before GST); the platform keeps {data?.platformSharePercent ?? "…"}%.
        </p>
        <form className="mt-4 grid gap-3 sm:grid-cols-[160px_1fr_auto]" onSubmit={(e) => { e.preventDefault(); saveDefault.mutate(); }}>
          <label className="text-sm">Coach share %
            <input type="number" min={0} max={100} step={0.01} required value={percent} onChange={(e) => setPercent(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="text-sm">Reason (kept in the audit log)
            <input required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <Button type="submit" disabled={saveDefault.isPending} className="self-end">Save</Button>
        </form>
        {preview && <p className="mt-2 text-sm">On a ₹100 sale: coach ₹{pct.toFixed(2)}, platform ₹{(100 - pct).toFixed(2)}.</p>}
      </Card>

      <Card>
        <h2 className="font-semibold">Per-coach override</h2>
        <p className="mt-1 text-sm text-muted">Leave the percentage empty to remove an override.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_140px_1fr_auto]" onSubmit={(e) => { e.preventDefault(); saveCoach.mutate(); }}>
          <label className="text-sm">Coach
            <select required value={coachId} onChange={(e) => setCoachId(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="">Choose a coach</option>
              {coaches?.map((c) => (
                <option key={c.coachId} value={c.coachId}>{c.displayName}{c.overridePercent !== null ? ` (now ${c.overridePercent}%)` : ""}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">Coach share %
            <input type="number" min={0} max={100} step={0.01} value={coachPercent} onChange={(e) => setCoachPercent(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="text-sm">Reason
            <input required minLength={3} value={coachReason} onChange={(e) => setCoachReason(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <Button type="submit" disabled={saveCoach.isPending} className="self-end">Save</Button>
        </form>
        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-muted"><th className="py-2">Coach</th><th>Coach share</th></tr></thead>
          <tbody>
            {data?.overrides.map((o) => (
              <tr key={o.coachId} className="border-t"><td className="py-2">{o.displayName}</td><td>{o.coachSharePercent}%</td></tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <h2 className="font-semibold">Change history</h2>
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-muted"><th className="py-2">When</th><th>Scope</th><th>Old</th><th>New</th><th>Reason</th></tr></thead>
          <tbody>
            {data?.history.map((h) => (
              <tr key={h.id} className="border-t">
                <td className="py-2">{new Date(h.effectiveAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                <td>{h.coachId ? coaches?.find((c) => c.coachId === h.coachId)?.displayName ?? `Coach ${h.coachId.slice(0, 8)}` : "Default"}</td>
                <td>{h.oldPercent !== null ? `${h.oldPercent}%` : "—"}</td><td>{h.newPercent ?? "default"}{h.newPercent !== null ? "%" : ""}</td>
                <td>{h.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </main>
  );
}
