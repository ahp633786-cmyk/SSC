import { describe, expect, it } from "vitest";
import { leaderboardValue, percentile, scoreAttempt, type ScoringQuestion } from "./index";

const sections = [
  { sectionId: "quant", marksCorrect: 2, marksNegative: 0.5 },
  { sectionId: "ga", marksCorrect: 2, marksNegative: 0.5 },
];

describe("scoreAttempt", () => {
  it("applies +2 / -0.50 marking across sections", () => {
    const questions: ScoringQuestion[] = [
      { questionId: "q1", sectionId: "quant", correctOption: "A" },
      { questionId: "q2", sectionId: "quant", correctOption: "B" },
      { questionId: "q3", sectionId: "ga", correctOption: "C" },
      { questionId: "q4", sectionId: "ga", correctOption: "D" },
    ];
    const r = scoreAttempt(questions, sections, [
      { questionId: "q1", selectedOption: "A", timeSpentMs: 30_000 },
      { questionId: "q2", selectedOption: "C", timeSpentMs: 20_000 },
      { questionId: "q3", selectedOption: null, timeSpentMs: 5_000 },
    ]);
    expect(r.score).toBe(1.5);
    expect(r.totalMarks).toBe(8);
    expect(r.correct).toBe(1);
    expect(r.wrong).toBe(1);
    expect(r.unattempted).toBe(2);
    expect(r.accuracy).toBe(50);
    expect(r.percentage).toBe(18.75);
    expect(r.sections.find((s) => s.sectionId === "quant")?.score).toBe(1.5);
    expect(r.timeSpentSeconds).toBe(55);
  });

  it("matches the 120 correct / 20 wrong example from the spec", () => {
    const qs: ScoringQuestion[] = Array.from({ length: 200 }, (_, i) => ({ questionId: `q${i}`, sectionId: "quant", correctOption: "A" }));
    const res = qs.slice(0, 140).map((q, i) => ({ questionId: q.questionId, selectedOption: (i < 120 ? "A" : "B") as "A" | "B", timeSpentMs: 0 }));
    expect(scoreAttempt(qs, [sections[0]!], res).score).toBe(230);
  });

  it("has no float drift with 1/3 style negatives", () => {
    const s = [{ sectionId: "x", marksCorrect: 1, marksNegative: 0.25 }];
    const qs: ScoringQuestion[] = Array.from({ length: 7 }, (_, i) => ({ questionId: `q${i}`, sectionId: "x", correctOption: "A" }));
    const r = scoreAttempt(qs, s, qs.map((q) => ({ questionId: q.questionId, selectedOption: "B", timeSpentMs: 0 })));
    expect(r.score).toBe(-1.75);
  });

  it("rejects questions in unknown sections", () => {
    expect(() => scoreAttempt([{ questionId: "q", sectionId: "nope", correctOption: "A" }], sections, [])).toThrow();
  });
});

describe("leaderboardValue", () => {
  it("ranks higher score first, then faster time", () => {
    expect(leaderboardValue(150, 3000)).toBeGreaterThan(leaderboardValue(149.5, 100));
    expect(leaderboardValue(150, 2000)).toBeGreaterThan(leaderboardValue(150, 3000));
  });
});

describe("percentile", () => {
  it("is 100 for the topper and 0 for the last", () => {
    expect(percentile(1, 101)).toBe(100);
    expect(percentile(101, 101)).toBe(0);
    expect(percentile(51, 101)).toBe(50);
  });
});
