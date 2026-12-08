"use client";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { Link, usePathname } from "@/i18n/routing";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";

export type Names = Partial<Record<"en" | "hi", string>>;
export interface Meta {
  exams: Array<{ id: string; code: string; slug: string; name: Names }>;
  subjects: Array<{ id: string; code: string; name: Names }>;
  categories: Array<{ id: string; slug: string; name: Names }>;
}
export interface BankQuestion {
  id: string; subjectId: string; difficulty: "EASY" | "MEDIUM" | "HARD"; correctOption: string;
  source: "MANUAL" | "EXCEL" | "AI"; createdAt: string; text: Names; languages: string[];
}

export function useMeta() {
  return useQuery({ queryKey: ["coach-meta"], queryFn: () => api<Meta>("/coach/questions/meta"), staleTime: 3_600_000 });
}

export function useName() {
  const locale = useLocale() as "en" | "hi";
  return (n: Names | undefined) => (n ? n[locale] ?? n.en ?? n.hi ?? "" : "");
}

/** Shows the API's localized message for an error. */
export function ErrorText({ error }: { error: unknown }) {
  const e = useTranslations("errors");
  if (!error) return null;
  const msg = error instanceof ApiError ? error.problem.detail ?? error.problem.code : e("network");
  return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{msg}</p>;
}

const TABS = [
  ["/coach", "navHome"], ["/coach/upload", "navUpload"], ["/coach/ai", "navAi"], ["/coach/questions", "navBank"], ["/coach/tests/new", "navNewTest"],
] as const;

/** Header, coach tabs and a role check (the meta call is coach-only). */
export function CoachShell({ children }: { children: ReactNode }) {
  const t = useTranslations("studio");
  const path = usePathname();
  const meta = useMeta();
  const forbidden = meta.error instanceof ApiError && (meta.error.status === 401 || meta.error.status === 403);
  return (
    <>
      <SiteHeader />
      <div className="border-b border-gray-200 bg-white">
        <nav aria-label={t("title")} className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          {TABS.map(([href, key]) => (
            <Link key={href} href={href}
              className={cn("whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium", path === href ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink")}>
              {t(key)}
            </Link>
          ))}
        </nav>
      </div>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {forbidden ? (
          <p className="text-danger">{t("notCoach")} <Link href="/login" className="underline">→</Link></p>
        ) : children}
      </main>
    </>
  );
}

export const inputCls = "mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";
