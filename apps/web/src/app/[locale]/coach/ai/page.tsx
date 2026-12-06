"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiQuestionDraft } from "@srp/contracts";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CoachShell, ErrorText, inputCls, useMeta, useName } from "@/components/coach/shared";
import { BilingualText } from "@/components/exam/BilingualText";
import { Button, Card } from "@/components/ui/button";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

interface Job { id: string; topicLabel: string; count: number; status: string; error: string | null; createdAt: string; _count: { drafts: number } }
interface Draft { id: string; payload: AiQuestionDraft; flags: string[]; job: { subjectId: string } }
const KEYS = ["A", "B", "C", "D"] as const;

/** AI generation: request drafts, watch progress, then accept or reject each one. */
export default function AiPage() {
  const t = useTranslations("studio");
  const locale = useLocale();
  const name = useName();
  const qc = useQueryClient();
  const meta = useMeta();
  const [form, setForm] = useState({ examCode: "", subjectId: "", topic: "", difficulty: "MEDIUM", count: 5, language: "BILINGUAL", extraInstructions: "" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: k === "count" ? Number(e.target.value) : e.target.value }));

  const jobs = useQuery({
    queryKey: ["ai-jobs"], queryFn: () => api<Job[]>("/coach/ai/jobs"),
    refetchInterval: (q) => (q.state.data?.some((j) => j.status === "QUEUED" || j.status === "RUNNING") ? 3000 : false),
  });
  const running = jobs.data?.some((j) => j.status === "QUEUED" || j.status === "RUNNING");
  const drafts = useQuery({ queryKey: ["ai-drafts"], queryFn: () => api<Draft[]>("/coach/ai/review"), refetchInterval: running ? 3000 : false });

  const generate = useMutation({
    mutationFn: () => api("/coach/ai/jobs", {
      method: "POST", lang: locale,
      json: { ...form, examCode: form.examCode || meta.data?.exams[0]?.code, subjectId: form.subjectId || meta.data?.subjects[0]?.id, extraInstructions: form.extraInstructions || undefined },
    }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai-jobs"] }),
  });
  const review = useMutation({
    mutationFn: async ({ ids, action }: { ids: string[]; action: "accept" | "reject" }) => {
      for (const id of ids) await api(`/coach/ai/review/${id}/${action}`, { method: "POST", lang: locale, json: action === "accept" ? {} : undefined });
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["ai-drafts"] }); void qc.invalidateQueries({ queryKey: ["bank"] }); },
  });
  const clean = drafts.data?.filter((d) => d.flags.length === 0) ?? [];

  return (
    <CoachShell>
      <div>
        <h1 className="text-2xl font-bold">{t("aiTitle")}</h1>
        <p className="mt-1 text-sm text-muted">{t("aiIntro")}</p>
      </div>
      <Card>
        <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => { e.preventDefault(); generate.mutate(); }}>
          <label className="text-sm">{t("exam")}
            <select value={form.examCode} onChange={set("examCode")} className={inputCls}>
              {meta.data?.exams.map((x) => <option key={x.id} value={x.code}>{name(x.name)}</option>)}
            </select>
          </label>
          <label className="text-sm">{t("subject")}
            <select value={form.subjectId} onChange={set("subjectId")} className={inputCls}>
              {meta.data?.subjects.map((x) => <option key={x.id} value={x.id}>{name(x.name)}</option>)}
            </select>
          </label>
          <label className="text-sm">{t("topic")}
            <input required minLength={2} maxLength={120} value={form.topic} onChange={set("topic")} placeholder={t("topicHint")} className={inputCls} />
          </label>
          <label className="text-sm">{t("difficulty")}
            <select value={form.difficulty} onChange={set("difficulty")} className={inputCls}>
              {(["EASY", "MEDIUM", "HARD"] as const).map((d) => <option key={d} value={d}>{t(d)}</option>)}
            </select>
          </label>
          <label className="text-sm">{t("count")}
            <input type="number" min={1} max={50} value={form.count} onChange={set("count")} className={inputCls} />
          </label>
          <label className="text-sm">{t("language")}
            <select value={form.language} onChange={set("language")} className={inputCls}>
              {(["BILINGUAL", "EN", "HI"] as const).map((l) => <option key={l} value={l}>{t(`lang${l}`)}</option>)}
            </select>
          </label>
          <label className="text-sm sm:col-span-2">{t("notes")}
            <input maxLength={500} value={form.extraInstructions} onChange={set("extraInstructions")} className={inputCls} />
          </label>
          <Button type="submit" disabled={generate.isPending || !meta.data} className="self-end">{t("generate")}</Button>
        </form>
        <div className="mt-3"><ErrorText error={generate.error} /></div>
      </Card>

      {!!jobs.data?.length && (
        <Card>
          <h2 className="font-semibold">{t("jobs")}</h2>
          <ul className="mt-3 divide-y text-sm">
            {jobs.data.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{j.topicLabel} · {j.count}</span>
                <span className={cn(j.status === "FAILED" ? "text-danger" : j.status === "COMPLETED" ? "text-success" : "text-warning")}>
                  {t(`job_${j.status}` as "job_DONE")}{j.status === "COMPLETED" ? ` · ${t("drafts", { count: j._count.drafts })}` : ""}
                  {j.error ? ` · ${j.error.includes("AI_NOT_CONFIGURED") ? t("aiNotConfigured") : j.error}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("review")}</h2>
          {clean.length > 0 && <Button disabled={review.isPending} onClick={() => review.mutate({ ids: clean.map((d) => d.id), action: "accept" })}>{t("acceptClean", { count: clean.length })}</Button>}
        </div>
        <ErrorText error={review.error} />
        {drafts.data?.length === 0 && <p className="text-muted">{t("noDrafts")}</p>}
        {drafts.data?.map((d, i) => (
          <Card key={d.id} className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <span className="text-sm font-semibold text-primary">Q{i + 1} · {name(meta.data?.subjects.find((s) => s.id === d.job.subjectId)?.name)} · {t(d.payload.difficulty)}</span>
              <div className="flex gap-2">
                <Button className="min-h-9" disabled={review.isPending} onClick={() => review.mutate({ ids: [d.id], action: "accept" })}>{t("accept")}</Button>
                <Button className="min-h-9" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ ids: [d.id], action: "reject" })}>{t("reject")}</Button>
              </div>
            </div>
            <BilingualText className="block font-medium" text={d.payload.question} />
            <ol className="grid gap-2 sm:grid-cols-2">
              {KEYS.map((k) => (
                <li key={k} className={cn("rounded-lg border p-2 text-sm", d.payload.correct === k ? "border-success bg-green-50" : "border-gray-200")}>
                  <strong className="mr-1">{k}.</strong><BilingualText text={d.payload.options[k]} />
                </li>
              ))}
            </ol>
            {(d.payload.explanation.en || d.payload.explanation.hi) && (
              <details className="text-sm"><summary className="cursor-pointer text-muted">{t("explanation")}</summary><BilingualText className="mt-1 block" text={d.payload.explanation} /></details>
            )}
            {d.flags.length > 0 && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-warning">
                <strong>{t("warnings")}:</strong> {d.flags.map((f) => (t.has(`flag_${f}`) ? t(`flag_${f}` as "flag_MISSING_ENGLISH") : f)).join(" · ")}
              </p>
            )}
          </Card>
        ))}
      </section>
    </CoachShell>
  );
}
