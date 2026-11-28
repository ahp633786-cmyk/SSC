/**
 * Pure scoring for SSC MCQ tests. No I/O, so it is trivially testable and can be
 * re-run for audits. All arithmetic is done in hundredths (integer) to avoid
 * floating point drift with marks like 0.25, 0.33 or 0.50.
 */
export type OptionKey = "A" | "B" | "C" | "D";

export interface ScoringQuestion {
  questionId: string;
  sectionId: string;
  correctOption: OptionKey;
}

export interface ScoringSection {
  sectionId: string;
  /** marks for a correct answer, e.g. 2 */
  marksCorrect: number;
  /** marks deducted for a wrong answer, as a positive number, e.g. 0.5 */
  marksNegative: number;
}

export interface ScoringResponse {
  questionId: string;
  selectedOption: OptionKey | null;
  timeSpentMs: number;
}

export interface SectionResult {
  sectionId: string;
  score: number;
  maxScore: number;
  correct: number;
  wrong: number;
  unattempted: number;
  timeSpentSeconds: number;
}

export interface AttemptResult {
  score: number;
  totalMarks: number;
  percentage: number;
  correct: number;
  wrong: number;
  unattempted: number;
  /** correct / attempted × 100; 0 when nothing attempted */
  accuracy: number;
  timeSpentSeconds: number;
  sections: SectionResult[];
  perQuestion: Array<{ questionId: string; outcome: "correct" | "wrong" | "unattempted"; marks: number }>;
}

const toCents = (n: number): number => Math.round(n * 100);
const fromCents = (n: number): number => n / 100;
const round2 = (n: number): number => Math.round(n * 100) / 100;

export function scoreAttempt(
  questions: readonly ScoringQuestion[],
  sections: readonly ScoringSection[],
  responses: readonly ScoringResponse[],
): AttemptResult {
  const sectionById = new Map(sections.map((s) => [s.sectionId, s]));
  const responseById = new Map(responses.map((r) => [r.questionId, r]));
  const acc = new Map<string, { score: number; max: number; correct: number; wrong: number; unattempted: number; ms: number }>();
  for (const s of sections) acc.set(s.sectionId, { score: 0, max: 0, correct: 0, wrong: 0, unattempted: 0, ms: 0 });

  const perQuestion: AttemptResult["perQuestion"] = [];

  for (const q of questions) {
    const section = sectionById.get(q.sectionId);
    const bucket = acc.get(q.sectionId);
    if (!section || !bucket) throw new Error(`Question ${q.questionId} references unknown section ${q.sectionId}`);
    const plus = toCents(section.marksCorrect);
    const minus = toCents(Math.abs(section.marksNegative));
    bucket.max += plus;

    const r = responseById.get(q.questionId);
    bucket.ms += Math.max(0, r?.timeSpentMs ?? 0);
    if (!r || r.selectedOption === null) {
      bucket.unattempted += 1;
      perQuestion.push({ questionId: q.questionId, outcome: "unattempted", marks: 0 });
    } else if (r.selectedOption === q.correctOption) {
      bucket.correct += 1;
      bucket.score += plus;
      perQuestion.push({ questionId: q.questionId, outcome: "correct", marks: fromCents(plus) });
    } else {
      bucket.wrong += 1;
      bucket.score -= minus;
      perQuestion.push({ questionId: q.questionId, outcome: "wrong", marks: -fromCents(minus) });
    }
  }

  const sectionResults: SectionResult[] = sections.map((s) => {
    const b = acc.get(s.sectionId)!;
    return {
      sectionId: s.sectionId,
      score: fromCents(b.score),
      maxScore: fromCents(b.max),
      correct: b.correct,
      wrong: b.wrong,
      unattempted: b.unattempted,
      timeSpentSeconds: Math.round(b.ms / 1000),
    };
  });

  const totalCents = sectionResults.reduce((n, s) => n + toCents(s.score), 0);
  const maxCents = sectionResults.reduce((n, s) => n + toCents(s.maxScore), 0);
  const correct = sectionResults.reduce((n, s) => n + s.correct, 0);
  const wrong = sectionResults.reduce((n, s) => n + s.wrong, 0);
  const unattempted = sectionResults.reduce((n, s) => n + s.unattempted, 0);
  const attempted = correct + wrong;

  return {
    score: fromCents(totalCents),
    totalMarks: fromCents(maxCents),
    percentage: maxCents === 0 ? 0 : round2((totalCents / maxCents) * 100),
    correct,
    wrong,
    unattempted,
    accuracy: attempted === 0 ? 0 : round2((correct / attempted) * 100),
    timeSpentSeconds: sectionResults.reduce((n, s) => n + s.timeSpentSeconds, 0),
    sections: sectionResults,
    perQuestion,
  };
}

/**
 * Composite leaderboard value for a Redis sorted set: higher score first, then
 * lower time. Score is stored in hundredths, time capped at 10^6 seconds.
 */
export function leaderboardValue(score: number, timeSpentSeconds: number): number {
  const t = Math.min(Math.max(0, Math.round(timeSpentSeconds)), 999_999);
  return toCents(score) * 1_000_000 + (999_999 - t);
}

/** Percentile = share of other candidates scoring strictly below this rank. */
export function percentile(rank: number, totalCandidates: number): number {
  if (totalCandidates <= 1) return 100;
  return round2(((totalCandidates - rank) / (totalCandidates - 1)) * 100);
}
