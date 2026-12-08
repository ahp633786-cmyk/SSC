"use client";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { Link, usePathname } from "@/i18n/routing";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";

const TABS = [
  ["/admin", "Dashboard"], ["/admin/analytics", "Analytics"], ["/admin/coaches", "Coaches"], ["/admin/users", "Users"], ["/admin/tests", "Tests"],
  ["/admin/content", "Exams & categories"], ["/admin/finance", "Finance"], ["/admin/orders", "Orders"], ["/admin/coupons", "Coupons"],
  ["/admin/revenue-split", "Revenue split"], ["/admin/audit", "Audit log"],
] as const;
const isActive = (path: string, href: string) => (href === "/admin" ? path === href : path === href || path.startsWith(`${href}/`));

export interface Metrics {
  students: number; coaches: number; pendingCoaches: number; newRegistrationsToday: number; concurrentTestTakers: number;
  revenueLast30DaysPaise: number; usersByLanguage: Record<string, number>;
}
export const useMetrics = () => useQuery({ queryKey: ["admin-metrics"], queryFn: () => api<Metrics>("/admin/metrics/overview"), refetchInterval: 30_000 });

/** Admin header, tabs (with a pending-coach badge) and a role check. */
export function AdminShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const path = usePathname();
  const m = useMetrics();
  const forbidden = m.error instanceof ApiError && (m.error.status === 401 || m.error.status === 403);
  return (
    <>
      <SiteHeader />
      <div className="border-b border-gray-200 bg-white">
        <nav aria-label="Admin" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4">
          {TABS.map(([href, label]) => (
            <Link key={href} href={href} className={cn("flex items-center gap-1 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium",
              isActive(path, href) ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink")}>
              {label}
              {href === "/admin/coaches" && !!m.data?.pendingCoaches && <span className="rounded-full bg-primary px-1.5 text-xs text-white">{m.data.pendingCoaches}</span>}
            </Link>
          ))}
        </nav>
      </div>
      <main className={cn("mx-auto space-y-6 px-4 py-8", wide ? "max-w-7xl" : "max-w-6xl")}>
        {forbidden ? <p className="text-danger">This area is for admins. <Link href="/login" className="underline">Log in with an admin account</Link>.</p> : children}
      </main>
    </>
  );
}

export const th = "px-3 py-2 text-left font-medium text-muted";
export const td = "px-3 py-2 align-top";
export const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—");
export const Badge = ({ tone, children }: { tone: "green" | "amber" | "red" | "gray"; children: ReactNode }) => (
  <span className={cn("inline-block rounded px-2 py-0.5 text-xs font-medium",
    { green: "bg-green-100 text-success", amber: "bg-amber-100 text-warning", red: "bg-red-100 text-danger", gray: "bg-gray-100 text-ink" }[tone])}>{children}</span>
);

/** Second row of tabs inside a section (Analytics, Finance). */
export function SubNav({ items }: { items: ReadonlyArray<readonly [string, string]> }) {
  const path = usePathname();
  return (
    <nav aria-label="Section" className="flex flex-wrap gap-2">
      {items.map(([href, label]) => (
        <Link key={href} href={href} className={cn("rounded-full border px-3 py-1 text-sm",
          path === href ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-ink hover:bg-gray-50")}>{label}</Link>
      ))}
    </nav>
  );
}

/** A single headline number. */
export const Stat = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => (
  <div className="rounded-[--radius-card] border border-gray-200 bg-surface p-4 shadow-sm">
    <p className="text-sm text-muted">{label}</p>
    <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
    {note ? <p className="mt-0.5 text-xs text-muted">{note}</p> : null}
  </div>
);

export const ANALYTICS_TABS = [["/admin/analytics", "Users"], ["/admin/analytics/coaches", "Coaches"], ["/admin/analytics/revenue", "Revenue"], ["/admin/analytics/system", "System"]] as const;
export const FINANCE_TABS = [["/admin/finance", "Payments"], ["/admin/finance/refunds", "Refunds"], ["/admin/finance/transactions", "Transactions"], ["/admin/finance/gst", "GST report"], ["/admin/finance/payouts", "Coach payouts"]] as const;
export const sel = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";

/** Download rows as a CSV file (opens in Excel / Google Sheets). */
export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s; // no spreadsheet formulas from data
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const csv = "﻿" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const rupees = (paise: number) => (paise / 100).toFixed(2);
