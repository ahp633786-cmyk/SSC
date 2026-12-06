// One-time setup: creates .env from .env.example and fills in freshly generated secrets.
// Usage: node scripts/setup-env.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { generateKeyPairSync, randomBytes } from "node:crypto";

if (existsSync(".env")) { console.log(".env already exists, leaving it unchanged."); process.exit(0); }
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const b64 = (s) => Buffer.from(s).toString("base64");
const values = {
  JWT_PRIVATE_KEY_PEM_B64: b64(privateKey.export({ type: "pkcs8", format: "pem" })),
  JWT_PUBLIC_KEY_PEM_B64: b64(publicKey.export({ type: "spki", format: "pem" })),
  FIELD_ENCRYPTION_KEY_B64: randomBytes(32).toString("base64"),
  AUTH_SECRET: randomBytes(32).toString("base64url"),
  RAZORPAY_WEBHOOK_SECRET: randomBytes(24).toString("hex"),
  POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
  REDIS_PASSWORD: randomBytes(24).toString("hex"),
};
let env = readFileSync(".env.example", "utf8").replace(/\r\n/g, "\n");
for (const [k, v] of Object.entries(values)) env = env.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`);
writeFileSync(".env", env, { mode: 0o600 });
console.log("Created .env with new secrets. Add your Razorpay and Anthropic keys there when you have them.");
