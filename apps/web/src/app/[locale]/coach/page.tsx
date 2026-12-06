"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CoachShell, ErrorText, useMeta, useName, type BankQuestion } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, formatINR } from "@/lib/api";

interface CoachTest {
  id: string; examId: string; status: string; totalQuestions: number; isFree: boolean; pricePaise: number;
  translations: Array<{ languageCode: string; title: string }>; languagesAvailable: string[]; _count: { attempts: number };
}

/** Coach home: every test with its status, plus publish / unpublish. */
export default function CoachHome() {
  const t = useTranslations("studio");
  const locale = useLocale();
  const name = useName();
  const qc = useQueryClient();
  const meta = useMeta();
  const tests = useQuery({ queryKey: ["coach-tests"], queryFn: () => api<CoachTest[]>("/coach/tests") });
  const bank = useQuery({ queryKey: ["bank", ""], queryFn: () => api<BankQuestion[]>("/coach/questions") });
  const earnings = useQuery({ queryKey: ["coach-earnings"], queryFn: () => api<{ totalPaise: number; sales: number; recent: Array<{ id: string; paidAt: string; taxablePaise: number; sharePercent: number; coachPaise: number; title: Record<string, string> }> }>("/coach/earnings") });
  const [notice, setNotice] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "publish" | "unpublish" }) => api(`/coach/tests/${id}/${action}`, { method: "POST", lang: locale }),
    onSuccess: (_d, v) => { setNotice(v.action === "publish" ? t("published") : null); void qc.invalidateQueries({ queryKey: ["coach-tests"] }); },
  });
  const title = (x: CoachTest) => x.translations.find((tr) => tr.languageCode === locale)?.title ?? x.translations[0]?.title ?? "";

  return (
    <CoachShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("stats", { questions: bank.data?.length ?? 0, tests: tests.data?.length ?? 0 })}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/coach/upload" className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold">{t("navUpload")}</Link>
          <Link href="/coach/ai" className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold">{t("navAi")}</Link>
          <Link href="/coach/tests/new" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">{t("navNewTest")}</Link>
        </div>
      </div>
      <ErrorText error={tests.error ?? act.error} />
      {notice && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-success">{notice}</p>}
      <Card className="overflow-x-auto p-0">
        {tests.data?.length === 0 ? <p className="p-5 text-muted">{t("noTests")}</p> : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-muted">
              <tr><th className="px-4 py-3">{t("colTest")}</th><th>{t("colExam")}</th><th>{t("colQuestions")}</th><th>{t("langs")}</th><th>{t("colStatus")}</th><th>{t("colAttempts")}</th><th className="pr-4">{t("colActions")}</th></tr>
            </thead>
            <tbody>
              {tests.data?.map((x) => (
                <tr key={x.id} className="border-t">
                  <td className="px-4 py-3 font-medium">{title(x)}</td>
                  <td>{name(meta.data?.exams.find((e) => e.id === x.examId)?.name)}</td>
                  <td>{x.totalQuestions}</td>
                  <td>{x.languagesAvailable.join(" + ").toUpperCase() || "—"}</td>
                  <td><span className={x.status === "PUBLISHED" ? "rounded bg-green-100 px-2 py-0.5 text-success" : "rounded bg-gray-100 px-2 py-0.5"}>{t(`status_${x.status}` as "status_DRAFT")}</span></td>
                  <td>{x._count.attempts}</td>
                  <td className="pr-4">
                    {x.status === "PUBLISHED"
                      ? <Button variant="outline" className="min-h-9" disabled={act.isPending} onClick={() => act.mutate({ id: x.id, action: "unpublish" })}>{t("unpublish")}</Button>
                      : <Button className="min-h-9" disabled={act.isPending} onClick={() => act.mutate({ id: x.id, action: "publish" })}>{t("publish")}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card>
        <h2 className="font-semibold">{t("earnings")}</h2>
        {earnings.data && earnings.data.sales === 0 && <p className="mt-1 text-sm text-muted">{t("earningsEmpty")}</p>}
        {earnings.data && earnings.data.sales > 0 && (
          <>
            <p className="mt-1 text-xl font-bold">{t("earningsTotal", { amount: formatINR(earnings.data.totalPaise, locale), count: earnings.data.sales })}</p>
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-muted"><tr><th className="py-1">{t("colTest")}</th><th>{t("sale")}</th><th>{t("yourShare")}</th></tr></thead>
              <tbody>
                {earnings.data.recent.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="py-2">{r.title[locale] ?? r.title.en ?? r.title.hi}</td>
                    <td>{formatINR(r.taxablePaise, locale)}</td>
                    <td>{formatINR(r.coachPaise, locale)} ({r.sharePercent}%)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>
    </CoachShell>
  );
}
