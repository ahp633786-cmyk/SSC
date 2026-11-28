"use client";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import type { OptionKey } from "@srp/contracts";
import { Button } from "@/components/ui/button";
import { useExamEngine } from "@/features/attempt/useExamEngine";
import { useRouter } from "@/i18n/routing";
import { cn } from "@/lib/cn";
import { useExamStore } from "@/stores/examStore";
import { BilingualText } from "./BilingualText";

const OPTIONS: OptionKey[] = ["A", "B", "C", "D"];
const fmt = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function ExamRoom({ attemptId }: { attemptId: string }) {
  const t = useTranslations("exam");
  const router = useRouter();
  const { state, remaining, sync, fatal, submitted, select, toggleReview, submit } = useExamEngine(attemptId);
  const { index, setIndex, responses, visited, visit, paletteOpen, togglePalette } = useExamStore();
  const [confirming, setConfirming] = useState(false);

  const q = state?.questions[index];
  useEffect(() => { if (q) visit(q.id); }, [q, visit]);
  useEffect(() => { if (submitted) router.replace(`/app/results/${attemptId}`); }, [submitted, attemptId, router]);

  // Keyboard: 1-4 choose, N next, P previous, M mark for review.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!state || !q || confirming) return;
      const k = e.key.toLowerCase();
      if (["1", "2", "3", "4"].includes(k)) select(q.id, OPTIONS[Number(k) - 1]!);
      else if (k === "n") setIndex(Math.min(index + 1, state.questions.length - 1));
      else if (k === "p") setIndex(Math.max(index - 1, 0));
      else if (k === "m") toggleReview(q.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, q, index, confirming, select, setIndex, toggleReview]);

  const counts = useMemo(() => {
    const all = state?.questions ?? [];
    let answered = 0, marked = 0;
    for (const x of all) { const r = responses[x.id]; if (r?.selected) answered++; if (r?.markedForReview) marked++; }
    return { answered, marked, notAnswered: all.length - answered };
  }, [state, responses]);

  if (fatal) return <p role="alert" className="p-8 text-center text-danger">{fatal === "ATTEMPT_OPEN_ON_OTHER_DEVICE" ? t("otherDevice") : fatal}</p>;
  if (!state || !q) return <p className="p-8 text-center text-muted">…</p>;

  const r = responses[q.id];
  const low = remaining <= 300;
  const statusOf = (qid: string) => {
    const x = responses[qid];
    if (x?.markedForReview) return "review";
    if (x?.selected) return "answered";
    return visited[qid] ? "notAnswered" : "notVisited";
  };

  const Navigator = (
    <nav aria-label={t("navigator")} className="p-4">
      <h2 className="mb-3 text-sm font-semibold">{t("navigator")}</h2>
      <ol className="grid grid-cols-5 gap-2">
        {state.questions.map((x, i) => {
          const st = statusOf(x.id);
          return (
            <li key={x.id}>
              <button
                onClick={() => setIndex(i)}
                aria-current={i === index ? "step" : undefined}
                aria-label={`${i + 1}: ${t(st === "review" ? "markedForReview" : st)}`}
                className={cn(
                  "h-10 w-10 rounded-md border text-sm font-semibold",
                  st === "answered" && "border-success bg-green-100 text-success",
                  st === "review" && "border-review bg-violet-100 text-review",
                  st === "notAnswered" && "border-danger text-danger",
                  st === "notVisited" && "border-gray-300 text-gray-500",
                  i === index && "ring-2 ring-primary ring-offset-1",
                )}
              >{i + 1}</button>
            </li>
          );
        })}
      </ol>
      <ul className="mt-4 space-y-1 text-xs text-gray-600">
        <li>■ <span className="text-success">{t("answered")}</span> {counts.answered}</li>
        <li>■ <span className="text-danger">{t("notAnswered")}</span> {counts.notAnswered}</li>
        <li>■ <span className="text-review">{t("markedForReview")}</span> {counts.marked}</li>
      </ul>
    </nav>
  );

  return (
    <div className="exam-room flex min-h-dvh flex-col bg-white">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-2">
        <h1 className="truncate text-sm font-semibold md:text-base">{state.testTitle}</h1>
        <span className="ms-auto hidden text-sm text-muted sm:inline">{t("questionOf", { current: index + 1, total: state.questions.length })} · {t("remaining", { count: counts.notAnswered })}</span>
        <span aria-live="polite" className="text-xs text-muted">{sync === "offline" ? t("savedOffline") : sync === "synced" ? t("synced") : "…"}</span>
        <time role="timer" aria-label={t("timeLeft")} className={cn("rounded-md px-3 py-1 font-mono text-sm font-bold", low ? "bg-red-100 text-danger" : "bg-gray-100")}>{fmt(remaining)}</time>
      </header>
      <div className="h-1 bg-gray-100"><div className="h-1 bg-primary transition-all" style={{ width: `${(counts.answered / state.questions.length) * 100}%` }} /></div>

      <div className="flex flex-1">
        <aside className="hidden w-64 shrink-0 border-e border-gray-200 md:block">{Navigator}</aside>

        <main className="flex-1 px-4 py-6 md:px-8">
          <p className="text-sm font-semibold text-primary">Q{index + 1}.</p>
          <BilingualText className="mt-2 block text-lg font-medium" text={{ en: q.text.en?.question, hi: q.text.hi?.question }} />
          {!q.text.hi && state.languageMode !== "EN" && <span className="mt-1 inline-block rounded bg-amber-100 px-2 text-xs text-warning">{t("hindiUnavailable")}</span>}

          <fieldset className="mt-6 space-y-3">
            <legend className="sr-only">Options</legend>
            {OPTIONS.map((k) => {
              const chosen = r?.selected === k;
              return (
                <label key={k} className={cn("flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border p-3", chosen ? "border-primary bg-red-50" : "border-gray-200 hover:border-gray-400")}>
                  <input type="radio" name={`q-${q.id}`} className="mt-1 accent-[--color-primary]" checked={chosen} onChange={() => select(q.id, k)} />
                  <span className="font-semibold">{k}</span>
                  <BilingualText text={{ en: q.text.en?.options[k], hi: q.text.hi?.options[k] }} />
                </label>
              );
            })}
          </fieldset>
        </main>
      </div>

      <footer className="sticky bottom-0 z-20 flex flex-wrap items-center gap-2 border-t border-gray-200 bg-white px-4 py-3">
        <Button variant="outline" onClick={() => setIndex(Math.max(index - 1, 0))} disabled={index === 0}>{t("previous")}</Button>
        <Button variant="review" onClick={() => toggleReview(q.id)} aria-pressed={!!r?.markedForReview}>{t("markReview")}</Button>
        <Button variant="ghost" onClick={() => select(q.id, null)}>{t("clear")}</Button>
        <Button variant="outline" className="md:hidden" onClick={() => togglePalette(true)}>{t("navigator")}</Button>
        <Button className="ms-auto" onClick={() => setIndex(Math.min(index + 1, state.questions.length - 1))}>{t("saveNext")}</Button>
        <Button onClick={() => setConfirming(true)} className="bg-navy hover:bg-black">{t("submit")}</Button>
      </footer>

      {paletteOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-40 flex items-end bg-black/40 md:hidden" onClick={() => togglePalette(false)}>
          <div className="max-h-[70dvh] w-full overflow-y-auto rounded-t-2xl bg-white" onClick={(e) => e.stopPropagation()}>{Navigator}</div>
        </div>
      )}

      {confirming && (
        <div role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6">
            <h2 id="confirm-title" className="text-lg font-bold">{t("confirmSubmitTitle")}</h2>
            <p className="mt-2 text-sm text-gray-700">{t("confirmSubmitBody", counts)}</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)}>{t("cancel")}</Button>
              <Button onClick={() => void submit()}>{t("confirmSubmit")}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
