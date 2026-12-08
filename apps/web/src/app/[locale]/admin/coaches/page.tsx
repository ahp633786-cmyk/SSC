"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell, Badge, fmtDate, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, formatINR } from "@/lib/api";

interface Coach {
  coachId: string; displayName: string; email: string; status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED"; rejectionReason: string | null;
  userStatus: string; emailVerified: boolean; joinedAt: string; overridePercent: number | null; tests: number; questions: number; earnedPaise: number;
}
const tone = { PENDING: "amber", APPROVED: "green", REJECTED: "red", SUSPENDED: "red" } as const;

/** Coach approvals first, then every coach with their split and earnings. */
export default function AdminCoaches() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("");
  const coaches = useQuery({ queryKey: ["admin-coaches-all", filter], queryFn: () => api<Coach[]>(`/admin/coaches/all${filter ? `?status=${filter}` : ""}`) });
  const split = useQuery({ queryKey: ["revenue-split"], queryFn: () => api<{ defaultCoachSharePercent: number }>("/admin/revenue-split") });
  const act = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: "approve" | "reject"; reason?: string }) =>
      api(`/admin/coaches/${id}/${action}`, { method: "POST", json: action === "reject" ? { reason } : undefined }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin-coaches-all"] }); void qc.invalidateQueries({ queryKey: ["admin-metrics"] }); },
  });
  const pending = coaches.data?.filter((c) => c.status === "PENDING") ?? [];

  function reject(c: Coach) {
    const reason = window.prompt(`Reason for rejecting ${c.displayName} (the coach will see this):`);
    if (reason !== null) act.mutate({ id: c.coachId, action: "reject", reason: reason.trim() || undefined });
  }

  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Coaches</h1>
      <ErrorText error={act.error ?? coaches.error} />
      {!filter && pending.length > 0 && (
        <Card className="space-y-3 border-amber-300">
          <h2 className="font-semibold">Waiting for approval ({pending.length})</h2>
          {pending.map((c) => (
            <div key={c.coachId} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <div className="text-sm">
                <p className="font-medium">{c.displayName}</p>
                <p className="text-muted">{c.email} · joined {fmtDate(c.joinedAt)} · email {c.emailVerified ? "verified" : "not verified"}</p>
              </div>
              <div className="flex gap-2">
                <Button className="min-h-9" disabled={act.isPending} onClick={() => act.mutate({ id: c.coachId, action: "approve" })}>Approve</Button>
                <Button className="min-h-9" variant="outline" disabled={act.isPending} onClick={() => reject(c)}>Reject</Button>
              </div>
            </div>
          ))}
        </Card>
      )}
      <div className="flex items-center gap-2 text-sm">
        <span>Show</span>
        {["", "PENDING", "APPROVED", "REJECTED"].map((s) => (
          <button key={s} onClick={() => setFilter(s)} className={`rounded-full border px-3 py-1 ${filter === s ? "border-primary bg-red-50 text-primary" : "border-gray-300"}`}>{s ? s[0] + s.slice(1).toLowerCase() : "All"}</button>
        ))}
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>Coach</th><th className={th}>Status</th><th className={th}>Tests</th><th className={th}>Questions</th><th className={th}>Coach share</th><th className={th}>Earned</th><th className={th}>Actions</th></tr></thead>
          <tbody>
            {coaches.data?.map((c) => (
              <tr key={c.coachId} className="border-t">
                <td className={td}><p className="font-medium">{c.displayName}</p><p className="text-xs text-muted">{c.email}</p>{c.rejectionReason && <p className="text-xs text-danger">Reason: {c.rejectionReason}</p>}</td>
                <td className={td}><Badge tone={tone[c.status]}>{c.status}</Badge>{c.userStatus === "SUSPENDED" && <> <Badge tone="red">Account suspended</Badge></>}</td>
                <td className={td}>{c.tests}</td>
                <td className={td}>{c.questions}</td>
                <td className={td}>{c.overridePercent ?? split.data?.defaultCoachSharePercent}%{c.overridePercent === null ? " (default)" : " (special)"}</td>
                <td className={td}>{formatINR(c.earnedPaise)}</td>
                <td className={`${td} space-x-2 whitespace-nowrap`}>
                  {c.status !== "APPROVED" && <button className="text-primary underline" onClick={() => act.mutate({ id: c.coachId, action: "approve" })}>Approve</button>}
                  {c.status !== "REJECTED" && <button className="text-primary underline" onClick={() => reject(c)}>Reject</button>}
                  <Link href="/admin/revenue-split" className="text-primary underline">Change split</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {coaches.data?.length === 0 && <p className="p-4 text-muted">No coaches here.</p>}
      </Card>
    </AdminShell>
  );
}
