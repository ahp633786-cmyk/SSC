import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { Link } from "@/i18n/routing";

const EXAMS = [
  { slug: "ssc-cgl", name: "SSC CGL" }, { slug: "ssc-chsl", name: "SSC CHSL" }, { slug: "ssc-mts", name: "SSC MTS" },
  { slug: "ssc-gd", name: "SSC GD" }, { slug: "ssc-je", name: "SSC JE" }, { slug: "ssc-cpo", name: "SSC CPO" },
  { slug: "ssc-stenographer", name: "SSC Steno" }, { slug: "ssc-selection-post", name: "Selection Post" },
];

export default function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("home");
  const f = useTranslations("footer");
  return (
    <>
      <SiteHeader />
      <main>
        <section className="bg-gradient-to-b from-navy to-[#173a63] text-white">
          <div className="mx-auto max-w-6xl px-4 py-16 md:py-24">
            <h1 className="max-w-3xl text-3xl font-bold leading-tight md:text-5xl">{t("heroTitle")}</h1>
            <p className="mt-4 max-w-2xl text-lg text-white/85">{t("heroSubtitle")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className="rounded-lg bg-primary px-5 py-3 font-semibold hover:bg-primary-hover">{t("ctaPrimary")}</Link>
              <Link href="/ssc-cgl" className="rounded-lg border border-white/40 px-5 py-3 font-semibold hover:bg-white/10">{t("ctaSecondary")}</Link>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12">
          <h2 className="text-2xl font-bold">{t("examsHeading")}</h2>
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {EXAMS.map((e) => (
              <li key={e.slug}>
                <Link href={`/${e.slug}`} className="block rounded-xl border border-gray-200 bg-white p-4 text-center font-semibold shadow-sm hover:border-primary">
                  {e.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-white">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-12 md:grid-cols-3">
            <h2 className="text-2xl font-bold md:col-span-3">{t("whyHeading")}</h2>
            {(["1", "2", "3"] as const).map((n) => (
              <div key={n} className="rounded-xl border border-gray-200 p-5">
                <h3 className="font-semibold">{t(`why${n}Title`)}</h3>
                <p className="mt-2 text-muted">{t(`why${n}Body`)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
      <footer className="bg-navy text-white/80">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-6 px-4 py-8 text-sm">
          <Link href="/privacy">{f("privacy")}</Link>
          <Link href="/terms">{f("terms")}</Link>
          <Link href="/refund-policy">{f("refunds")}</Link>
          <Link href="/grievance">{f("grievance")}</Link>
          <span className="ms-auto">© {new Date().getFullYear()} SSC Ranker Pro. {f("rights")}</span>
        </div>
      </footer>
    </>
  );
}
