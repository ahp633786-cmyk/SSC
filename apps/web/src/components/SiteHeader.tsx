import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { AuthNav } from "./AuthNav";
import { LanguageSwitcher } from "./LanguageSwitcher";

export function SiteHeader() {
  const t = useTranslations("nav");
  return (
    <header className="sticky top-0 z-30 bg-navy text-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/" className="flex items-center gap-2 font-heading text-lg font-bold">
          <span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-sm">SR</span>
          SSC Ranker Pro
        </Link>
        <nav className="hidden items-center gap-6 text-sm md:flex">
          <Link href="/ssc-cgl" className="hover:underline">{t("exams")}</Link>
          <Link href="/app" className="hover:underline">{t("dashboard")}</Link>
        </nav>
        <div className="flex items-center gap-3">
          <LanguageSwitcher />
          <AuthNav />
        </div>
      </div>
    </header>
  );
}
