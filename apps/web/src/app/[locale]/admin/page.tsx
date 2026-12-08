"use client";
import { useQuery } from "@tanstack/react-query";
import { AdminShell, useMetrics } from "@/components/admin/AdminShell";
import { Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, formatINR } from "@/lib/api";

interface Revenue { paidOrders: number; grossPaise: number; gstPaise: number; discountPaise: number; platformPaise: number; coachPaise: number }

/** Admin overview: people, activity and money at a glance. */
export default function AdminOverview() {
  const m = useMetrics();
  const r = useQuery({ queryKey: ["revenue-summary"], queryFn: () => api<Revenue>("/admin/revenue/summary") });
  const d = m.data;
  const tiles: Array<[string, string, string?]> = d && r.data ? [
    ["Students", String(d.students)], ["Approved coaches", String(d.coaches)], ["Coaches waiting for approval", String(d.pendingCoaches), "/admin/coaches"],
    ["New sign-ups today", String(d.newRegistrationsToday)], ["Taking a test right now", String(d.concurrentTestTakers)], ["Sales, last 30 days", formatINR(d.revenueLast30DaysPaise)],
    ["Paid orders (all time)", String(r.data.paidOrders)], ["Collected incl. GST", formatINR(r.data.grossPaise)], ["GST to pay", formatINR(r.data.gstPaise)],
    ["Platform share", formatINR(r.data.platformPaise)], ["Owed to coaches", formatINR(r.data.coachPaise)], ["Discounts given", formatINR(r.data.discountPaise)],
  ] : [];
  const langs = d ? Object.entries(d.usersByLanguage) : [];
  const totalUsers = langs.reduce((a, [, n]) => a + n, 0) || 1;
  return (
    <AdminShell>
      <h1 className="text-2xl font-bold">Admin overview</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map(([label, value, href]) => {
          const body = <Card className="h-full p-4"><p className="text-sm text-muted">{label}</p><p className="mt-1 text-2xl font-bold">{value}</p></Card>;
          return href ? <Link key={label} href={href} className="block hover:opacity-90">{body}</Link> : <div key={label}>{body}</div>;
        })}
      </div>
      {langs.length > 0 && (
        <Card>
          <h2 className="font-semibold">Users by language</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {langs.map(([lang, n]) => (
              <li key={lang} className="flex items-center gap-3">
                <span className="w-16">{lang === "hi" ? "Hindi" : lang === "en" ? "English" : lang}</span>
                <span className="h-2 flex-1 rounded bg-gray-100"><span className="block h-2 rounded bg-primary" style={{ width: `${(n / totalUsers) * 100}%` }} /></span>
                <span className="w-10 text-right">{n}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </AdminShell>
  );
}
