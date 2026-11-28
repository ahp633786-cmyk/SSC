import { PrismaClient, RoleName } from "@prisma/client";

const prisma = new PrismaClient();

const languages = [
  { code: "en", nameEnglish: "English", nameNative: "English", script: "Latn", isActive: true, sortOrder: 1 },
  { code: "hi", nameEnglish: "Hindi", nameNative: "हिन्दी", script: "Deva", isActive: true, sortOrder: 2 },
  { code: "mr", nameEnglish: "Marathi", nameNative: "मराठी", script: "Deva", sortOrder: 3 },
  { code: "bn", nameEnglish: "Bengali", nameNative: "বাংলা", script: "Beng", sortOrder: 4 },
  { code: "ta", nameEnglish: "Tamil", nameNative: "தமிழ்", script: "Taml", sortOrder: 5 },
  { code: "te", nameEnglish: "Telugu", nameNative: "తెలుగు", script: "Telu", sortOrder: 6 },
  { code: "gu", nameEnglish: "Gujarati", nameNative: "ગુજરાતી", script: "Gujr", sortOrder: 7 },
  { code: "pa", nameEnglish: "Punjabi", nameNative: "ਪੰਜਾਬੀ", script: "Guru", sortOrder: 8 },
];

const exams: Array<{ code: string; slug: string; en: string; hi: string }> = [
  { code: "SSC_CGL", slug: "ssc-cgl", en: "SSC CGL", hi: "एसएससी सीजीएल" },
  { code: "SSC_CHSL", slug: "ssc-chsl", en: "SSC CHSL", hi: "एसएससी सीएचएसएल" },
  { code: "SSC_MTS", slug: "ssc-mts", en: "SSC MTS", hi: "एसएससी एमटीएस" },
  { code: "SSC_GD", slug: "ssc-gd", en: "SSC GD Constable", hi: "एसएससी जीडी कांस्टेबल" },
  { code: "SSC_JE", slug: "ssc-je", en: "SSC JE", hi: "एसएससी जेई" },
  { code: "SSC_CPO", slug: "ssc-cpo", en: "SSC CPO", hi: "एसएससी सीपीओ" },
  { code: "SSC_STENO", slug: "ssc-stenographer", en: "SSC Stenographer", hi: "एसएससी स्टेनोग्राफर" },
  { code: "SSC_SELECTION_POST", slug: "ssc-selection-post", en: "SSC Selection Post", hi: "एसएससी सेलेक्शन पोस्ट" },
];

const subjects = [
  { code: "QUANT", en: "Quantitative Aptitude", hi: "मात्रात्मक योग्यता" },
  { code: "REASONING", en: "General Intelligence & Reasoning", hi: "सामान्य बुद्धि और तर्क" },
  { code: "GA", en: "General Awareness", hi: "सामान्य जागरूकता" },
  { code: "ENGLISH", en: "English Language", hi: "अंग्रेज़ी भाषा" },
];

async function main() {
  for (const l of languages) await prisma.language.upsert({ where: { code: l.code }, update: l, create: l });
  for (const name of Object.values(RoleName)) await prisma.role.upsert({ where: { name }, update: {}, create: { name } });

  for (const [i, e] of exams.entries()) {
    const exam = await prisma.exam.upsert({
      where: { code: e.code },
      update: {},
      create: { code: e.code, slug: e.slug, sortOrder: i },
    });
    for (const [languageCode, name] of [["en", e.en], ["hi", e.hi]] as const) {
      await prisma.examTranslation.upsert({
        where: { examId_languageCode: { examId: exam.id, languageCode } },
        update: { name },
        create: { examId: exam.id, languageCode, name },
      });
    }
  }

  for (const s of subjects) {
    const subject = await prisma.subject.upsert({ where: { code: s.code }, update: {}, create: { code: s.code } });
    for (const [languageCode, name] of [["en", s.en], ["hi", s.hi]] as const) {
      await prisma.subjectTranslation.upsert({
        where: { subjectId_languageCode: { subjectId: subject.id, languageCode } },
        update: { name },
        create: { subjectId: subject.id, languageCode, name },
      });
    }
  }
  console.log("Seed complete");
}

main().finally(() => prisma.$disconnect());
