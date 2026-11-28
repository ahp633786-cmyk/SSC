import { Injectable, Logger } from "@nestjs/common";
import type { AttemptStateDto, LanguageMode, SaveAckDto, SaveResponsesInput, Locale, OptionKey } from "@srp/contracts";
import { Prisma } from "@srp/db";
import { scoreAttempt } from "@srp/scoring";
import { PrismaService } from "../../infra/prisma.service";
import { RedisService } from "../../infra/redis.service";
import { AppError, Errors } from "../../common/errors";
import { LeaderboardsService } from "../leaderboards/leaderboards.service";

/** Writes arriving up to this long after the deadline are accepted (network latency), never later. */
export const GRACE_MS = 5_000;
const LOCALES: Locale[] = ["en", "hi"];

/**
 * The test engine. The server owns time and truth:
 *  - deadline is fixed at start and never extended by the client
 *  - correct answers never leave the server before submission
 *  - every save is idempotent and ordered by a client sequence number
 */
@Injectable()
export class AttemptsService {
  private readonly logger = new Logger(AttemptsService.name);
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService, private readonly lb: LeaderboardsService) {}

  private sessionKey = (attemptId: string) => `att:${attemptId}:sid`;

  async start(userId: string, sessionId: string, testId: string, languageMode: LanguageMode): Promise<AttemptStateDto> {
    const test = await this.prisma.test.findUnique({ where: { id: testId } });
    if (!test || test.status !== "PUBLISHED") throw Errors.notFound("TEST");
    if (languageMode !== "BILINGUAL" && !test.languagesAvailable.includes(languageMode.toLowerCase())) {
      throw new AppError("LANGUAGE_NOT_AVAILABLE");
    }
    if (languageMode === "BILINGUAL" && !(test.languagesAvailable.includes("en") && test.languagesAvailable.includes("hi"))) {
      throw new AppError("LANGUAGE_NOT_AVAILABLE");
    }
    await this.assertEntitled(userId, test.id, test.isFree);

    const existing = await this.prisma.attempt.findFirst({ where: { userId, testId, status: "IN_PROGRESS" } });
    if (existing) {
      if (existing.deadlineAt.getTime() + GRACE_MS < Date.now()) {
        await this.submit(existing.id, { auto: true });
      } else {
        const owner = await this.redis.get(this.sessionKey(existing.id));
        // Refresh on the same login is always fine; a different login needs the test to allow resume.
        if (owner && owner !== sessionId && !test.allowResume) throw new AppError("RESUME_NOT_ALLOWED", 409);
        await this.claimSession(existing.id, sessionId, existing.deadlineAt, owner);
        return this.state(userId, existing.id);
      }
    }

    const used = await this.prisma.attempt.count({ where: { userId, testId, status: { not: "IN_PROGRESS" } } });
    if (used >= test.maxAttempts) throw Errors.maxAttempts();

    const now = Date.now();
    const attempt = await this.prisma.attempt.create({
      data: {
        userId,
        testId,
        testVersion: test.version,
        languageMode,
        shuffleSeed: test.shuffleQuestions ? Math.floor(Math.random() * 2 ** 31) : null,
        startedAt: new Date(now),
        deadlineAt: new Date(now + test.durationSeconds * 1000),
      },
    });
    await this.claimSession(attempt.id, sessionId, attempt.deadlineAt, null);
    return this.state(userId, attempt.id);
  }

  /** One live device per attempt. A second device takes over and the first gets ATTEMPT_OPEN_ON_OTHER_DEVICE. */
  private async claimSession(attemptId: string, sessionId: string, deadlineAt: Date, previous: string | null) {
    const ttl = Math.max(60, Math.ceil((deadlineAt.getTime() - Date.now()) / 1000) + 600);
    await this.redis.set(this.sessionKey(attemptId), sessionId, "EX", ttl);
    if (previous && previous !== sessionId) {
      await this.prisma.proctorEvent.create({ data: { attemptId, type: "MULTI_SESSION", occurredAt: new Date(), meta: { previous: previous.slice(0, 8) } } });
      await this.prisma.attempt.update({ where: { id: attemptId }, data: { riskScore: { increment: 20 } } });
    }
  }

  private async assertEntitled(userId: string, testId: string, isFree: boolean) {
    if (isFree) return;
    const now = new Date();
    const direct = await this.prisma.entitlement.findFirst({
      where: { userId, refId: testId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: { id: true },
    });
    if (direct) return;
    const bundles = await this.prisma.bundleItem.findMany({ where: { testId }, select: { bundleId: true } });
    if (bundles.length) {
      const viaBundle = await this.prisma.entitlement.findFirst({
        where: { userId, refId: { in: bundles.map((b) => b.bundleId) }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        select: { id: true },
      });
      if (viaBundle) return;
    }
    throw Errors.notEntitled();
  }

  async state(userId: string, attemptId: string): Promise<AttemptStateDto> {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        responses: true,
        test: {
          include: {
            translations: true,
            sections: { orderBy: { order: "asc" }, include: { subject: { include: { translations: true } } } },
            questions: {
              orderBy: { order: "asc" },
              // NOTE: correctOption and explanation are deliberately NOT selected.
              include: { question: { select: { id: true, translations: { select: { languageCode: true, questionText: true, optionA: true, optionB: true, optionC: true, optionD: true, reviewedAt: true, translatedBy: true } } } } },
            },
          },
        },
      },
    });
    if (!attempt || attempt.userId !== userId) throw Errors.notFound("ATTEMPT");

    const wanted: Locale[] = attempt.languageMode === "BILINGUAL" ? ["en", "hi"] : [attempt.languageMode.toLowerCase() as Locale];
    let questions = attempt.test.questions.map((tq) => ({
      id: tq.questionId,
      order: tq.order,
      sectionId: tq.sectionId,
      text: Object.fromEntries(
        tq.question.translations
          // AI translations are invisible to students until a coach reviews them.
          .filter((t) => wanted.includes(t.languageCode as Locale) && (t.translatedBy === "HUMAN" || t.reviewedAt))
          .map((t) => [t.languageCode, { question: t.questionText, options: { A: t.optionA, B: t.optionB, C: t.optionC, D: t.optionD } }]),
      ),
    }));
    if (attempt.shuffleSeed !== null) questions = seededShuffle(questions, attempt.shuffleSeed);

    const title = pick(attempt.test.translations.map((t) => [t.languageCode, t.title] as const), wanted);
    const now = Date.now();
    return {
      attemptId: attempt.id,
      testTitle: title,
      status: attempt.status,
      languageMode: attempt.languageMode,
      serverTime: new Date(now).toISOString(),
      deadlineAt: attempt.deadlineAt.toISOString(),
      remainingSeconds: Math.max(0, Math.floor((attempt.deadlineAt.getTime() - now) / 1000)),
      lastSeq: attempt.lastSeq,
      sections: attempt.test.sections.map((s) => ({
        id: s.id,
        name: Object.fromEntries(s.subject.translations.filter((t) => LOCALES.includes(t.languageCode as Locale)).map((t) => [t.languageCode, t.name])),
      })),
      questions,
      responses: attempt.responses.map((r) => ({ questionId: r.questionId, selected: r.selectedOption, markedForReview: r.isMarkedReview, timeSpentMs: r.timeSpentMs })),
    };
  }

  async save(userId: string, sessionId: string, attemptId: string, input: SaveResponsesInput): Promise<SaveAckDto> {
    if (!(await this.redis.allow(`save:${attemptId}`, 120, 60))) throw Errors.rateLimited();
    const owner = await this.redis.get(this.sessionKey(attemptId));
    if (owner && owner !== sessionId) throw Errors.otherDevice();

    return this.prisma.asUser(userId, async (tx) => {
      // Row lock serialises concurrent saves and submit for the same attempt.
      const rows = await tx.$queryRaw<Array<{ id: string; userId: string; status: string; deadlineAt: Date; lastSeq: number; testId: string }>>`
        SELECT id, "userId", status, "deadlineAt", "lastSeq", "testId" FROM attempts WHERE id = ${attemptId}::uuid FOR UPDATE`;
      const a = rows[0];
      if (!a || a.userId !== userId) throw Errors.notFound("ATTEMPT");
      if (a.status !== "IN_PROGRESS" || a.deadlineAt.getTime() + GRACE_MS < Date.now()) throw Errors.deadlinePassed();

      if (input.seq > a.lastSeq) {
        const allowed = new Set(
          (await tx.testQuestion.findMany({ where: { testId: a.testId, questionId: { in: input.responses.map((r) => r.questionId) } }, select: { questionId: true } }))
            .map((q) => q.questionId),
        );
        for (const r of input.responses) {
          if (!allowed.has(r.questionId)) continue; // ignore ids that are not part of this test
          await tx.response.upsert({
            where: { attemptId_questionId: { attemptId, questionId: r.questionId } },
            create: { attemptId, questionId: r.questionId, selectedOption: r.selected, isMarkedReview: r.markedForReview, timeSpentMs: r.timeSpentMs, seq: input.seq },
            update: { selectedOption: r.selected, isMarkedReview: r.markedForReview, timeSpentMs: r.timeSpentMs, seq: input.seq, answeredAt: new Date() },
          });
        }
        await tx.attempt.update({ where: { id: attemptId }, data: { lastSeq: input.seq } });
      }
      // seq <= lastSeq: an out-of-order retry of something already stored. Acknowledge without writing.
      const now = Date.now();
      return {
        ackSeq: Math.max(input.seq, a.lastSeq),
        serverTime: new Date(now).toISOString(),
        deadlineAt: a.deadlineAt.toISOString(),
        remainingSeconds: Math.max(0, Math.floor((a.deadlineAt.getTime() - now) / 1000)),
      };
    });
  }

  async recordProctorEvents(userId: string, attemptId: string, events: Array<{ type: string; occurredAt: string; meta?: Record<string, string | number | boolean> }>) {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId }, include: { test: { select: { maxTabSwitches: true } } } });
    if (!attempt || attempt.userId !== userId) throw Errors.notFound("ATTEMPT");
    if (attempt.status !== "IN_PROGRESS") return { submitted: true };
    await this.prisma.proctorEvent.createMany({
      data: events.map((e) => ({ attemptId, type: e.type as Prisma.ProctorEventCreateManyInput["type"], occurredAt: new Date(e.occurredAt), meta: e.meta })),
    });
    const tabSwitches = await this.prisma.proctorEvent.count({ where: { attemptId, type: { in: ["TAB_HIDDEN", "WINDOW_BLUR"] } } });
    await this.prisma.attempt.update({ where: { id: attemptId }, data: { riskScore: Math.min(100, tabSwitches * 5) } });
    const limit = attempt.test.maxTabSwitches;
    if (limit !== null && tabSwitches > limit) {
      await this.submit(attemptId, { auto: true });
      return { submitted: true, reason: "TAB_SWITCH_LIMIT" };
    }
    return { submitted: false, tabSwitches, limit };
  }

  /** Idempotent: a second submit (user + timer racing) returns the stored result. */
  async submit(attemptId: string, opts: { auto: boolean; userId?: string }) {
    const result = await this.prisma.asSystem(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; userId: string; status: string; startedAt: Date; deadlineAt: Date; testId: string }>>`
        SELECT id, "userId", status, "startedAt", "deadlineAt", "testId" FROM attempts WHERE id = ${attemptId}::uuid FOR UPDATE`;
      const a = rows[0];
      if (!a || (opts.userId && a.userId !== opts.userId)) throw Errors.notFound("ATTEMPT");
      if (a.status !== "IN_PROGRESS") return null;

      const test = await tx.test.findUniqueOrThrow({
        where: { id: a.testId },
        include: { sections: true, questions: { include: { question: { select: { correctOption: true } } } } },
      });
      const responses = await tx.response.findMany({ where: { attemptId } });
      const scored = scoreAttempt(
        test.questions.map((q) => ({ questionId: q.questionId, sectionId: q.sectionId, correctOption: q.question.correctOption as OptionKey })),
        test.sections.map((s) => ({
          sectionId: s.id,
          marksCorrect: Number(s.marksCorrect ?? test.marksCorrect),
          marksNegative: Number(s.marksNegative ?? test.marksNegative),
        })),
        responses.map((r) => ({ questionId: r.questionId, selectedOption: (r.selectedOption ?? null) as OptionKey | null, timeSpentMs: r.timeSpentMs })),
      );
      const end = Math.min(Date.now(), a.deadlineAt.getTime());
      const timeSpentSeconds = Math.max(0, Math.round((end - a.startedAt.getTime()) / 1000));

      await tx.attempt.update({
        where: { id: attemptId },
        data: {
          status: opts.auto ? "AUTO_SUBMITTED" : "SUBMITTED",
          submittedAt: new Date(),
          timeSpentSeconds,
          score: scored.score,
          correct: scored.correct,
          wrong: scored.wrong,
          unattempted: scored.unattempted,
          accuracy: scored.accuracy,
        },
      });
      await tx.attemptSectionResult.createMany({
        data: scored.sections.map((s) => ({ attemptId, sectionId: s.sectionId, score: s.score, correct: s.correct, wrong: s.wrong, unattempted: s.unattempted, timeSpentSeconds: s.timeSpentSeconds })),
      });
      return { userId: a.userId, testId: a.testId, score: scored.score, timeSpentSeconds };
    });

    if (result) {
      const attempt = await this.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId }, select: { excludedFromRank: true, riskScore: true } });
      // High-risk attempts are held out of ranking until an admin reviews them.
      if (!attempt.excludedFromRank && attempt.riskScore < 60) {
        const profile = await this.prisma.studentProfile.findUnique({ where: { userId: result.userId }, select: { stateCode: true, category: true } });
        const rank = await this.lb.record({ ...result, attemptId, stateCode: profile?.stateCode, category: profile?.category });
        await this.prisma.attempt.update({
          where: { id: attemptId },
          data: { air: rank.air, stateRank: rank.stateRank, categoryRank: rank.categoryRank, percentile: rank.percentile },
        });
      }
      await this.redis.del(this.sessionKey(attemptId));
      this.logger.log(`Attempt ${attemptId} ${opts.auto ? "auto-" : ""}submitted`);
    }
    return this.result(attemptId);
  }

  async result(attemptId: string, userId?: string) {
    const a = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: { sectionResults: { include: { section: { include: { subject: true } } } }, test: { select: { totalMarks: true, passingMarks: true } } },
    });
    if (!a || (userId && a.userId !== userId)) throw Errors.notFound("ATTEMPT");
    if (a.status === "IN_PROGRESS") throw new AppError("ATTEMPT_NOT_SUBMITTED", 409);
    const total = Number(a.test.totalMarks);
    const score = Number(a.score ?? 0);
    return {
      attemptId: a.id,
      status: a.status,
      score,
      totalMarks: total,
      percentage: total ? Math.round((score / total) * 10_000) / 100 : 0,
      passed: a.test.passingMarks === null ? null : score >= Number(a.test.passingMarks),
      air: a.air,
      stateRank: a.stateRank,
      categoryRank: a.categoryRank,
      percentile: a.percentile === null ? null : Number(a.percentile),
      accuracy: Number(a.accuracy ?? 0),
      timeSpentSeconds: a.timeSpentSeconds,
      correct: a.correct,
      incorrect: a.wrong,
      unattempted: a.unattempted,
      subjects: a.sectionResults.map((s) => ({ subject: s.section.subject.code, score: Number(s.score), correct: s.correct, wrong: s.wrong, unattempted: s.unattempted, timeSpentSeconds: s.timeSpentSeconds })),
    };
  }

  /** Solutions (answers + explanations) are only ever served after submission. */
  async solutions(userId: string, attemptId: string) {
    const a = await this.prisma.attempt.findUnique({ where: { id: attemptId }, select: { userId: true, status: true, testId: true } });
    if (!a || a.userId !== userId) throw Errors.notFound("ATTEMPT");
    if (a.status === "IN_PROGRESS") throw new AppError("ATTEMPT_NOT_SUBMITTED", 409);
    const [qs, responses] = await Promise.all([
      this.prisma.testQuestion.findMany({ where: { testId: a.testId }, orderBy: { order: "asc" }, include: { question: { include: { translations: true } } } }),
      this.prisma.response.findMany({ where: { attemptId } }),
    ]);
    const byQ = new Map(responses.map((r) => [r.questionId, r]));
    return qs.map((tq) => ({
      questionId: tq.questionId,
      order: tq.order,
      correctOption: tq.question.correctOption,
      selectedOption: byQ.get(tq.questionId)?.selectedOption ?? null,
      translations: tq.question.translations.map((t) => ({ languageCode: t.languageCode, question: t.questionText, options: { A: t.optionA, B: t.optionB, C: t.optionC, D: t.optionD }, explanation: t.explanation })),
    }));
  }

  /** Called by the sweeper: auto-submit every attempt past its deadline. */
  async sweepExpired(limit = 200): Promise<number> {
    const expired = await this.prisma.attempt.findMany({
      where: { status: "IN_PROGRESS", deadlineAt: { lt: new Date(Date.now() - GRACE_MS) } },
      select: { id: true },
      take: limit,
    });
    for (const { id } of expired) {
      try { await this.submit(id, { auto: true }); } catch (e) { this.logger.error(`Auto-submit failed for ${id}: ${String(e)}`); }
    }
    return expired.length;
  }
}

function pick(entries: ReadonlyArray<readonly [string, string]>, prefer: Locale[]): string {
  for (const l of [...prefer, "en"]) { const hit = entries.find(([k]) => k === l); if (hit) return hit[1]; }
  return entries[0]?.[1] ?? "";
}

/** Deterministic Fisher-Yates (mulberry32) so a resumed attempt sees the same order. */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed >>> 0;
  const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}
