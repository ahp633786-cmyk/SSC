/**
 * Shared request/response contracts. Both the NestJS API (validation) and the
 * Next.js web app (forms + typed fetch) import from here, so the wire format has
 * one definition.
 */
import { z } from "zod";

export const LOCALES = ["en", "hi"] as const;
export const FUTURE_LOCALES = ["mr", "bn", "ta", "te", "gu", "pa"] as const;
export const Locale = z.enum(LOCALES);
export type Locale = z.infer<typeof Locale>;

export const LanguageMode = z.enum(["EN", "HI", "BILINGUAL"]);
export type LanguageMode = z.infer<typeof LanguageMode>;
export const OptionKey = z.enum(["A", "B", "C", "D"]);
export type OptionKey = z.infer<typeof OptionKey>;
export const Difficulty = z.enum(["EASY", "MEDIUM", "HARD"]);
export const SocialCategory = z.enum(["GEN", "OBC", "SC", "ST", "EWS"]);

const email = z.string().trim().toLowerCase().email().max(254);
// 10+ chars, at least one letter and one digit. Breached-password check runs server-side.
const password = z.string().min(10).max(128).regex(/[A-Za-z]/).regex(/\d/);

// ── Auth ──
export const RegisterStudentInput = z.object({
  email,
  password,
  fullName: z.string().trim().min(2).max(100),
  preferredLanguage: Locale.default("en"),
  stateCode: z.string().length(2).optional(),
  category: SocialCategory.optional(),
  dateOfBirth: z.string().date().optional(),
  acceptTerms: z.literal(true),
  turnstileToken: z.string().optional(),
}).strict();
export type RegisterStudentInput = z.infer<typeof RegisterStudentInput>;

export const RegisterCoachInput = z.object({
  email,
  password,
  displayName: z.string().trim().min(2).max(100),
  bio: z.string().max(2000).optional(),
  preferredLanguage: Locale.default("en"),
  acceptTerms: z.literal(true),
  turnstileToken: z.string().optional(),
}).strict();
export type RegisterCoachInput = z.infer<typeof RegisterCoachInput>;

export const LoginInput = z.object({
  email,
  password: z.string().min(1).max(128),
  preferredLanguage: Locale.optional(),
  deviceFingerprint: z.string().max(128).optional(),
  turnstileToken: z.string().optional(),
}).strict();
export type LoginInput = z.infer<typeof LoginInput>;

export const ForgotPasswordInput = z.object({ email }).strict();
export const ResetPasswordInput = z.object({ token: z.string().min(32).max(128), password }).strict();
export const OtpRequestInput = z.object({ email }).strict();
export const OtpVerifyInput = z.object({ email, code: z.string().regex(/^\d{6}$/) }).strict();
export const UpdateLanguageInput = z.object({ preferredLanguage: Locale }).strict();

export const AuthTokens = z.object({
  accessToken: z.string(),
  accessTokenExpiresIn: z.number(),
  user: z.object({
    id: z.string().uuid(),
    email: z.string(),
    roles: z.array(z.enum(["STUDENT", "COACH", "ADMIN"])),
    preferredLanguage: Locale,
    emailVerified: z.boolean(),
  }),
});
export type AuthTokens = z.infer<typeof AuthTokens>;

// ── Bilingual content ──
export const LocalizedText = z.object({ en: z.string().min(1).max(5000).optional(), hi: z.string().min(1).max(5000).optional() })
  .refine((v) => v.en || v.hi, "At least one language is required");

export const QuestionInput = z.object({
  subjectId: z.string().uuid(),
  topicId: z.string().uuid().optional(),
  difficulty: Difficulty,
  correctOption: OptionKey,
  translations: z.array(z.object({
    languageCode: Locale,
    questionText: z.string().trim().min(3).max(5000),
    optionA: z.string().trim().min(1).max(1000),
    optionB: z.string().trim().min(1).max(1000),
    optionC: z.string().trim().min(1).max(1000),
    optionD: z.string().trim().min(1).max(1000),
    explanation: z.string().trim().max(5000).optional(),
  }).strict()).min(1).max(8),
  tagIds: z.array(z.string().uuid()).max(20).optional(),
}).strict();
export type QuestionInput = z.infer<typeof QuestionInput>;

/** Bulk upload: the raw CSV text (UTF-8). dryRun only checks it and creates nothing. */
export const BulkUploadInput = z.object({
  csv: z.string().min(10).max(3_000_000),
  dryRun: z.boolean().default(false),
}).strict();
export type BulkUploadInput = z.infer<typeof BulkUploadInput>;

export interface BulkUploadReport {
  total: number;
  valid: number;
  created: Array<{ row: number; id: string }>;
  duplicates: number[];
  errors: Array<{ row: number; message: string }>;
}

// ── Test builder ──
export const TestInput = z.object({
  examId: z.string().uuid(),
  categoryId: z.string().uuid().optional(),
  kind: z.enum(["FULL", "SECTIONAL", "CHAPTER", "PYQ", "DAILY"]),
  difficulty: Difficulty,
  title: LocalizedText,
  description: LocalizedText.optional(),
  durationMinutes: z.number().int().min(0).max(600),
  durationSeconds: z.number().int().min(0).max(59),
  marksCorrect: z.number().positive().max(10),
  marksNegative: z.number().min(0).max(10),
  passingMarks: z.number().min(0).optional(),
  allowResume: z.boolean().default(true),
  maxAttempts: z.number().int().min(1).max(50).default(1),
  shuffleQuestions: z.boolean().default(false),
  maxTabSwitches: z.number().int().min(1).max(50).optional(),
  isFree: z.boolean(),
  pricePaise: z.number().int().min(0).max(10_000_00),
  sections: z.array(z.object({
    subjectId: z.string().uuid(),
    questionIds: z.array(z.string().uuid()).min(1).max(300),
  })).min(1).max(8),
}).strict().refine((t) => t.durationMinutes * 60 + t.durationSeconds >= 60, "Duration must be at least 1 minute")
  .refine((t) => t.isFree ? t.pricePaise === 0 : t.pricePaise >= 100, "Paid tests must cost at least ₹1");
export type TestInput = z.infer<typeof TestInput>;

// ── Attempts ──
export const StartAttemptInput = z.object({ languageMode: LanguageMode }).strict();

export const SaveResponsesInput = z.object({
  seq: z.number().int().nonnegative(),
  responses: z.array(z.object({
    questionId: z.string().uuid(),
    selected: OptionKey.nullable(),
    markedForReview: z.boolean().default(false),
    timeSpentMs: z.number().int().min(0).max(6 * 60 * 60 * 1000),
  }).strict()).min(1).max(300),
}).strict();
export type SaveResponsesInput = z.infer<typeof SaveResponsesInput>;

export const ProctorEventInput = z.object({
  events: z.array(z.object({
    type: z.enum(["TAB_HIDDEN", "WINDOW_BLUR", "FULLSCREEN_EXIT", "COPY", "PASTE", "CONTEXT_MENU", "DEVTOOLS", "NETWORK_OFFLINE"]),
    occurredAt: z.string().datetime(),
    meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  }).strict()).min(1).max(50),
}).strict();

export interface AttemptQuestionDto {
  id: string;
  order: number;
  sectionId: string;
  text: Partial<Record<Locale, { question: string; options: Record<OptionKey, string> }>>;
}

export interface AttemptStateDto {
  attemptId: string;
  testTitle: string;
  status: "IN_PROGRESS" | "SUBMITTED" | "AUTO_SUBMITTED" | "ABANDONED";
  languageMode: LanguageMode;
  serverTime: string;
  deadlineAt: string;
  remainingSeconds: number;
  lastSeq: number;
  sections: Array<{ id: string; name: Partial<Record<Locale, string>> }>;
  questions: AttemptQuestionDto[];
  responses: Array<{ questionId: string; selected: OptionKey | null; markedForReview: boolean; timeSpentMs: number }>;
}

export interface SaveAckDto { ackSeq: number; serverTime: string; deadlineAt: string; remainingSeconds: number }

// ── Commerce ──
export const CheckoutQuoteInput = z.object({
  productId: z.string().uuid(),
  couponCode: z.string().trim().toUpperCase().max(32).optional(),
}).strict();
export const CreateOrderInput = z.object({ quoteId: z.string().uuid() }).strict();

// ── AI ──
export const AiGenerateInput = z.object({
  examCode: z.string().min(3).max(32),
  subjectId: z.string().uuid(),
  topicId: z.string().uuid().optional(),
  topic: z.string().trim().min(2).max(120),
  difficulty: Difficulty,
  count: z.number().int().min(1).max(100),
  language: LanguageMode,
  extraInstructions: z.string().max(500).optional(),
}).strict();
export type AiGenerateInput = z.infer<typeof AiGenerateInput>;

export const AiQuestionDraft = z.object({
  question: z.object({ en: z.string().optional(), hi: z.string().optional() }),
  options: z.object({
    A: z.object({ en: z.string().optional(), hi: z.string().optional() }),
    B: z.object({ en: z.string().optional(), hi: z.string().optional() }),
    C: z.object({ en: z.string().optional(), hi: z.string().optional() }),
    D: z.object({ en: z.string().optional(), hi: z.string().optional() }),
  }),
  correct: OptionKey,
  explanation: z.object({ en: z.string().optional(), hi: z.string().optional() }),
  difficulty: Difficulty,
  subtopic: z.string().optional(),
});
export type AiQuestionDraft = z.infer<typeof AiQuestionDraft>;

// ── Errors (RFC 9457) ──
export interface ProblemDetails { type: string; title: string; status: number; code: string; detail?: string; errors?: unknown }
