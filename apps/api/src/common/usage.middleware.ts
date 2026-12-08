import { Injectable, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { RedisService } from "../infra/redis.service";

const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString(); // IST wall-clock, ISO shape
/** Area of the API a request belongs to, e.g. "attempts", "coach", "admin". IDs never stored. */
const area = (url: string) => (url.split("?")[0]!.split("/")[3] ?? "other").replace(/[^a-z-]/g, "").slice(0, 20) || "other";

/**
 * Counts API traffic in Redis for the admin System page: per-minute (kept 2 days) and
 * per-day (kept 120 days) totals, 4xx/5xx errors, total latency and requests by area.
 * Counts only - no user, IP or URL ids.
 */
@Injectable()
export class UsageMiddleware implements NestMiddleware {
  constructor(private readonly redis: RedisService) {}
  use(req: Request, res: Response, next: NextFunction) {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      try { this.count(req, res, start); } catch { /* metrics must never break a request */ }
    });
    next();
  }

  private count(req: Request, res: Response, start: bigint) {
    {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const now = ist(new Date());
      const minuteKey = `usage:min:${now.slice(0, 16)}`;
      const dayKey = `usage:day:${now.slice(0, 10)}`;
      const status = res.statusCode >= 500 ? "s5xx" : res.statusCode >= 400 ? "s4xx" : "ok";
      const a = area(req.originalUrl);
      const p = this.redis.multi();
      for (const k of [minuteKey, dayKey]) {
        p.hincrby(k, "total", 1).hincrby(k, status, 1).hincrbyfloat(k, "ms", ms).hincrby(k, `area:${a}`, 1);
      }
      p.expire(minuteKey, 2 * 86_400).expire(dayKey, 120 * 86_400);
      void p.exec().catch(() => undefined);
    }
  }
}
