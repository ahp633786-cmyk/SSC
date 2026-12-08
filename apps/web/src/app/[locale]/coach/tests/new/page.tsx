"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { BankList } from "@/components/coach/BankList";
import { CoachShell, ErrorText, inputCls, useMeta, useName, type BankQuestion } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import { api, ApiError } from "@/lib/api";

/** Test builder: details on top, question picker below. Sections are formed by subject automatically. */
export default function NewTestPage() {
  const t = useTranslations("studio");
  const locale = useLocale();
  const name = useName();
  const router = useRouter();
  const qc = useQueryClient();
  const meta = useMeta();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [f, setF] = useState({ examId: "", categoryId: "", titleEn: "", titleHi: "", kind: "FULL", difficulty: "MEDIUM", minutes: 60, marksCorrect: 2, marksNegative: 0.5, maxAttempts: 1, shuffle: false, isFree: true, price: 49 });
  const allBank = useQuery({ queryKey: ["bank", ""], queryFn: () => api<BankQuestion[]>("/coach/questions") });
  const noHindi = allBank.data?.filter((q) => selected.has(q.id) && !q.languages.includes("hi")).length ?? 0;
  const [localError, setLocalError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const el = e.target as HTMLInputElement;
    setF((s) => ({ ...s, [k]: el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value }));
  };

  useEffect(() => {
    const pre = sessionStorage.getItem("srp:preselect");
    if (pre) { setSelected(new Set(JSON.parse(pre) as string[])); sessionStorage.removeItem("srp:preselect"); }
  }, []);

  const save = useMutation({
    mutationFn: async (publish: boolean) => {
      const bank = await qc.fetchQuery({ queryKey: ["bank", ""], queryFn: () => api<BankQuestion[]>("/coach/questions") });
      const bySubject = new Map<string, string[]>();
      for (const q of bank) if (selected.has(q.id)) bySubject.set(q.subjectId, [...(bySubject.get(q.subjectId) ?? []), q.id]);
      const test = await api<{ id: string }>("/coach/tests", {
        method: "POST", lang: locale,
        json: {
          examId: f.examId || meta.data?.exams[0]?.id, categoryId: f.categoryId || undefined, kind: f.kind, difficulty: f.difficulty,
          title: { en: f.titleEn.trim() || undefined, hi: f.titleHi.trim() || undefined },
          durationMinutes: f.minutes, durationSeconds: 0, marksCorrect: f.marksCorrect, marksNegative: f.marksNegative,
          maxAttempts: f.maxAttempts, shuffleQuestions: f.shuffle, allowResume: true,
          isFree: f.isFree, pricePaise: f.isFree ? 0 : Math.round(f.price * 100),
          sections: [...bySubject].map(([subjectId, questionIds]) => ({ subjectId, questionIds })),
        },
      });
      if (publish) await api(`/coach/tests/${test.id}/publish`, { method: "POST", lang: locale });
      return test;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["coach-tests"] }); router.push("/coach"); },
  });

  function submit(publish: boolean) {
    setLocalError(null);
    if (!selected.size) return setLocalError(t("needQuestions"));
    save.mutate(publish);
  }
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <CoachShell>
      <h1 className="text-2xl font-bold">{t("newTestTitle")}</h1>
      <Card>
        <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => { e.preventDefault(); submit(true); }}>
          <label className="text-sm sm:col-span-2">{t("testName")}
            <input required minLength={3} maxLength={200} value={f.titleEn} onChange={set("titleEn")} className={inputCls} />
          </label>
          <label className="text-sm sm:col-span-2">{t("testNameHi")}
            <input maxLength={200} value={f.titleHi} onChange={set("titleHi")} className={inputCls} lang="hi" />
          </label>
          <label className="text-sm">{t("exam")}
            <select value={f.examId} onChange={set("examId")} className={inputCls}>
              {meta.data?.exams.map((x) => <option key={x.id} value={x.id}>{name(x.name)}</option>)}
            </select>
          </label>
          {!!meta.data?.categories?.length && (
            <label className="text-sm">{t("category")}
              <select value={f.categoryId} onChange={set("categoryId")} className={inputCls}>
                <option value="">{t("noCategory")}</option>
                {meta.data.categories.map((c) => <option key={c.id} value={c.id}>{name(c.name)}</option>)}
              </select>
            </label>
          )}
          <label className="text-sm">{t("kind")}
            <select value={f.kind} onChange={set("kind")} className={inputCls}>
              {(["FULL", "SECTIONAL", "CHAPTER", "PYQ", "DAILY"] as const).map((k) => <option key={k} value={k}>{t(`kind_${k}`)}</option>)}
            </select>
          </label>
          <label className="text-sm">{t("difficulty")}
            <select value={f.difficulty} onChange={set("difficulty")} className={inputCls}>
              {(["EASY", "MEDIUM", "HARD"] as const).map((d) => <option key={d} value={d}>{t(d)}</option>)}
            </select>
          </label>
          <label className="text-sm">{t("minutes")}
            <input type="number" min={1} max={600} value={f.minutes} onChange={set("minutes")} className={inputCls} />
          </label>
          <label className="text-sm">{t("marksCorrect")}
            <input type="number" min={0.25} max={10} step={0.25} value={f.marksCorrect} onChange={set("marksCorrect")} className={inputCls} />
          </label>
          <label className="text-sm">{t("marksNegative")}
            <input type="number" min={0} max={10} step={0.25} value={f.marksNegative} onChange={set("marksNegative")} className={inputCls} />
          </label>
          <label className="text-sm">{t("maxAttempts")}
            <input type="number" min={1} max={50} value={f.maxAttempts} onChange={set("maxAttempts")} className={inputCls} />
          </label>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.isFree} onChange={set("isFree")} /> {t("free")}</label>
            {!f.isFree && <label className="block">{t("price")}<input type="number" min={1} max={10000} value={f.price} onChange={set("price")} className={inputCls} /></label>}
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.shuffle} onChange={set("shuffle")} /> {t("shuffle")}</label>
          <div className="flex flex-wrap items-end justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => submit(false)}>{t("saveDraft")}</Button>
            <Button type="submit" disabled={save.isPending}>{t("savePublish")}</Button>
          </div>
        </form>
        <div className="mt-3 space-y-2">
          {noHindi > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-warning">{t("hindiMissing", { count: noHindi })}</p>}
          {localError && <p role="alert" className="text-sm text-danger">{localError}</p>}
          <ErrorText error={save.error} />
          {save.error instanceof ApiError && Array.isArray(save.error.problem.errors) && (
            <ul className="text-xs text-danger">{(save.error.problem.errors as Array<{ path: string; message: string }>).map((e) => <li key={e.path + e.message}>{e.path}: {e.message}</li>)}</ul>
          )}
        </div>
      </Card>
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t("pickQuestions")}</h2>
          <span className="text-sm text-muted">{t("selected", { count: selected.size })} {selected.size > 0 && <button type="button" className="ml-2 underline" onClick={() => setSelected(new Set())}>{t("clear")}</button>}</span>
        </div>
        <BankList selected={selected} onToggle={toggle} onSelectMany={(ids) => setSelected((s) => new Set([...s, ...ids]))} />
      </Card>
    </CoachShell>
  );
}
