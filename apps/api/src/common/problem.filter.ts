import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "./errors";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MESSAGES_DIR = process.env.I18N_MESSAGES_DIR ?? join(__dirname, "../../../../packages/i18n/messages");
const loadErrors = (lang: string): Record<string, string> =>
  (JSON.parse(readFileSync(join(MESSAGES_DIR, `${lang}.json`), "utf8")) as { errors: Record<string, string> }).errors;
const catalogue: Record<string, Record<string, string>> = { en: loadErrors("en"), hi: loadErrors("hi") };

/** Renders every error as RFC 9457 problem+json with a localized `detail`. Never leaks stack traces. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger("Problem");

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const lang = (req.headers["accept-language"] ?? "en").toString().toLowerCase().startsWith("hi") ? "hi" : "en";

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = "INTERNAL";
    let errors: unknown;

    if (exception instanceof AppError) {
      status = exception.status;
      code = exception.code;
    } else if (exception instanceof ZodError) {
      status = HttpStatus.UNPROCESSABLE_ENTITY;
      code = "VALIDATION_FAILED";
      errors = exception.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = status === 429 ? "RATE_LIMITED" : HttpStatus[status] ?? "HTTP_ERROR";
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    const detail = catalogue[lang]?.[code] ?? catalogue[lang]?.generic;
    res.status(status).type("application/problem+json").json({
      type: `https://docs.sscrankerpro.in/errors/${code.toLowerCase()}`,
      title: code,
      status,
      code,
      detail,
      ...(errors ? { errors } : {}),
    });
  }
}
