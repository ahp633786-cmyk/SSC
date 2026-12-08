import { Injectable } from "@nestjs/common";
import type { BulkUploadReport, QuestionInput } from "@srp/contracts";
import { Prisma } from "@srp/db";
import { PrismaService } from "../../infra/prisma.service";
import { sha256 } from "../../common/crypto";
import { AppError, Errors } from "../../common/errors";
import { parseQuestionCsv } from "./bulk-import";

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

  /** Exams and subjects with English and Hindi names, for the coach screens. */
  async meta() {
    const [exams, subjects, categories] = await Promise.all([
      this.prisma.exam.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, include: { translations: true } }),
      this.prisma.subject.findMany({ include: { translations: true }, orderBy: { code: "asc" } }),
      this.prisma.category.findMany({ orderBy: { slug: "asc" } }),
    ]);
    const names = (ts: Array<{ languageCode: string; name: string }>) => Object.fromEntries(ts.map((t) => [t.languageCode, t.name]));
    return {
      exams: exams.map((e) => ({ id: e.id, code: e.code, slug: e.slug, name: names(e.translations) })),
      subjects: subjects.map((x) => ({ id: x.id, code: x.code, name: names(x.translations) })),
      categories: categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name as Record<string, string> })),
    };
  }

  /** The coach's own question bank, newest first. */
  async list(coachId: string, subjectId?: string) {
    const rows = await this.prisma.question.findMany({
      where: { coachId, status: "APPROVED", ...(subjectId ? { subjectId } : {}) },
      orderBy: { createdAt: "desc" },
      take: 1000,
      select: {
        id: true, subjectId: true, difficulty: true, correctOption: true, source: true, createdAt: true,
        translations: { select: { languageCode: true, questionText: true, translatedBy: true, reviewedAt: true } },
      },
    });
    return rows.map((q) => ({
      id: q.id, subjectId: q.subjectId, difficulty: q.difficulty, correctOption: q.correctOption, source: q.source, createdAt: q.createdAt,
      text: Object.fromEntries(q.translations.map((t) => [t.languageCode, t.questionText])),
      languages: q.translations.filter((t) => t.translatedBy === "HUMAN" || t.reviewedAt).map((t) => t.languageCode),
    }));
  }

  /** CSV bulk upload. Bad rows are reported and skipped; good rows are saved. dryRun saves nothing. */
  async bulkImport(coachId: string, csv: string, dryRun: boolean): Promise<BulkUploadReport> {
    const subjects = await this.prisma.subject.findMany({ select: { id: true, code: true } });
    const parsed = parseQuestionCsv(csv, new Map(subjects.map((x) => [x.code, x.id])));
    if (parsed.length > 1000) throw new AppError("BULK_TOO_MANY_ROWS", 413);
    const report: BulkUploadReport = { total: parsed.length, valid: 0, created: [], duplicates: [], errors: [] };
    const seen = new Set<string>();
    for (const r of parsed) {
      if ("error" in r) { report.errors.push({ row: r.row, message: r.error }); continue; }
      report.valid++;
      const primary = r.input.translations.find((t) => t.languageCode === "en") ?? r.input.translations[0]!;
      const hash = contentHash(primary.questionText, [primary.optionA, primary.optionB, primary.optionC, primary.optionD]);
      if (seen.has(hash) || (await this.prisma.question.findFirst({ where: { coachId, contentHash: hash }, select: { id: true } }))) {
        report.duplicates.push(r.row); continue;
      }
      seen.add(hash);
      if (dryRun) continue;
      try {
        const q = await this.create(coachId, r.input, "EXCEL");
        report.created.push({ row: r.row, id: q.id });
      } catch (e) {
        if (e instanceof AppError && e.code === "DUPLICATE_QUESTION") report.duplicates.push(r.row);
        else throw e;
      }
    }
    return report;
  }
}
