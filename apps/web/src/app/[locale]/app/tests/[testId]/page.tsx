"use client";
import { useTranslations } from "next-intl";
import { use, useState } from "react";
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
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Card>
        <h1 className="text-xl font-bold">{t("instructions")}</h1>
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
    </main>
  );
}
