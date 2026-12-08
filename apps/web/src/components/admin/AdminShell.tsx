"use client";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { Link, usePathname } from "@/i18n/routing";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";

const TABS = [
  ["/admin", "Overview"], ["/admin/coaches", "Coaches"], ["/admin/users", "Users"], ["/admin/tests", "Tests"],
  ["/admin/orders", "Orders"], ["/admin/coupons", "Coupons"], ["/admin/revenue-split", "Revenue split"], ["/admin/audit", "Audit log"],
] as const;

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
              path === href ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink")}>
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
