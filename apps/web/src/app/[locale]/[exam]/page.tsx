import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/SiteHeader";
import { Link } from "@/i18n/routing";
import { API_URL, formatINR } from "@/lib/api";
import { examName, getExams } from "@/lib/catalog";

async function findExam(slug: string, locale: string) {
  const e = (await getExams()).find((x) => x.slug === slug);
  return e ? examName(e, locale) : undefined;
}

interface TestCard { id: string; slug: string; title: string; totalQuestions: number; durationSeconds: number; isFree: boolean; pricePaise: number; languages: string[] }
type Params = { params: Promise<{ locale: string; exam: string }> };

export async function generateStaticParams() { return (await getExams()).map((e) => ({ exam: e.slug })); }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale, exam } = await params;
  const name = await findExam(exam, locale);
  if (!name) return {};
  const t = await getTranslations({ locale, namespace: "meta" });
  const path = `/${exam}`;
  return {
    title: t("examTitle", { exam: name }),
    description: t("examDescription", { exam: name }),
    keywords: [`${name} mock test`, `${name} test series`, `${name} मॉक टेस्ट`],
    alternates: { canonical: locale === "en" ? path : `/hi${path}`, languages: { "en-IN": path, "hi-IN": `/hi${path}`, "x-default": path } },
    openGraph: { title: t("examTitle", { exam: name }), description: t("examDescription", { exam: name }) },
  };
}

export default async function ExamHub({ params }: Params) {
  const { locale, exam } = await params;
  const name = await findExam(exam, locale);
  if (!name) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("test");
  const tests: TestCard[] = await fetch(`${process.env.API_INTERNAL_URL ?? API_URL}/exams/${exam}/tests`, { headers: { "Accept-Language": locale }, next: { revalidate: 300 } })
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-bold">{name}</h1>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tests.map((x) => (
            <li key={x.id} className="flex flex-col rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <span className="text-xs font-semibold uppercase tracking-wide text-primary">{name}</span>
              <h2 className="mt-1 font-semibold">{x.title}</h2>
              <p className="mt-2 text-sm text-muted">
                {t("questions", { count: x.totalQuestions })} · {t("minutes", { count: Math.round(x.durationSeconds / 60) })} · {x.languages.map((l) => l.toUpperCase()).join("/")}
              </p>
              <div className="mt-4 flex items-center justify-between">
                <span className="font-bold">{x.isFree ? t("free") : formatINR(x.pricePaise, locale)}</span>
                <Link href={`/app/tests/${x.id}`} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white">{t("start")}</Link>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
