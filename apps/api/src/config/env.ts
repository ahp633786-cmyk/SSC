import { z } from "zod";

/** Validated once at boot. The process refuses to start with a missing or malformed secret. */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  APP_URL: z.string().url(),
  CORS_ORIGINS: z.string().transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
  DATABASE_URL: z.string().startsWith("postgresql://"),
  REDIS_URL: z.string().startsWith("redis"),
  JWT_PRIVATE_KEY_PEM_B64: z.string().min(40),
  JWT_PUBLIC_KEY_PEM_B64: z.string().min(40),
  JWT_ISSUER: z.string().default("ssc-ranker-pro"),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  FIELD_ENCRYPTION_KEY_B64: z.string().refine((s) => Buffer.from(s, "base64").length === 32, "must be 32 bytes base64"),
  // Trim stray spaces/quotes people often paste into .env.
  RAZORPAY_KEY_ID: z.string().default("").transform((s) => s.trim().replace(/^["']|["']$/g, "")),
  RAZORPAY_KEY_SECRET: z.string().default("").transform((s) => s.trim().replace(/^["']|["']$/g, "")),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(""),
  /** Only changed for automated tests against a local stand-in. */
  RAZORPAY_API_BASE: z.string().url().default("https://api.razorpay.com/v1"),
  PLATFORM_STATE_CODE: z.string().length(2).default("DL"),
  ANTHROPIC_API_KEY: z.string().default(""),
  AI_GENERATION_MODEL: z.string().default("claude-sonnet-5-5"),
  AI_FAST_MODEL: z.string().default("claude-haiku-5-5"),
  TURNSTILE_SECRET_KEY: z.string().default(""),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;
export function env(): Env {
  if (!cached) {
    const parsed = EnvSchema.safeParse(process.env);
    if (!parsed.success) {
      // Print only key names, never values.
      const keys = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
      throw new Error(`Invalid environment configuration: ${keys}`);
    }
    if (parsed.data.NODE_ENV === "production" && !parsed.data.RAZORPAY_WEBHOOK_SECRET) {
      throw new Error("RAZORPAY_WEBHOOK_SECRET is required in production");
    }
    cached = parsed.data;
  }
  return cached;
}
