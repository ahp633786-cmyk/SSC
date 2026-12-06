import "reflect-metadata";
import { VersioningType } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module";
import { env } from "./config/env";

async function bootstrap() {
  const config = env(); // fail fast on bad configuration
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, bufferLogs: true });
  app.useLogger(app.get(Logger));
  // Small default body limit; CSV bulk upload is the only large request (4 MB cap).
  app.useBodyParser("json", { limit: "4mb" });
  // Behind Cloudflare + Caddy: trust exactly those two proxy hops for req.ip.
  app.getHttpAdapter().getInstance().set("trust proxy", 2);
  app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  }));
  app.use(cookieParser());
  app.enableCors({ origin: config.CORS_ORIGINS, credentials: true, allowedHeaders: ["Authorization", "Content-Type", "Accept-Language", "Idempotency-Key", "X-CSRF-Token"] });
  app.setGlobalPrefix("api");
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  app.enableShutdownHooks();
  await app.listen(config.PORT, "0.0.0.0");
}
void bootstrap();
