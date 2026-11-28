"use client";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/routing";
import { api, session } from "@/lib/api";

/** Switches UI language instantly and saves it to the profile when signed in. */
export function LanguageSwitcher() {
  const t = useTranslations("nav");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const change = async (next: "en" | "hi") => {
    if (session.user) await api("/auth/language", { method: "PATCH", json: { preferredLanguage: next } }).catch(() => undefined);
    router.replace(pathname, { locale: next });
  };
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="sr-only">{t("language")}</span>
      <select
        aria-label={t("language")}
        value={locale}
        onChange={(e) => void change(e.target.value as "en" | "hi")}
        className="rounded-md border border-white/30 bg-transparent px-2 py-1 text-white"
      >
        <option value="en" className="text-ink">English</option>
        <option value="hi" className="text-ink" lang="hi">हिन्दी</option>
      </select>
    </label>
  );
}
