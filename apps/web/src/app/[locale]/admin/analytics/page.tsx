"use client";
import { useQuery } from "@tanstack/react-query";
import { ANALYTICS_TABS, AdminShell, Stat, SubNav } from "@/components/admin/AdminShell";
import { BarChart } from "@/components/admin/BarChart";
import { ErrorText } from "@/components/coach/shared";
import { Card } from "@/components/ui/button";
import { api } from "@/lib/api";

interface UserStats {
  totalStudents: number; newToday: number; new7: number; new30: number; activeToday: number; active7: number; active30: number;
  retention30: { joined: number; retained: number; percent: number | null };
  growth: Array<{ day: string; signups: number; total: number }>;
}
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Student numbers: size, activity, sign-ups, retention and growth. */
export default function UserAnalytics() {
  const q = useQuery({ queryKey: ["an-users"], queryFn: () => api<UserStats>("/admin/analytics/users"), refetchInterval: 60_000 });
  const d = q.data;
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Analytics</h1>
      <SubNav items={ANALYTICS_TABS} />
      <ErrorText error={q.error} />
      {d && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total students" value={d.totalStudents.toLocaleString("en-IN")} />
            <Stat label="Active students (30 days)" value={d.active30.toLocaleString("en-IN")} note={`${d.activeToday} today · ${d.active7} in 7 days`} />
            <Stat label="New registrations (30 days)" value={d.new30.toLocaleString("en-IN")} note={`${d.newToday} today · ${d.new7} in 7 days`} />
            <Stat label="Retention rate" value={d.retention30.percent === null ? "—" : `${d.retention30.percent}%`}
              note={d.retention30.joined ? `${d.retention30.retained} of ${d.retention30.joined} students who joined over 30 days ago came back in the last 30 days` : "Shown once students have been with you for 30 days"} />
          </section>
          <Card><BarChart title="New registrations per day (last 90 days)" data={d.growth.map((g) => ({ label: short(g.day), value: g.signups }))} /></Card>
          <Card><BarChart title="Total students (user growth)" data={d.growth.map((g) => ({ label: short(g.day), value: g.total }))} format={(v) => Math.round(v).toLocaleString("en-IN")} /></Card>
          <p className="text-xs text-muted">Active means the student used the site during the period. Days are in Indian time.</p>
        </>
      )}
    </AdminShell>
  );
}
