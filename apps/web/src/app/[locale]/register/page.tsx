"use client";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Card } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { api, ApiError } from "@/lib/api";

const STATES = ["AN","AP","AR","AS","BR","CH","CG","DL","GA","GJ","HR","HP","JK","JH","KA","KL","LA","MP","MH","MN","ML","MZ","NL","OD","PB","PY","RJ","SK","TN","TS","TR","UP","UK","WB"];

export default function RegisterPage() {
  const t = useTranslations("auth");
  const e = useTranslations("errors");
  const locale = useLocale();
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(f: FormData) {
    setError(null);
    try {
      await api("/auth/register", {
        method: "POST", lang: locale,
        json: {
          email: f.get("email"), password: f.get("password"), fullName: f.get("fullName"),
          preferredLanguage: f.get("preferredLanguage"), stateCode: f.get("stateCode") || undefined,
          category: f.get("category") || undefined, acceptTerms: f.get("acceptTerms") === "on",
        },
      });
      setDone(String(f.get("email")));
    } catch (err) {
      const code = err instanceof ApiError ? err.problem.code : "generic";
      setError(e.has(code) ? e(code) : err instanceof ApiError && err.problem.errors ? JSON.stringify(err.problem.errors) : e("generic"));
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <Card className="w-full max-w-md">
        <h1 className="text-2xl font-bold">{t("registerTitle")}</h1>
        {done ? <p className="mt-4">{t("verifyEmailSent", { email: done })}</p> : (
          <form action={onSubmit} className="mt-6 space-y-4">
            <label className="block text-sm font-medium">{t("fullName")}<input name="fullName" required minLength={2} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" /></label>
            <label className="block text-sm font-medium">{t("email")}<input name="email" type="email" required autoComplete="email" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" /></label>
            <label className="block text-sm font-medium">{t("password")}<input name="password" type="password" required minLength={10} autoComplete="new-password" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium">State<select name="stateCode" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"><option value="">—</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
              <label className="block text-sm font-medium">Category<select name="category" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"><option value="">—</option>{["GEN","OBC","SC","ST","EWS"].map((c) => <option key={c}>{c}</option>)}</select></label>
            </div>
            <label className="block text-sm font-medium">{t("preferredLanguage")}
              <select name="preferredLanguage" defaultValue={locale} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"><option value="en">English</option><option value="hi" lang="hi">हिन्दी</option></select>
            </label>
            <label className="flex items-center gap-2 text-sm"><input name="acceptTerms" type="checkbox" required /> {t("acceptTerms")}</label>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <Button type="submit" className="w-full">{t("submitRegister")}</Button>
          </form>
        )}
        <p className="mt-4 text-sm">{t("haveAccount")} <Link href="/login" className="text-primary">{t("submitLogin")}</Link></p>
      </Card>
    </main>
  );
}
