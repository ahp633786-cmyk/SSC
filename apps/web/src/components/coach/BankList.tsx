"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { api } from "@/lib/api";
import { inputCls, useMeta, useName, type BankQuestion } from "./shared";

/** The coach's question bank with a subject filter; optionally selectable for the test builder. */
export function BankList({ selected, onToggle, onSelectMany }: {
  selected?: Set<string>; onToggle?: (id: string) => void; onSelectMany?: (ids: string[]) => void;
}) {
  const t = useTranslations("studio");
  const name = useName();
  const meta = useMeta();
  const [subjectId, setSubjectId] = useState("");
  const bank = useQuery({ queryKey: ["bank", subjectId], queryFn: () => api<BankQuestion[]>(`/coach/questions${subjectId ? `?subjectId=${subjectId}` : ""}`) });
  const pick = !!onToggle;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">{t("subject")}
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className={inputCls}>
            <option value="">{t("allSubjects")}</option>
            {meta.data?.subjects.map((s) => <option key={s.id} value={s.id}>{name(s.name)}</option>)}
          </select>
        </label>
        {pick && bank.data && bank.data.length > 0 && (
          <button type="button" onClick={() => onSelectMany?.(bank.data.map((q) => q.id))} className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium">{t("selectAll")}</button>
        )}
      </div>
      {bank.data?.length === 0 && <p className="text-muted">{t("bankEmpty")}</p>}
      <ul className="max-h-[32rem] divide-y overflow-y-auto rounded-lg border border-gray-200 bg-white">
        {bank.data?.map((q) => (
          <li key={q.id}>
            <label className={pick ? "flex cursor-pointer gap-3 p-3 hover:bg-gray-50" : "flex gap-3 p-3"}>
              {pick && <input type="checkbox" className="mt-1 h-4 w-4" checked={selected?.has(q.id) ?? false} onChange={() => onToggle?.(q.id)} />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm">{q.text.en ?? q.text.hi}</span>
                {q.text.en && q.text.hi && <span lang="hi" className="hi block text-sm text-gray-600">{q.text.hi}</span>}
                <span className="mt-1 block text-xs text-muted">
                  {name(meta.data?.subjects.find((s) => s.id === q.subjectId)?.name)} · {t(q.difficulty)} · {t(`source_${q.source}`)} · {q.languages.join(" + ").toUpperCase()} · {t("correct")}: {q.correctOption}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
