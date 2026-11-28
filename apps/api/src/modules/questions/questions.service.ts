import { Injectable } from "@nestjs/common";
import type { QuestionInput } from "@srp/contracts";
import { Prisma } from "@srp/db";
import { PrismaService } from "../../infra/prisma.service";
import { sha256 } from "../../common/crypto";
import { AppError, Errors } from "../../common/errors";

/** Normalised fingerprint used for exact-duplicate detection within a coach's bank. */
export function contentHash(text: string, options: string[]): string {
  const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  return sha256([norm(text), ...options.map(norm).sort()].join("|"));
}

@Injectable()
export class QuestionsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(coachId: string, input: QuestionInput, source: "MANUAL" | "EXCEL" | "AI" = "MANUAL") {
    const primary = input.translations.find((t) => t.languageCode === "en") ?? input.translations[0]!;
    const hash = contentHash(primary.questionText, [primary.optionA, primary.optionB, primary.optionC, primary.optionD]);
    try {
      return await this.prisma.question.create({
        data: {
          coachId,
          subjectId: input.subjectId,
          topicId: input.topicId,
          difficulty: input.difficulty,
          correctOption: input.correctOption,
          source,
          status: "APPROVED",
          contentHash: hash,
          translations: { create: input.translations.map((t) => ({ ...t, translatedBy: "HUMAN" as const, reviewedAt: new Date() })) },
          tags: input.tagIds ? { create: input.tagIds.map((tagId) => ({ tagId })) } : undefined,
          versions: { create: { version: 1, snapshot: input as unknown as Prisma.InputJsonValue, changedBy: coachId } },
        },
        include: { translations: true },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("DUPLICATE_QUESTION", 409);
      throw e;
    }
  }

  async update(coachId: string, id: string, input: QuestionInput) {
    const q = await this.prisma.question.findUnique({ where: { id } });
    if (!q || q.coachId !== coachId) throw Errors.notFound("QUESTION");
    const version = q.currentVersion + 1;
    return this.prisma.$transaction(async (tx) => {
      for (const t of input.translations) {
        await tx.questionTranslation.upsert({
          where: { questionId_languageCode: { questionId: id, languageCode: t.languageCode } },
          create: { questionId: id, ...t, translatedBy: "HUMAN", reviewedAt: new Date() },
          update: { ...t, translatedBy: "HUMAN", reviewedAt: new Date() },
        });
      }
      await tx.questionVersion.create({ data: { questionId: id, version, snapshot: input as unknown as Prisma.InputJsonValue, changedBy: coachId } });
      // Published tests pin `questionVersion`, so live tests keep the version students were promised.
      return tx.question.update({
        where: { id },
        data: { difficulty: input.difficulty, correctOption: input.correctOption, subjectId: input.subjectId, topicId: input.topicId, currentVersion: version },
        include: { translations: true },
      });
    });
  }

  async archive(coachId: string, id: string) {
    const q = await this.prisma.question.findUnique({ where: { id } });
    if (!q || q.coachId !== coachId) throw Errors.notFound("QUESTION");
    await this.prisma.question.update({ where: { id }, data: { status: "ARCHIVED" } });
  }

  /** Marks an AI-produced translation as reviewed so students can see it. */
  async approveTranslation(coachId: string, id: string, languageCode: string) {
    const q = await this.prisma.question.findUnique({ where: { id } });
    if (!q || q.coachId !== coachId) throw Errors.notFound("QUESTION");
    await this.prisma.questionTranslation.update({ where: { questionId_languageCode: { questionId: id, languageCode } }, data: { reviewedAt: new Date() } });
  }

  /**
   * Bilingual search: Latin tokens hit the English tsvector, Devanagari tokens hit
   * the Hindi ('simple') tsvector, plus trigram similarity for partial words.
   */
  async search(coachId: string, q: string, limit = 30) {
    const latin = q.match(/[A-Za-z0-9]+/g)?.join(" ") ?? "";
    const deva = q.match(/[ऀ-ॿ]+/g)?.join(" ") ?? "";
    return this.prisma.$queryRaw<Array<{ questionId: string; languageCode: string; questionText: string; rank: number }>>`
      SELECT qt."questionId", qt."languageCode", qt."questionText",
             GREATEST(
               CASE WHEN ${latin} <> '' AND qt."languageCode" = 'en' THEN ts_rank(qt.search_vector, plainto_tsquery('english', ${latin})) ELSE 0 END,
               CASE WHEN ${deva} <> '' AND qt."languageCode" <> 'en' THEN ts_rank(qt.search_vector, plainto_tsquery('simple', ${deva})) ELSE 0 END,
               similarity(qt."questionText", ${q})
             ) AS rank
      FROM question_translations qt
      JOIN questions qn ON qn.id = qt."questionId"
      WHERE qn."coachId" = ${coachId}::uuid AND qn.status <> 'ARCHIVED'
        AND (
          (${latin} <> '' AND qt."languageCode" = 'en' AND qt.search_vector @@ plainto_tsquery('english', ${latin}))
          OR (${deva} <> '' AND qt."languageCode" <> 'en' AND qt.search_vector @@ plainto_tsquery('simple', ${deva}))
          OR qt."questionText" % ${q}
        )
      ORDER BY rank DESC
      LIMIT ${limit}`;
  }
}
