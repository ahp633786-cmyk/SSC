import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://example.com";
const PATHS = ["", "/ssc-cgl", "/ssc-chsl", "/ssc-mts", "/ssc-gd", "/ssc-je", "/ssc-cpo", "/ssc-stenographer", "/ssc-selection-post"];

/** Every public page in English and Hindi, each listing the other as an alternate. */
export default function sitemap(): MetadataRoute.Sitemap {
  return PATHS.map((p) => ({
    url: `${SITE}${p || "/"}`,
    changeFrequency: "weekly",
    alternates: { languages: { "en-IN": `${SITE}${p || "/"}`, "hi-IN": `${SITE}/hi${p}` } },
  }));
}
