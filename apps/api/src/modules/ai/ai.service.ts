import { Injectable, Logger } from "@nestjs/common";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import * as z4 from "zod/v4";
import { AiGenerateInput, AiQuestionDraft, type QuestionInput } from "@srp/contracts";
import { Prisma } from "@srp/db";
import { env } from "../../config/env";
import { PrismaService } from "../../infra/prisma.service";
import { RedisService } from "../../infra/redis.service";
import { AppError, Errors } from "../../common/errors";
import { QuestionsService, contentHash } from "../questions/questions.service";
import { GENERATION_SYSTEM, SOLVE_SYSTEM, TRANSLATE_SYSTEM } from "./prompts";

const BATCH_SIZE = 10;
// Output schemas for structured outputs (the SDK helper takes zod/v4 schemas).
const Bi = z4.object({ en: z4.string().optional(), hi: z4.string().optional() });
const DraftBatch = z4.object({
  questions: z4.array(z4.object({
    question: Bi,
    options: z4.object({ A: Bi, B: Bi, C: Bi, D: Bi }),
    correct: z4.enum(["A", "B", "C", "D"]),
    explanation: Bi,
    difficulty: z4.enum(["EASY", "MEDIUM", "HARD"]),
    subtopic: z4.string().optional(),
  })),
});
const HindiTranslation = z4.object({
  question: z4.string(),
  options: z4.object({ A: z4.string(), B: z4.string(), C: z4.string(), D: z4.string() }),
  explanation: z4.string(),
});
const SolveAnswer = z4.object({ answer: z4.enum(["A", "B", "C", "D", "NONE"]) });

// USD per million tokens (input, output). Keep in sync with current pricing.
const PRICES: Record<string, [number, number]> = { "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5] };
const USD_TO_PAISE = Number(process.env.USD_INR_RATE ?? 85) * 100;
const DEVANAGARI = /[\u0900-\u097F]/;
/** If the main model declines a request, the API re-runs it on a fallback model chosen by refusal category. */
const REFUSAL_FALLBACK: { betas: Anthropic.Beta.AnthropicBeta[]; fallbacks: "default" } = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

type Usage = { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null };
const costPaise = (model: string, u: Usage) => {
  const [inP, outP] = PRICES[model] ?? [2, 10];
  return Math.round(((u.input_tokens * inP + u.output_tokens * outP) / 1_000_000) * USD_TO_PAISE);
};

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private client?: Anthropic;
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService, private readonly questions: QuestionsService) {}

  private anthropic(): Anthropic {
    if (!env().ANTHROPIC_API_KEY) throw new AppError("AI_NOT_CONFIGURED", 503);
    return (this.client ??= new Anthropic({ apiKey: env().ANTHROPIC_API_KEY, maxRetries: 3 }));
  }

  /** Creates a job and runs it in the background. Results land in the review queue, never in the bank. */
  async createJob(coachId: string, input: z.infer<typeof AiGenerateInput>) {
    if (!env().ANTHROPIC_API_KEY) throw new AppError("AI_NOT_CONFIGURED", 503);
    if (!(await this.redis.allow(`ai:jobs:${coachId}`, 30, 86_400))) throw Errors.rateLimited();
    const coach = await this.prisma.coachProfile.findUniqueOrThrow({ where: { userId: coachId } });
    const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
    const used = await this.prisma.aiGenerationJob.aggregate({ where: { coachId, createdAt: { gte: monthStart } }, _sum: { count: true } });
    if ((used._sum.count ?? 0) + input.count > coach.aiMonthlyQuota) throw new AppError("AI_QUOTA_EXCEEDED", 429);

    const job = await this.prisma.aiGenerationJob.create({
      data: {
        coachId, examCode: input.examCode, subjectId: input.subjectId, topicId: input.topicId, topicLabel: input.topic,
        difficulty: input.difficulty, languageMode: input.language, count: input.count, model: env().AI_GENERATION_MODEL,
      },
    });
    // In production this is enqueued to the BullMQ "ai" queue and run by apps/worker.
    setImmediate(() => void this.runJob(job.id, input).catch((e) => this.logger.error(`AI job ${job.id} crashed: ${String(e)}`)));
    return job;
  }

  async runJob(jobId: string, input: z.infer<typeof AiGenerateInput>) {
    await this.prisma.aiGenerationJob.update({ where: { id: jobId }, data: { status: "RUNNING" } });
    const subject = await this.prisma.subject.findUniqueOrThrow({ where: { id: input.subjectId } });
    let remaining = input.count;
    let tokensIn = 0, tokensOut = 0, cost = 0;
    try {
      while (remaining > 0) {
        const n = Math.min(BATCH_SIZE, remaining);
        const { drafts, usage } = await this.generateBatch({ ...input, count: n, subjectCode: subject.code });
        tokensIn += usage.input_tokens; tokensOut += usage.output_tokens; cost += costPaise(env().AI_GENERATION_MODEL, usage);
        for (const d of drafts) {
          const v = await this.validate(input, subject.code, d);
          await this.prisma.aiGeneratedQuestion.create({
            data: { jobId, payload: d as unknown as Prisma.InputJsonValue, flags: v.flags, qualityScore: v.score, duplicateOfId: v.duplicateOf },
          });
          cost += v.costPaise;
        }
        remaining -= n;
        await this.prisma.aiGenerationJob.update({ where: { id: jobId }, data: { inputTokens: tokensIn, outputTokens: tokensOut, costPaise: cost } });
      }
      await this.prisma.aiGenerationJob.update({ where: { id: jobId }, data: { status: "COMPLETED", completedAt: new Date() } });
    } catch (e) {
      const message = e instanceof Anthropic.APIError ? `${e.status ?? ""} ${e.name}` : e instanceof Error ? e.message : "unknown";
      await this.prisma.aiGenerationJob.update({ where: { id: jobId }, data: { status: "FAILED", error: message.slice(0, 500) } });
    }
  }

  private async generateBatch(p: z.infer<typeof AiGenerateInput> & { subjectCode: string }) {
    const request = JSON.stringify({ exam: p.examCode, subject: p.subjectCode, topic: p.topic, difficulty: p.difficulty, count: p.count, language: p.language, notes: p.extraInstructions ?? "" });
    const response = await this.anthropic().beta.messages.parse({
      model: env().AI_GENERATION_MODEL,
      ...REFUSAL_FALLBACK,
      max_tokens: 16_000,
      cache_control: { type: "ephemeral" },
      system: GENERATION_SYSTEM,
      messages: [{ role: "user", content: `Generate exactly ${p.count} questions.\n<request>${request}</request>` }],
      output_config: { format: betaZodOutputFormat(DraftBatch) },
    });
    if (response.stop_reason === "refusal") throw new AppError("AI_REFUSED", 422);
    if (response.stop_reason === "max_tokens" || !response.parsed_output) throw new AppError("AI_OUTPUT_INCOMPLETE", 502);
    return { drafts: response.parsed_output.questions.slice(0, p.count), usage: response.usage };
  }

  /** Automatic checks before a coach ever sees a draft. Flags are shown in the review queue. */
  private async validate(input: z.infer<typeof AiGenerateInput>, subjectCode: string, d: AiQuestionDraft) {
    const flags: string[] = [];
    let extraCost = 0;
    const needEn = input.language !== "HI", needHi = input.language !== "EN";
    const opts = (["A", "B", "C", "D"] as const).map((k) => d.options[k]);
    if (needEn && (!d.question.en || opts.some((o) => !o.en))) flags.push("MISSING_ENGLISH");
    if (needHi && (!d.question.hi || opts.some((o) => !o.hi) || !DEVANAGARI.test(d.question.hi ?? ""))) flags.push("MISSING_OR_INVALID_HINDI");
    const primary = (o: { en?: string; hi?: string }) => (o.en ?? o.hi ?? "").trim().toLowerCase();
    if (new Set(opts.map(primary)).size !== 4) flags.push("DUPLICATE_OPTIONS");
    if (!(d.explanation.en || d.explanation.hi)) flags.push("MISSING_EXPLANATION");
    if (d.difficulty !== input.difficulty) flags.push("DIFFICULTY_MISMATCH");

    const text = d.question.en ?? d.question.hi ?? "";
    const hash = contentHash(text, opts.map((o) => o.en ?? o.hi ?? ""));
    const dup = await this.prisma.question.findFirst({ where: { contentHash: hash }, select: { id: true } });
    if (dup) flags.push("DUPLICATE_OF_EXISTING");

    // Independent re-solve for calculation subjects catches wrong answer keys.
    if (subjectCode === "QUANT" || subjectCode === "REASONING") {
      try {
        const body = `${text}\nA) ${opts[0]!.en ?? opts[0]!.hi}\nB) ${opts[1]!.en ?? opts[1]!.hi}\nC) ${opts[2]!.en ?? opts[2]!.hi}\nD) ${opts[3]!.en ?? opts[3]!.hi}`;
        const r = await this.anthropic().beta.messages.parse({
          model: env().AI_FAST_MODEL,
          max_tokens: 4_000,
          system: SOLVE_SYSTEM,
          messages: [{ role: "user", content: body }],
          output_config: { format: betaZodOutputFormat(SolveAnswer) },
        });
        extraCost += costPaise(env().AI_FAST_MODEL, r.usage);
        if (r.parsed_output && r.parsed_output.answer !== d.correct) flags.push("ANSWER_KEY_DISAGREES");
      } catch {
        flags.push("SOLVE_CHECK_FAILED");
      }
    }
    const score = Math.max(0, 100 - flags.length * 20);
    return { flags, score, duplicateOf: dup?.id ?? null, costPaise: extraCost };
  }

  listJobs(coachId: string) {
    return this.prisma.aiGenerationJob.findMany({
      where: { coachId }, orderBy: { createdAt: "desc" }, take: 20,
      select: { id: true, topicLabel: true, difficulty: true, languageMode: true, count: true, status: true, error: true, createdAt: true, costPaise: true, subjectId: true, _count: { select: { drafts: true } } },
    });
  }

  reviewQueue(coachId: string) {
    return this.prisma.aiGeneratedQuestion.findMany({
      where: { reviewStatus: "PENDING", job: { coachId } },
      orderBy: { createdAt: "asc" },
      take: 100,
      include: { job: { select: { subjectId: true, topicId: true, languageMode: true } } },
    });
  }

  /** The only path from AI draft to the question bank: an explicit coach action. */
  async accept(coachId: string, draftId: string, edited?: AiQuestionDraft) {
    const draft = await this.prisma.aiGeneratedQuestion.findUnique({ where: { id: draftId }, include: { job: true } });
    if (!draft || draft.job.coachId !== coachId) throw Errors.notFound("DRAFT");
    if (draft.reviewStatus !== "PENDING") throw new AppError("DRAFT_ALREADY_REVIEWED", 409);
    const d = edited ?? AiQuestionDraft.parse(draft.payload);
    const translations: QuestionInput["translations"] = (["en", "hi"] as const)
      .filter((l) => d.question[l] && d.options.A[l] && d.options.B[l] && d.options.C[l] && d.options.D[l])
      .map((l) => ({
        languageCode: l, questionText: d.question[l]!, optionA: d.options.A[l]!, optionB: d.options.B[l]!,
        optionC: d.options.C[l]!, optionD: d.options.D[l]!, explanation: d.explanation[l],
      }));
    if (!translations.length) throw new AppError("DRAFT_INCOMPLETE");
    const q = await this.questions.create(coachId, {
      subjectId: draft.job.subjectId, topicId: draft.job.topicId ?? undefined, difficulty: d.difficulty, correctOption: d.correct, translations,
    }, "AI");
    await this.prisma.aiGeneratedQuestion.update({ where: { id: draftId }, data: { reviewStatus: edited ? "EDITED" : "ACCEPTED", acceptedQuestionId: q.id } });
    return q;
  }

  async reject(coachId: string, draftId: string) {
    const draft = await this.prisma.aiGeneratedQuestion.findUnique({ where: { id: draftId }, include: { job: true } });
    if (!draft || draft.job.coachId !== coachId) throw Errors.notFound("DRAFT");
    await this.prisma.aiGeneratedQuestion.update({ where: { id: draftId }, data: { reviewStatus: "REJECTED" } });
  }

  /** "Translate to Hindi": stored as an AI translation, hidden from students until the coach approves it. */
  async translateToHindi(coachId: string, questionId: string) {
    const q = await this.prisma.question.findUnique({ where: { id: questionId }, include: { translations: true } });
    if (!q || q.coachId !== coachId) throw Errors.notFound("QUESTION");
    const en = q.translations.find((t) => t.languageCode === "en");
    if (!en) throw new AppError("ENGLISH_SOURCE_MISSING");
    const src = JSON.stringify({ question: en.questionText, options: { A: en.optionA, B: en.optionB, C: en.optionC, D: en.optionD }, explanation: en.explanation ?? "" });
    const r = await this.anthropic().beta.messages.parse({
      model: env().AI_GENERATION_MODEL,
      ...REFUSAL_FALLBACK,
      max_tokens: 8_000,
      cache_control: { type: "ephemeral" },
      system: TRANSLATE_SYSTEM,
      messages: [{ role: "user", content: `<question>${src}</question>` }],
      output_config: { format: betaZodOutputFormat(HindiTranslation) },
    });
    if (r.stop_reason === "refusal") throw new AppError("AI_REFUSED", 422);
    const t = r.parsed_output;
    if (!t || !DEVANAGARI.test(t.question)) throw new AppError("AI_OUTPUT_INCOMPLETE", 502);
    const data = { questionText: t.question, optionA: t.options.A, optionB: t.options.B, optionC: t.options.C, optionD: t.options.D, explanation: t.explanation, translatedBy: "AI" as const, reviewedAt: null };
    return this.prisma.questionTranslation.upsert({
      where: { questionId_languageCode: { questionId, languageCode: "hi" } },
      create: { questionId, languageCode: "hi", ...data },
      update: data,
    });
  }
}
