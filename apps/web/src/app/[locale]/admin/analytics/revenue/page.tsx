"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ANALYTICS_TABS, AdminShell, Stat, SubNav, downloadCsv, rupees } from "@/components/admin/AdminShell";
import { BarChart, RankBars } from "@/components/admin/BarChart";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";
import { cn } from "@/lib/cn";

type Period = "day" | "week" | "month" | "year";
interface Dim { label: string; orders: number; pricePaise: number }
interface Revenue {
  period: Period;
  totals: { todayPaise: number; weekPaise: number; monthPaise: number; yearPaise: number; allPaise: number };
  series: Array<{ bucket: string; orders: number; grossPaise: number; taxablePaise: number; gstPaise: number }>;
  byCoach: Dim[]; byCategory: Dim[]; byExam: Dim[];
}
const PERIODS: Array<[Period, string, string]> = [["day", "Daily", "last 30 days"], ["week", "Weekly", "last 26 weeks"], ["month", "Monthly", "last 24 months"], ["year", "Annual", "last 10 years"]];
const label = (b: string, p: Period) => {
  const d = new Date(`${b}T00:00:00Z`);
  if (p === "year") return String(d.getUTCFullYear());
  if (p === "month") return d.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
};
const inr = (v: number) => formatINR(Math.round(v));

/** Money collected per day/week/month/year, and which coaches, categories and exams it came from. */
export default function RevenueAnalytics() {
  const [period, setPeriod] = useState<Period>("day");
  const q = useQuery({ queryKey: ["an-revenue", period], queryFn: () => api<Revenue>(`/admin/analytics/revenue?period=${period}`) });
  const d = q.data;
  const p = PERIODS.find((x) => x[0] === period)!;
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Analytics</h1>
      <SubNav items={ANALYTICS_TABS} />
      <ErrorText error={q.error} />
      {d && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="Today" value={inr(d.totals.todayPaise)} />
            <Stat label="This week" value={inr(d.totals.weekPaise)} note="Monday to today" />
            <Stat label="This month" value={inr(d.totals.monthPaise)} />
            <Stat label="This year" value={inr(d.totals.yearPaise)} note="Calendar year" />
            <Stat label="All time" value={inr(d.totals.allPaise)} />
          </section>
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label="Period" className="flex gap-1">
                {PERIODS.map(([k, name]) => (
                  <button key={k} type="button" onClick={() => setPeriod(k)} aria-pressed={period === k}
                    className={cn("rounded-full border px-3 py-1 text-sm", period === k ? "border-primary bg-primary text-white" : "border-gray-300 bg-white hover:bg-gray-50")}>{name}</button>
                ))}
              </div>
              <Button variant="outline" onClick={() => downloadCsv(`revenue-${period}.csv`, ["Period starting", "Orders", "Collected incl. GST (Rs)", "Taxable value (Rs)", "GST (Rs)"],
                d.series.map((s) => [s.bucket, s.orders, rupees(s.grossPaise), rupees(s.taxablePaise), rupees(s.gstPaise)]))}>Download CSV</Button>
            </div>
            <BarChart title={`${p[1]} revenue, collected incl. GST (${p[2]})`} format={inr}
              data={d.series.map((s) => ({ label: label(s.bucket, period), value: s.grossPaise, detail: `${s.orders} order${s.orders === 1 ? "" : "s"} · GST ${formatINR(s.gstPaise)}` }))} />
          </Card>
          <section className="grid gap-4 lg:grid-cols-3">
            {([["Revenue by coach", d.byCoach], ["Revenue by test category", d.byCategory], ["Revenue by exam", d.byExam]] as const).map(([title, rows]) => (
              <Card key={title} className="space-y-3">
                <h2 className="text-sm font-semibold">{title}</h2>
                <RankBars rows={rows.map((r) => ({ label: r.label, value: r.pricePaise, detail: `· ${r.orders}` }))} format={inr} />
              </Card>
            ))}
          </section>
          <p className="text-xs text-muted">Totals are money collected including GST, in Indian time. The coach, category and exam lists use the list price before GST and discounts, with the number of orders after the dot. Refunds are on the Finance → Refunds page.</p>
        </>
      )}
    </AdminShell>
  );
}
