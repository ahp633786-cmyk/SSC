import type { QuestionInput } from "@srp/contracts";
import { parseCsv } from "../../common/csv";

/** Column names coaches can use (case and spacing ignored). The template uses the first name of each. */
const ALIASES: Record<string, string[]> = {
  subject: ["subject", "विषय"],
  difficulty: ["difficulty", "level"],
  correct: ["correct", "answer", "correct_option", "correct answer"],
  question_en: ["question_en", "question", "question (english)"],
  option_a_en: ["option_a_en", "option_a", "a"],
  option_b_en: ["option_b_en", "option_b", "b"],
  option_c_en: ["option_c_en", "option_c", "c"],
  option_d_en: ["option_d_en", "option_d", "d"],
  explanation_en: ["explanation_en", "explanation", "solution"],
  question_hi: ["question_hi", "प्रश्न"],
  option_a_hi: ["option_a_hi"],
  option_b_hi: ["option_b_hi"],
  option_c_hi: ["option_c_hi"],
  option_d_hi: ["option_d_hi"],
  explanation_hi: ["explanation_hi", "व्याख्या"],
};
export const TEMPLATE_COLUMNS = Object.keys(ALIASES);

const SUBJECT_WORDS: Record<string, string[]> = {
  QUANT: ["quant", "quantitative aptitude", "maths", "math", "mathematics", "गणित", "संख्यात्मक अभियोग्यता"],
  REASONING: ["reasoning", "general intelligence", "general intelligence and reasoning", "तर्कशक्ति", "रीजनिंग"],
  GA: ["ga", "gk", "general awareness", "general knowledge", "सामान्य ज्ञान", "सामान्य जागरूकता"],
  ENGLISH: ["english", "english language", "अंग्रेज़ी", "अंग्रेजी"],
};

const norm = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/[\s_-]+/g, " ");

export type ParsedRow = { row: number; input: QuestionInput } | { row: number; error: string };

/** Turns CSV text into validated question inputs, one result per data row (row numbers match the spreadsheet). */
export function parseQuestionCsv(csv: string, subjectIdByCode: Map<string, string>): ParsedRow[] {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [{ row: 1, error: "The file has no question rows under the header." }];
  const header = rows[0]!.map(norm);
  const col: Record<string, number> = {};
  for (const [key, names] of Object.entries(ALIASES)) {
    const i = header.findIndex((h) => names.map(norm).includes(h));
    if (i >= 0) col[key] = i;
  }
  if (col.subject === undefined || col.correct === undefined) {
    return [{ row: 1, error: "Header must include at least: subject, correct, and question/option columns. Download the template to see the exact columns." }];
  }
  const out: ParsedRow[] = [];
  rows.slice(1).forEach((cells, idx) => {
    const row = idx + 2;
    const get = (k: string) => (col[k] === undefined ? "" : (cells[col[k]!] ?? "").trim());
    const subjText = norm(get("subject"));
    const code = Object.entries(SUBJECT_WORDS).find(([c, words]) => norm(c) === subjText || words.map(norm).includes(subjText))?.[0];
    const subjectId = code ? subjectIdByCode.get(code) : undefined;
    if (!subjectId) return out.push({ row, error: `Unknown subject "${get("subject")}". Use QUANT, REASONING, GA or ENGLISH.` });

    const corr = get("correct").toUpperCase().replace(/^OPTION\s*/, "");
    const correctOption = ({ A: "A", B: "B", C: "C", D: "D", "1": "A", "2": "B", "3": "C", "4": "D" } as const)[corr as "A"];
    if (!correctOption) return out.push({ row, error: `Correct answer must be A, B, C or D (found "${get("correct")}").` });

    const diffRaw = get("difficulty").toUpperCase();
    const difficulty = diffRaw === "" ? "MEDIUM" : (["EASY", "MEDIUM", "HARD"] as const).find((d) => d === diffRaw);
    if (!difficulty) return out.push({ row, error: `Difficulty must be EASY, MEDIUM or HARD (found "${get("difficulty")}").` });

    const translations: QuestionInput["translations"] = [];
    for (const lang of ["en", "hi"] as const) {
      const q = get(`question_${lang}`);
      const opts = (["a", "b", "c", "d"] as const).map((o) => get(`option_${o}_${lang}`));
      const any = q || opts.some(Boolean);
      if (!any) continue;
      if (!q || opts.some((o) => !o)) return out.push({ row, error: `The ${lang === "en" ? "English" : "Hindi"} question needs the question and all four options.` }), undefined;
      if (q.length < 3 || q.length > 5000 || opts.some((o) => o.length > 1000)) return out.push({ row, error: "Question or option text is too short or too long." }), undefined;
      if (new Set(opts.map(norm)).size !== 4) return out.push({ row, error: `The ${lang === "en" ? "English" : "Hindi"} options must all be different.` }), undefined;
      translations.push({
        languageCode: lang, questionText: q, optionA: opts[0]!, optionB: opts[1]!, optionC: opts[2]!, optionD: opts[3]!,
        explanation: get(`explanation_${lang}`) || undefined,
      });
    }
    if (out.at(-1)?.row === row) return;
    if (!translations.length) return out.push({ row, error: "Add the question in English, Hindi, or both." });
    out.push({ row, input: { subjectId, difficulty, correctOption, translations } });
  });
  return out;
}
