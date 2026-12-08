"use client";
import { useQuery } from "@tanstack/react-query";
import { ANALYTICS_TABS, AdminShell, Badge, Stat, SubNav, td, th } from "@/components/admin/AdminShell";
import { BarChart } from "@/components/admin/BarChart";
import { ErrorText } from "@/components/coach/shared";
import { Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface Usage { total: number; errors5xx: number; errors4xx: number; avgMs: number }
interface System {
  health: { api: string; database: string; redis: string; dbMs: number; redisMs: number; uptimeSeconds: number; memoryMb: number; heapMb: number; loadAvg: number[]; cpus: number; node: string; systemMemoryFreeMb: number; systemMemoryTotalMb: number };
  activeUsers: number; concurrentTestTakers: number;
  api: { lastHour: Array<Usage & { minute: string }>; last14Days: Array<Usage & { day: string }>; today: Usage; todayByArea: Array<{ area: string; requests: number }> };
  ai: { jobsThisMonth: number; failedJobs: number; questionsRequested: number; drafts: { pending: number; accepted: number; rejected: number }; inputTokens: number; outputTokens: number; costPaise: number; byCoach: Array<{ name: string; jobs: number; requested: number; costPaise: number }> };
}
const uptime = (s: number) => (s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m`);
const ok = (v: string) => <Badge tone={v === "ok" ? "green" : "red"}>{v === "ok" ? "✓ Working" : "✕ Down"}</Badge>;
const num = (v: number) => Math.round(v).toLocaleString("en-IN");

/** Live view of the platform: who is online, server health, API traffic and AI spend. Refreshes every 15 seconds. */
export default function SystemAnalytics() {
  const q = useQuery({ queryKey: ["an-system"], queryFn: () => api<System>("/admin/analytics/system"), refetchInterval: 15_000 });
  const d = q.data;
  const h = d?.health;
  const memUsed = h ? Math.round(((h.systemMemoryTotalMb - h.systemMemoryFreeMb) / h.systemMemoryTotalMb) * 100) : 0;
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Analytics</h1>
      <SubNav items={ANALYTICS_TABS} />
      <ErrorText error={q.error} />
      {d && h && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Active sessions" value={d.activeUsers} note="People using the site in the last 20 minutes" />
            <Stat label="Concurrent test takers" value={d.concurrentTestTakers} note="Tests in progress right now" />
            <Stat label="API requests today" value={num(d.api.today.total)} note={`${d.api.today.errors5xx} server errors · ${d.api.today.avgMs} ms average`} />
            <Stat label="AI cost this month" value={formatINR(d.ai.costPaise)} note={`${d.ai.jobsThisMonth} jobs · ${d.ai.questionsRequested} questions asked for`} />
          </section>

          <Card className="space-y-3">
            <h2 className="font-semibold">Server health</h2>
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><p className="text-muted">API</p>{ok(h.api)} <span className="text-xs text-muted">up {uptime(h.uptimeSeconds)} · Node {h.node}</span></div>
              <div><p className="text-muted">Database</p>{ok(h.database)} <span className="text-xs text-muted">{h.dbMs} ms</span></div>
              <div><p className="text-muted">Redis (cache)</p>{ok(h.redis)} <span className="text-xs text-muted">{h.redisMs} ms</span></div>
              <div><p className="text-muted">Server load</p><p className="font-medium">{h.loadAvg[0]} <span className="text-xs font-normal text-muted">on {h.cpus} CPUs (1 min)</span></p></div>
              <div><p className="text-muted">Server memory used</p><p className="font-medium">{memUsed}% <span className="text-xs font-normal text-muted">of {num(h.systemMemoryTotalMb / 1024)} GB</span></p></div>
              <div><p className="text-muted">API process memory</p><p className="font-medium">{h.memoryMb} MB</p></div>
            </div>
            {h.loadAvg[0]! > h.cpus && <p className="text-sm text-warning">⚠ The server is busier than its CPUs can keep up with. Consider a bigger VPS plan.</p>}
          </Card>

          <section className="grid gap-4 lg:grid-cols-2">
            <Card><BarChart title="API requests per minute (last hour)" data={d.api.lastHour.map((m) => ({ label: m.minute, value: m.total, detail: `${m.avgMs} ms avg${m.errors5xx ? ` · ${m.errors5xx} errors` : ""}` }))} format={num} /></Card>
            <Card><BarChart title="API requests per day (last 14 days)" data={d.api.last14Days.map((m) => ({ label: new Date(`${m.day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), value: m.total, detail: `${m.errors5xx} server errors · ${m.errors4xx} rejected` }))} format={num} /></Card>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <Card className="overflow-x-auto p-0">
              <h2 className="p-4 pb-2 font-semibold">API usage today by area</h2>
              <table className="w-full text-sm">
                <thead className="bg-gray-50"><tr><th className={th}>Area</th><th className={`${th} text-right`}>Requests</th></tr></thead>
                <tbody>{d.api.todayByArea.map((a) => <tr key={a.area} className="border-t"><td className={td}>{a.area}</td><td className={`${td} text-right tabular-nums`}>{num(a.requests)}</td></tr>)}
                  {!d.api.todayByArea.length && <tr><td className={td} colSpan={2}>No traffic yet today.</td></tr>}</tbody>
              </table>
            </Card>
            <Card className="space-y-3">
              <h2 className="font-semibold">AI usage this month</h2>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div><p className="text-muted">Generation jobs</p><p className="text-lg font-semibold">{d.ai.jobsThisMonth}</p><p className="text-xs text-muted">{d.ai.failedJobs} failed</p></div>
                <div><p className="text-muted">Drafts accepted</p><p className="text-lg font-semibold">{d.ai.drafts.accepted}</p><p className="text-xs text-muted">{d.ai.drafts.rejected} rejected · {d.ai.drafts.pending} waiting</p></div>
                <div><p className="text-muted">Tokens</p><p className="text-lg font-semibold">{num(d.ai.inputTokens + d.ai.outputTokens)}</p><p className="text-xs text-muted">{num(d.ai.inputTokens)} in · {num(d.ai.outputTokens)} out</p></div>
              </div>
              <table className="w-full text-sm">
                <thead className="bg-gray-50"><tr><th className={th}>Coach</th><th className={th}>Jobs</th><th className={th}>Questions</th><th className={`${th} text-right`}>Cost</th></tr></thead>
                <tbody>{d.ai.byCoach.map((c) => <tr key={c.name} className="border-t"><td className={td}>{c.name}</td><td className={td}>{c.jobs}</td><td className={td}>{c.requested}</td><td className={`${td} text-right`}>{formatINR(c.costPaise)}</td></tr>)}
                  {!d.ai.byCoach.length && <tr><td className={td} colSpan={4}>No AI jobs this month.</td></tr>}</tbody>
              </table>
            </Card>
          </section>
          <p className="text-xs text-muted">Refreshes every 15 seconds. API counts start from when this version was installed.</p>
        </>
      )}
    </AdminShell>
  );
}
