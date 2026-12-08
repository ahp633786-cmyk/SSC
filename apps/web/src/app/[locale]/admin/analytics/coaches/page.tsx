"use client";
import { useQuery } from "@tanstack/react-query";
import { ANALYTICS_TABS, AdminShell, Badge, Stat, SubNav, downloadCsv, rupees, td, th } from "@/components/admin/AdminShell";
import { RankBars } from "@/components/admin/BarChart";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, formatINR } from "@/lib/api";

interface CoachRow {
  coachId: string; name: string; status: string; tests: number; published: number; attempts30: number; sales: number;
  taxablePaise: number; coachPaise: number; platformPaise: number; paidOutPaise: number; balancePaise: number;
}
interface CoachStats { total: number; active: number; pending: number; coaches: CoachRow[] }

/** Coach counts, the approval queue and a revenue report per coach. */
export default function CoachAnalytics() {
  const q = useQuery({ queryKey: ["an-coaches"], queryFn: () => api<CoachStats>("/admin/analytics/coaches") });
  const d = q.data;
  const rows = d?.coaches.filter((c) => c.status === "APPROVED") ?? [];
  function exportCsv() {
    downloadCsv("coach-revenue-report.csv",
      ["Coach", "Tests", "Published", "Attempts (30 days)", "Sales", "Sales value excl. GST (Rs)", "Coach share (Rs)", "Platform share (Rs)", "Paid out (Rs)", "Balance (Rs)"],
      rows.map((c) => [c.name, c.tests, c.published, c.attempts30, c.sales, rupees(c.taxablePaise), rupees(c.coachPaise), rupees(c.platformPaise), rupees(c.paidOutPaise), rupees(c.balancePaise)]));
  }
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Analytics</h1>
      <SubNav items={ANALYTICS_TABS} />
      <ErrorText error={q.error} />
      {d && (
        <>
          <section className="grid gap-3 sm:grid-cols-3">
            <Stat label="Total coaches (approved)" value={d.total} />
            <Stat label="Active coaches" value={d.active} note="Approved, with a published test or student attempts in the last 30 days" />
            <Link href="/admin/coaches" className="block hover:opacity-90"><Stat label="Coach approval queue" value={d.pending} note={d.pending ? "Open the queue to approve or reject →" : "Nobody waiting"} /></Link>
          </section>
          <section className="grid gap-4 lg:grid-cols-3">
            <Card className="space-y-3 lg:col-span-1">
              <h2 className="text-sm font-semibold">Coach share earned (after refunds)</h2>
              <RankBars rows={rows.filter((c) => c.coachPaise > 0).slice(0, 10).map((c) => ({ label: c.name, value: c.coachPaise }))} format={(v) => formatINR(v)} />
            </Card>
            <Card className="overflow-x-auto p-0 lg:col-span-2">
              <div className="flex items-center justify-between p-4">
                <h2 className="font-semibold">Coach revenue report</h2>
                <Button variant="outline" onClick={exportCsv} disabled={!rows.length}>Download CSV</Button>
              </div>
              <table className="w-full text-sm">
                <thead className="bg-gray-50"><tr><th className={th}>Coach</th><th className={th}>Tests</th><th className={th}>Attempts 30d</th><th className={th}>Sales</th><th className={th}>Sales value</th><th className={th}>Coach share</th><th className={th}>Platform share</th><th className={th}>Paid out</th><th className={th}>Balance</th></tr></thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.coachId} className="border-t">
                      <td className={td}><p className="font-medium">{c.name}</p></td>
                      <td className={td}>{c.published}/{c.tests} <span className="text-xs text-muted">live</span></td>
                      <td className={td}>{c.attempts30}</td>
                      <td className={td}>{c.sales}</td>
                      <td className={td}>{formatINR(c.taxablePaise)}</td>
                      <td className={td}>{formatINR(c.coachPaise)}</td>
                      <td className={td}>{formatINR(c.platformPaise)}</td>
                      <td className={td}>{formatINR(c.paidOutPaise)}</td>
                      <td className={td}>{c.balancePaise < 0 ? <Badge tone="red">{formatINR(c.balancePaise)}</Badge> : formatINR(c.balancePaise)}</td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td className={td} colSpan={9}>No approved coaches yet.</td></tr>}
                </tbody>
              </table>
            </Card>
          </section>
          <p className="text-xs text-muted">Sales value excludes GST. Shares use the split saved on each sale. A negative balance means a refund came after the coach was already paid; it is taken from their next payout.</p>
        </>
      )}
    </AdminShell>
  );
}
