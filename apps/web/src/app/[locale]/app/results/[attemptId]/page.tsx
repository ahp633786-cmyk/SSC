"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { use } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { Card } from "@/components/ui/button";
import { api } from "@/lib/api";

interface Result {
  score: number; totalMarks: number; percentage: number; air: number | null; stateRank: number | null; categoryRank: number | null;
  percentile: number | null; accuracy: number; timeSpentSeconds: number | null; correct: number; incorrect: number; unattempted: number;
  subjects: Array<{ subject: string; score: number; correct: number; wrong: number; unattempted: number; timeSpentSeconds: number }>;
}

export default function ResultsPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = use(params);
  const t = useTranslations("results");
  const s = useTranslations("subjects");
  const { data } = useQuery({ queryKey: ["result", attemptId], queryFn: () => api<Result>(`/attempts/${attemptId}/result`) });
  if (!data) return <p className="p-8 text-center">…</p>;
  const tiles: Array<[string, string | number]> = [
    [t("score"), `${data.score} / ${data.totalMarks}`], [t("rank"), data.air ?? "—"], [t("percentile"), data.percentile ?? "—"],
    [t("accuracy"), `${data.accuracy}%`], [t("percentage"), `${data.percentage}%`],
    [t("timeSpent"), `${Math.round((data.timeSpentSeconds ?? 0) / 60)} min`], [t("correct"), data.correct], [t("incorrect"), data.incorrect], [t("unattempted"), data.unattempted],
    [t("stateRank"), data.stateRank ?? "—"], [t("categoryRank"), data.categoryRank ?? "—"],
  ];
  const max = Math.max(1, ...data.subjects.map((x) => Math.abs(x.score)));
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {tiles.map(([label, value]) => (
            <li key={label}><Card className="p-4"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-xl font-bold">{value}</p></Card></li>
          ))}
        </ul>
        <Card>
          <h2 className="font-semibold">{t("subjectWise")}</h2>
          <ul className="mt-4 space-y-3">
            {data.subjects.map((x) => (
              <li key={x.subject}>
                <div className="flex justify-between text-sm"><span>{s.has(x.subject) ? s(x.subject) : x.subject}</span><span>{x.score} · ✓{x.correct} ✗{x.wrong} –{x.unattempted}</span></div>
                <div className="mt-1 h-2 rounded bg-gray-100"><div className="h-2 rounded bg-primary" style={{ width: `${Math.max(0, (x.score / max) * 100)}%` }} /></div>
              </li>
            ))}
          </ul>
        </Card>
      </main>
    </>
  );
}
