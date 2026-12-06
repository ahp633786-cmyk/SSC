"use client";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { use, useState } from "react";
import { BuyTest } from "@/components/BuyTest";
import { SiteHeader } from "@/components/SiteHeader";
import type { AttemptStateDto, LanguageMode } from "@srp/contracts";
import { Button, Card } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import { api, ApiError } from "@/lib/api";

/** Instructions screen: pick the test language, confirm, start. The server sets the deadline. */
export default function TestInstructions({ params }: { params: Promise<{ testId: string }> }) {
  const { testId } = use(params);
  const t = useTranslations("test");
  const e = useTranslations("errors");
  const router = useRouter();
  const [mode, setMode] = useState<LanguageMode>("BILINGUAL");
  const [agreed, setAgreed] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const locale = useLocale() as "en" | "hi";
  const tb = useTranslations("buy");
  const access = useQuery({
    queryKey: ["access", testId],
    queryFn: () => api<{ isFree: boolean; pricePaise: number; productId: string | null; entitled: boolean; title: Partial<Record<"en" | "hi", string>>; totalQuestions: number; durationSeconds: number; marksCorrect: number; marksNegative: number }>(`/tests/${testId}/access`),
  });
  const a = access.data;

  async function start() {
    try {
      const s = await api<AttemptStateDto>(`/tests/${testId}/attempts`, { method: "POST", json: { languageMode: mode } });
      await document.documentElement.requestFullscreen?.().catch(() => undefined);
      router.push(`/attempt/${s.attemptId}`);
    } catch (x) {
      const code = x instanceof ApiError ? x.problem.code : "generic";
      setErr(e.has(code) ? e(code) : e("generic"));
    }
  }

  return (
    <>
    <SiteHeader />
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-10">
      {a && (
        <div>
          <h1 className="text-2xl font-bold">{a.title[locale] ?? a.title.en ?? a.title.hi}</h1>
          <p className="mt-1 text-sm text-muted">
            {t("questions", { count: a.totalQuestions })} · {t("minutes", { count: Math.round(a.durationSeconds / 60) })} · {t("marking", { correct: a.marksCorrect, negative: a.marksNegative })}
          </p>
          {!a.isFree && a.entitled && <p className="mt-2 inline-block rounded bg-green-100 px-2 py-0.5 text-sm text-success">{tb("owned")}</p>}
        </div>
      )}
      {access.error instanceof ApiError && <p role="alert" className="text-danger">{access.error.problem.detail}</p>}
      {a && !a.entitled && a.productId && <BuyTest testId={testId} productId={a.productId} pricePaise={a.pricePaise} onUnlocked={() => void access.refetch()} />}
      {a?.entitled && (
      <Card>
        <h2 className="text-xl font-bold">{t("instructions")}</h2>
        <fieldset className="mt-6">
          <legend className="font-semibold">{t("chooseLanguage")}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {(["EN", "HI", "BILINGUAL"] as const).map((m) => (
              <label key={m} className={`cursor-pointer rounded-lg border p-3 text-center ${mode === m ? "border-primary bg-red-50" : "border-gray-200"}`}>
                <input type="radio" name="mode" className="sr-only" checked={mode === m} onChange={() => setMode(m)} />
                {t(`mode${m}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-6 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={agreed} onChange={(x) => setAgreed(x.target.checked)} /> {t("readInstructions")}
        </label>
        {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
        <Button className="mt-6 w-full" disabled={!agreed} onClick={() => void start()}>{t("start")}</Button>
      </Card>
      )}
    </main>
    </>
  );
}
