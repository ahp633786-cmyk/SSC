"use client";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { SiteHeader } from "@/components/SiteHeader";
import { Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, ApiError, formatINR, session } from "@/lib/api";

interface Exam { slug: string; name: string }
const EXAMS: Exam[] = ["ssc-cgl", "ssc-chsl", "ssc-mts", "ssc-gd", "ssc-je", "ssc-cpo", "ssc-stenographer", "ssc-selection-post"].map((slug) => ({ slug, name: slug }));
interface TestCard { id: string; title: string; totalQuestions: number; durationSeconds: number; isFree: boolean; pricePaise: number; coach: { displayName: string } | null }

/** Student dashboard: leads with the next action, then progress. */
export default function Dashboard() {
  const t = useTranslations("dashboard");
  const tt = useTranslations("test");
  const locale = useLocale();
  const tb = useTranslations("buy");
  const all = useQuery({
    queryKey: ["all-tests", locale],
    queryFn: async () => (await Promise.allSettled(EXAMS.map((e) => api<TestCard[]>(`/exams/${e.slug}/tests`, { lang: locale }))))
      .flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
  });
  const free = { ...all, data: all.data?.filter((x) => x.isFree) };
  const paid = all.data?.filter((x) => !x.isFree) ?? [];

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">{t("greeting", { name: session.user?.email.split("@")[0] ?? "" })}</h1>
          <Link href="/app/orders" className="text-sm font-medium text-primary underline">{tb("myPurchases")}</Link>
        </div>
        <section aria-labelledby="free">
          <h2 id="free" className="text-lg font-semibold">{t("free")}</h2>
          {free.error instanceof ApiError && <p className="text-danger">{free.error.problem.detail}</p>}
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(free.data ?? []).map((x) => (
              <li key={x.id}>
                <Card>
                  <h3 className="font-semibold">{x.title}</h3>
                  <p className="mt-1 text-sm text-muted">{tt("questions", { count: x.totalQuestions })} · {tt("minutes", { count: Math.round(x.durationSeconds / 60) })}</p>
                  <Link href={`/app/tests/${x.id}`} className="mt-4 inline-block rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white">{tt("start")}</Link>
                </Card>
              </li>
            ))}
            {free.data?.length === 0 && <li className="text-muted">{t("empty")}</li>}
          </ul>
        </section>
        {paid.length > 0 && (
          <section aria-labelledby="paid">
            <h2 id="paid" className="text-lg font-semibold">{tb("paidTests")}</h2>
            <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {paid.map((x) => (
                <li key={x.id}>
                  <Card>
                    <h3 className="font-semibold">{x.title}</h3>
                    <p className="mt-1 text-sm text-muted">{tt("questions", { count: x.totalQuestions })} · {tt("minutes", { count: Math.round(x.durationSeconds / 60) })}{x.coach ? ` · ${x.coach.displayName}` : ""}</p>
                    <div className="mt-4 flex items-center justify-between">
                      <span className="font-bold">{formatINR(x.pricePaise, locale)}</span>
                      <Link href={`/app/tests/${x.id}`} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white">{tb("view")}</Link>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
