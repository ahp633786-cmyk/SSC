import { Injectable } from "@nestjs/common";
import type { TestInput } from "@srp/contracts";
import { PrismaService } from "../../infra/prisma.service";
import { AuditService } from "../../common/audit.service";
import { AppError, Errors } from "../../common/errors";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60);

@Injectable()
export class TestsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async create(coachId: string, input: TestInput) {
    const allIds = input.sections.flatMap((s) => s.questionIds);
    if (new Set(allIds).size !== allIds.length) throw new AppError("DUPLICATE_QUESTION_IN_TEST");
    const owned = await this.prisma.question.findMany({ where: { id: { in: allIds }, coachId, status: "APPROVED" }, select: { id: true, currentVersion: true } });
    if (owned.length !== allIds.length) throw new AppError("QUESTION_NOT_AVAILABLE");
    const versionOf = new Map(owned.map((q) => [q.id, q.currentVersion]));

    const totalQuestions = allIds.length;
    const title = input.title.en ?? input.title.hi ?? "test";
    return this.prisma.$transaction(async (tx) => {
      const test = await tx.test.create({
        data: {
          coachId,
          examId: input.examId,
          categoryId: input.categoryId,
          slug: `${slugify(title) || "test"}-${Date.now().toString(36)}`,
          kind: input.kind,
          difficulty: input.difficulty,
          durationSeconds: input.durationMinutes * 60 + input.durationSeconds,
          marksCorrect: input.marksCorrect,
          marksNegative: input.marksNegative,
          passingMarks: input.passingMarks,
          totalQuestions,
          totalMarks: totalQuestions * input.marksCorrect,
          allowResume: input.allowResume,
          maxAttempts: input.maxAttempts,
          shuffleQuestions: input.shuffleQuestions,
          maxTabSwitches: input.maxTabSwitches,
          isFree: input.isFree,
          pricePaise: input.isFree ? 0 : input.pricePaise,
          translations: {
            create: (["en", "hi"] as const).filter((l) => input.title[l]).map((l) => ({ languageCode: l, title: input.title[l]!, description: input.description?.[l] })),
          },
        },
      });
      let order = 1;
      for (const [i, s] of input.sections.entries()) {
        const section = await tx.testSection.create({ data: { testId: test.id, subjectId: s.subjectId, order: i + 1 } });
        await tx.testQuestion.createMany({
          data: s.questionIds.map((questionId) => ({ testId: test.id, questionId, sectionId: section.id, order: order++, questionVersion: versionOf.get(questionId)! })),
        });
      }
      return test;
    });
  }

  /**
   * Publish rules: coach approved (guard), at least one question, and every question
   * has a reviewed translation for each advertised language. Languages offered are
   * derived from the data, never trusted from the client.
   */
  async publish(coachId: string, testId: string) {
    const test = await this.prisma.test.findUnique({
      where: { id: testId },
      include: { questions: { include: { question: { include: { translations: { select: { languageCode: true, translatedBy: true, reviewedAt: true } } } } } } },
    });
    if (!test || test.coachId !== coachId) throw Errors.notFound("TEST");
    if (!test.questions.length) throw new AppError("TEST_HAS_NO_QUESTIONS");
    const ready = (lang: string) =>
      test.questions.every((tq) => tq.question.translations.some((t) => t.languageCode === lang && (t.translatedBy === "HUMAN" || t.reviewedAt)));
    const languages = ["en", "hi"].filter(ready);
    if (!languages.length) throw new AppError("TRANSLATIONS_INCOMPLETE");

    const updated = await this.prisma.$transaction(async (tx) => {
      const t = await tx.test.update({ where: { id: testId }, data: { status: "PUBLISHED", publishedAt: new Date(), languagesAvailable: languages } });
      if (!t.isFree) {
        await tx.product.upsert({
          where: { type_refId: { type: "TEST", refId: t.id } },
          create: { type: "TEST", refId: t.id, coachId, pricePaise: t.pricePaise },
          update: { pricePaise: t.pricePaise, isActive: true },
        });
      }
      return t;
    });
    await this.audit.record({ actorId: coachId, actorRole: "COACH", action: "TEST_PUBLISHED", entityType: "test", entityId: testId, after: { languages, pricePaise: updated.pricePaise } });
    return updated;
  }

  async unpublish(coachId: string, testId: string) {
    const test = await this.prisma.test.findUnique({ where: { id: testId } });
    if (!test || test.coachId !== coachId) throw Errors.notFound("TEST");
    await this.prisma.test.update({ where: { id: testId }, data: { status: "UNLISTED" } });
    await this.audit.record({ actorId: coachId, actorRole: "COACH", action: "TEST_UNPUBLISHED", entityType: "test", entityId: testId });
  }

  listMine(coachId: string) {
    return this.prisma.test.findMany({ where: { coachId }, orderBy: { updatedAt: "desc" }, include: { translations: true, _count: { select: { attempts: true } } } });
  }

  /** Public catalogue: published tests for an exam, localized. */
  async catalogue(examSlug: string, lang: "en" | "hi") {
    const tests = await this.prisma.test.findMany({
      where: { status: "PUBLISHED", exam: { slug: examSlug } },
      orderBy: { publishedAt: "desc" },
      take: 100,
      include: { translations: true, coach: { select: { displayName: true, slug: true } } },
    });
    return tests.map((t) => {
      const tr = t.translations.find((x) => x.languageCode === lang) ?? t.translations[0];
      return {
        id: t.id, slug: t.slug, title: tr?.title ?? "", description: tr?.description ?? null, kind: t.kind, difficulty: t.difficulty,
        totalQuestions: t.totalQuestions, durationSeconds: t.durationSeconds, isFree: t.isFree, pricePaise: t.pricePaise,
        languages: t.languagesAvailable, coach: t.coach,
      };
    });
  }
}
