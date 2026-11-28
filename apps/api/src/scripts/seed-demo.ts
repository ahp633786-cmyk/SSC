/**
 * Demo data so the platform can be tried immediately: one admin, one approved
 * coach, one student and a free bilingual SSC CGL mini mock. Safe to re-run.
 * NEVER enable SEED_DEMO in production.
 */
import * as argon2 from "argon2";
import { PrismaClient } from "@srp/db";
import { createHash } from "node:crypto";

const prisma = new PrismaClient();
const PASSWORD = "Demo@12345";

type Q = { s: "GA" | "QUANT" | "REASONING" | "ENGLISH"; c: "A" | "B" | "C" | "D"; en: [string, string, string, string, string, string]; hi: [string, string, string, string, string, string] };
// [question, A, B, C, D, explanation]
const QUESTIONS: Q[] = [
  { s: "GA", c: "A", en: ["Who is known as the Father of the Indian Constitution?", "Dr. B. R. Ambedkar", "Jawaharlal Nehru", "Mahatma Gandhi", "Sardar Patel", "Dr. B. R. Ambedkar chaired the Drafting Committee of the Constituent Assembly."], hi: ["भारतीय संविधान के जनक किसे कहा जाता है?", "डॉ. बी. आर. अंबेडकर", "जवाहरलाल नेहरू", "महात्मा गांधी", "सरदार पटेल", "डॉ. बी. आर. अंबेडकर संविधान सभा की प्रारूप समिति के अध्यक्ष थे।"] },
  { s: "GA", c: "C", en: ["Which river is known as the 'Sorrow of Bihar'?", "Ganga", "Son", "Kosi", "Gandak", "The Kosi frequently changes course and floods north Bihar."], hi: ["किस नदी को 'बिहार का शोक' कहा जाता है?", "गंगा", "सोन", "कोसी", "गंडक", "कोसी बार-बार अपना मार्ग बदलती है और उत्तर बिहार में बाढ़ लाती है।"] },
  { s: "GA", c: "B", en: ["In which year did the Constitution of India come into force?", "1949", "1950", "1947", "1952", "It came into force on 26 January 1950."], hi: ["भारत का संविधान किस वर्ष लागू हुआ?", "1949", "1950", "1947", "1952", "यह 26 जनवरी 1950 को लागू हुआ।"] },
  { s: "QUANT", c: "B", en: ["A can finish a work in 12 days and B in 6 days. Working together, in how many days will they finish it?", "3", "4", "6", "9", "Combined rate = 1/12 + 1/6 = 1/4, so 4 days."], hi: ["A किसी कार्य को 12 दिनों में और B 6 दिनों में पूरा कर सकता है। दोनों मिलकर इसे कितने दिनों में पूरा करेंगे?", "3", "4", "6", "9", "संयुक्त दर = 1/12 + 1/6 = 1/4, अतः 4 दिन।"] },
  { s: "QUANT", c: "D", en: ["What is 15% of 240?", "24", "30", "32", "36", "15/100 × 240 = 36."], hi: ["240 का 15% कितना है?", "24", "30", "32", "36", "15/100 × 240 = 36।"] },
  { s: "QUANT", c: "A", en: ["The ratio of two numbers is 3 : 5 and their sum is 64. What is the smaller number?", "24", "40", "18", "30", "Smaller = 3/8 × 64 = 24."], hi: ["दो संख्याओं का अनुपात 3 : 5 है और उनका योग 64 है। छोटी संख्या क्या है?", "24", "40", "18", "30", "छोटी संख्या = 3/8 × 64 = 24।"] },
  { s: "REASONING", c: "C", en: ["Find the next number: 2, 6, 12, 20, 30, ?", "40", "36", "42", "48", "Differences are 4, 6, 8, 10, 12, so 30 + 12 = 42."], hi: ["अगली संख्या ज्ञात कीजिए: 2, 6, 12, 20, 30, ?", "40", "36", "42", "48", "अंतर 4, 6, 8, 10, 12 हैं, अतः 30 + 12 = 42।"] },
  { s: "REASONING", c: "B", en: ["If CAT is coded as DBU, how is DOG coded?", "EPF", "EPH", "FQH", "CNF", "Each letter moves one place forward: D→E, O→P, G→H."], hi: ["यदि CAT को DBU लिखा जाता है, तो DOG को कैसे लिखा जाएगा?", "EPF", "EPH", "FQH", "CNF", "प्रत्येक अक्षर एक स्थान आगे: D→E, O→P, G→H।"] },
  { s: "ENGLISH", c: "A", en: ["Choose the synonym of 'ABUNDANT'.", "Plentiful", "Scarce", "Rare", "Tiny", "Abundant means existing in large quantities: plentiful."], hi: ["'ABUNDANT' का समानार्थी शब्द चुनिए।", "Plentiful", "Scarce", "Rare", "Tiny", "Abundant का अर्थ है बहुत अधिक मात्रा में: Plentiful।"] },
  { s: "ENGLISH", c: "D", en: ["Choose the antonym of 'ANCIENT'.", "Old", "Antique", "Historic", "Modern", "Ancient means very old; the opposite is modern."], hi: ["'ANCIENT' का विलोम शब्द चुनिए।", "Old", "Antique", "Historic", "Modern", "Ancient का अर्थ बहुत पुराना है; इसका विलोम Modern है।"] },
];

async function upsertUser(email: string, role: "STUDENT" | "COACH" | "ADMIN") {
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 });
  const roleRow = await prisma.role.findUniqueOrThrow({ where: { name: role } });
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, passwordHash, emailVerifiedAt: new Date(), preferredLanguage: "en", roles: { create: { roleId: roleRow.id } } },
  });
}

async function main() {
  const admin = await upsertUser("admin@demo.local", "ADMIN");
  await prisma.adminProfile.upsert({ where: { userId: admin.id }, update: {}, create: { userId: admin.id } });

  const coach = await upsertUser("coach@demo.local", "COACH");
  await prisma.coachProfile.upsert({
    where: { userId: coach.id },
    update: {},
    create: { userId: coach.id, displayName: "Demo Coach", slug: "demo-coach", approvalStatus: "APPROVED", approvedAt: new Date(), approvedById: admin.id },
  });

  const student = await upsertUser("student@demo.local", "STUDENT");
  await prisma.studentProfile.upsert({ where: { userId: student.id }, update: {}, create: { userId: student.id, fullName: "Demo Student", stateCode: "DL", category: "GEN" } });

  if (await prisma.test.findUnique({ where: { slug: "ssc-cgl-free-mini-mock-1" } })) { console.log("Demo data already present"); return; }

  const exam = await prisma.exam.findUniqueOrThrow({ where: { code: "SSC_CGL" } });
  const subjects = Object.fromEntries((await prisma.subject.findMany()).map((s) => [s.code, s.id])) as Record<string, string>;
  const order = ["GA", "QUANT", "REASONING", "ENGLISH"] as const;

  const test = await prisma.test.create({
    data: {
      coachId: coach.id, examId: exam.id, slug: "ssc-cgl-free-mini-mock-1", kind: "FULL", difficulty: "EASY",
      durationSeconds: 10 * 60, marksCorrect: 2, marksNegative: 0.5, totalQuestions: QUESTIONS.length, totalMarks: QUESTIONS.length * 2,
      isFree: true, status: "PUBLISHED", publishedAt: new Date(), languagesAvailable: ["en", "hi"], maxAttempts: 5, maxTabSwitches: 10,
      translations: { create: [
        { languageCode: "en", title: "SSC CGL Free Mini Mock 1", description: "10 questions, 10 minutes, +2 / −0.50" },
        { languageCode: "hi", title: "SSC CGL फ्री मिनी मॉक 1", description: "10 प्रश्न, 10 मिनट, +2 / −0.50" },
      ] },
    },
  });

  let n = 1;
  for (const [i, code] of order.entries()) {
    const section = await prisma.testSection.create({ data: { testId: test.id, subjectId: subjects[code]!, order: i + 1 } });
    for (const q of QUESTIONS.filter((x) => x.s === code)) {
      const tr = (l: "en" | "hi", v: Q["en"]) => ({ languageCode: l, questionText: v[0], optionA: v[1], optionB: v[2], optionC: v[3], optionD: v[4], explanation: v[5], reviewedAt: new Date() });
      const question = await prisma.question.create({
        data: {
          coachId: coach.id, subjectId: subjects[code]!, difficulty: "EASY", correctOption: q.c, status: "APPROVED", source: "MANUAL",
          contentHash: createHash("sha256").update(q.en[0]).digest("hex"),
          translations: { create: [tr("en", q.en), tr("hi", q.hi)] },
        },
      });
      await prisma.testQuestion.create({ data: { testId: test.id, questionId: question.id, sectionId: section.id, order: n++, questionVersion: 1 } });
    }
  }
  console.log("Demo data created: admin@demo.local / coach@demo.local / student@demo.local, password Demo@12345");
}

main().finally(() => prisma.$disconnect());
