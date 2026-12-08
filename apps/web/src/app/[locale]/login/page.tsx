"use client";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { AuthTokens } from "@srp/contracts";
import { Button, Card } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/routing";
import { api, ApiError, session } from "@/lib/api";

export default function LoginPage() {
  const t = useTranslations("auth");
  const e = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(form: FormData) {
    setBusy(true); setError(null);
    try {
      const tokens = await api<AuthTokens>("/auth/login", {
        method: "POST", lang: locale,
        json: { email: form.get("email"), password: form.get("password"), preferredLanguage: form.get("preferredLanguage") },
      });
      session.set(tokens);
      // Return to the page that asked for login, but only a path on this site.
      const next = new URLSearchParams(window.location.search).get("next");
      if (next && /^\/(?!\/)[\w\-/.?=&%]*$/.test(next)) { window.location.replace(next); return; }
      const dest = tokens.user.roles.includes("ADMIN") ? "/admin" : tokens.user.roles.includes("COACH") ? "/coach" : "/app";
      router.replace(dest, { locale: tokens.user.preferredLanguage });
    } catch (err) {
      const code = err instanceof ApiError ? err.problem.code : "generic";
      setError(e.has(code) ? e(code) : e("generic"));
    } finally { setBusy(false); }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <Card className="w-full max-w-md">
        <h1 className="text-2xl font-bold">{t("loginTitle")}</h1>
        <form action={onSubmit} className="mt-6 space-y-4">
          <label className="block text-sm font-medium">{t("email")}
            <input name="email" type="email" required autoComplete="email" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block text-sm font-medium">{t("password")}
            <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block text-sm font-medium">{t("preferredLanguage")}
            <select name="preferredLanguage" defaultValue={locale} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="en">English</option>
              <option value="hi" lang="hi">हिन्दी</option>
            </select>
          </label>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={busy} className="w-full">{t("submitLogin")}</Button>
        </form>
        <div className="mt-4 flex justify-between text-sm">
          <Link href="/forgot-password" className="text-primary">{t("forgotPassword")}</Link>
          <span>{t("noAccount")} <Link href="/register" className="text-primary">{t("submitRegister")}</Link></span>
        </div>
      </Card>
    </main>
  );
}
