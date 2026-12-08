import { API_URL } from "./api";

export interface CatalogExam { id: string; code: string; slug: string; name: { en?: string; hi?: string }; description: { en?: string; hi?: string } }

/** Used only if the API cannot be reached while the page is being built. */
const FALLBACK: Array<{ slug: string; en: string }> = [
  { slug: "ssc-cgl", en: "SSC CGL" }, { slug: "ssc-chsl", en: "SSC CHSL" }, { slug: "ssc-mts", en: "SSC MTS" }, { slug: "ssc-gd", en: "SSC GD Constable" },
  { slug: "ssc-je", en: "SSC JE" }, { slug: "ssc-cpo", en: "SSC CPO" }, { slug: "ssc-stenographer", en: "SSC Stenographer" }, { slug: "ssc-selection-post", en: "SSC Selection Post" },
];

/** Active exams as set by the admin (Admin → Exams & categories). Cached for 5 minutes. */
export async function getExams(): Promise<CatalogExam[]> {
  try {
    const r = await fetch(`${process.env.API_INTERNAL_URL ?? API_URL}/catalog`, { next: { revalidate: 300 } });
    if (r.ok) {
      const j = (await r.json()) as { exams: CatalogExam[] };
      if (j.exams.length) return j.exams;
    }
  } catch { /* fall through */ }
  return FALLBACK.map((e) => ({ id: e.slug, code: e.slug, slug: e.slug, name: { en: e.en }, description: {} }));
}

export const examName = (e: CatalogExam, locale: string) => (locale === "hi" ? e.name.hi || e.name.en : e.name.en || e.name.hi) ?? e.code;
