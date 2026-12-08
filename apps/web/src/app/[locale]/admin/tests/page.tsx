"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell, Badge, fmtDate, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, formatINR } from "@/lib/api";

interface T {
  id: string; status: string; isFree: boolean; pricePaise: number; totalQuestions: number; minutes: number; createdAt: string; publishedAt: string | null;
  languages: string[]; attempts: number; coach: string | null; title: Record<string, string>; exam: Record<string, string>;
}
const tone = (s: string) => (s === "PUBLISHED" ? "green" : s === "DRAFT" ? "gray" : "amber") as "green" | "gray" | "amber";

/** Every test on the platform; admin can take one off sale (buyers keep access). */
export default function AdminTests() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const tests = useQuery({ queryKey: ["admin-tests", status], queryFn: () => api<T[]>(`/admin/tests${status ? `?status=${status}` : ""}`) });
  const unpublish = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => api(`/admin/tests/${id}/unpublish`, { method: "POST", json: { reason } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-tests"] }),
  });
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Tests</h1>
      <div className="flex items-center gap-2 text-sm">
        <span>Show</span>
        {["", "PUBLISHED", "DRAFT", "UNLISTED"].map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`rounded-full border px-3 py-1 ${status === s ? "border-primary bg-red-50 text-primary" : "border-gray-300"}`}>{s ? s[0] + s.slice(1).toLowerCase() : "All"}</button>
        ))}
      </div>
      <ErrorText error={unpublish.error ?? tests.error} />
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>Test</th><th className={th}>Coach</th><th className={th}>Exam</th><th className={th}>Price</th><th className={th}>Questions</th><th className={th}>Languages</th><th className={th}>Attempts</th><th className={th}>Status</th><th className={th}></th></tr></thead>
          <tbody>
            {tests.data?.map((t) => (
              <tr key={t.id} className="border-t">
                <td className={td}><p className="font-medium">{t.title.en ?? t.title.hi}</p>{t.title.en && t.title.hi && <p lang="hi" className="hi text-xs text-muted">{t.title.hi}</p>}<p className="text-xs text-muted">created {fmtDate(t.createdAt)}</p></td>
                <td className={td}>{t.coach ?? "Platform"}</td>
                <td className={td}>{t.exam.en ?? t.exam.hi}</td>
                <td className={td}>{t.isFree ? "Free" : formatINR(t.pricePaise)}</td>
                <td className={td}>{t.totalQuestions} · {t.minutes} min</td>
                <td className={td}>{t.languages.join(" + ").toUpperCase() || "—"}</td>
                <td className={td}>{t.attempts}</td>
                <td className={td}><Badge tone={tone(t.status)}>{t.status === "UNLISTED" ? "UNPUBLISHED" : t.status}</Badge></td>
                <td className={`${td} whitespace-nowrap space-x-2`}>
                  {t.status === "PUBLISHED" && <Link href={`/app/tests/${t.id}`} className="text-primary underline">View</Link>}
                  {t.status === "PUBLISHED" && (
                    <button className="text-danger underline" disabled={unpublish.isPending} onClick={() => {
                      const reason = window.prompt("Take this test off sale? Students who already bought it keep access. Reason:");
                      if (reason !== null) unpublish.mutate({ id: t.id, reason: reason.trim() || undefined });
                    }}>Unpublish</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {tests.data?.length === 0 && <p className="p-4 text-muted">No tests here.</p>}
      </Card>
    </AdminShell>
  );
}
