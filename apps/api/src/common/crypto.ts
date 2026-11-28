import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";

const key = () => Buffer.from(env().FIELD_ENCRYPTION_KEY_B64, "base64");

/** AES-256-GCM for PII at rest (phone, PAN, bank account). Output: v1.<iv>.<tag>.<ciphertext> */
export function encryptField(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptField(token: string): string {
  const [v, iv, tag, ct] = token.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unsupported ciphertext");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

/** Deterministic keyed hash for lookups on encrypted fields (e.g. phone). */
export const lookupHash = (value: string) => createHmac("sha256", key()).update(value).digest("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** IPs are stored hashed with a daily-rotating salt-free HMAC so they are useful for abuse checks but not raw PII. */
export const hashIp = (ip: string | undefined) => (ip ? lookupHash(`ip:${ip}`).slice(0, 22) : undefined);
