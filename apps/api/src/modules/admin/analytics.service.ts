import { Injectable } from "@nestjs/common";
import { Prisma } from "@srp/db";
import * as os from "node:os";
import { PrismaService } from "../../infra/prisma.service";
import { RedisService } from "../../infra/redis.service";

const TZ = "Asia/Kolkata";
const n = (v: unknown) => Number(v ?? 0);
const DAY = 86_400_000;

export type Period = "day" | "week" | "month" | "year";
const WINDOW: Record<Period, string> = { day: "30 days", week: "26 weeks", month: "24 months", year: "10 years" };

/** Read-only numbers for the admin dashboard. All money in paise, all buckets in Indian time. */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}

  async users() {
    const since = (days: number) => new Date(Date.now() - days * DAY);
    const isStudent = { roles: { some: { role: { name: "STUDENT" as const } } }, deletedAt: null };
    const activeSince = async (days: number) =>
      n((await this.prisma.$queryRaw<Array<{ c: bigint }>>`
        SELECT count(DISTINCT s."userId") AS c FROM sessions s
        JOIN user_roles ur ON ur."userId" = s."userId" JOIN roles r ON r.id = ur."roleId" AND r.name = 'STUDENT'
        WHERE s."createdAt" >= ${since(days)}`)[0]?.c);
    const [total, newToday, new7, new30, active1, active7, active30, cohort] = await Promise.all([
      this.prisma.user.count({ where: isStudent }),
      this.prisma.user.count({ where: { ...isStudent, createdAt: { gte: startOfIstDay() } } }),
      this.prisma.user.count({ where: { ...isStudent, createdAt: { gte: since(7) } } }),
      this.prisma.user.count({ where: { ...isStudent, createdAt: { gte: since(30) } } }),
      activeSince(1), activeSince(7), activeSince(30),
      this.prisma.$queryRaw<Array<{ joined: bigint; retained: bigint }>>`
        SELECT count(*) AS joined,
               count(*) FILTER (WHERE EXISTS (SELECT 1 FROM sessions s WHERE s."userId" = u.id AND s."createdAt" >= now() - interval '30 days')) AS retained
        FROM users u JOIN user_roles ur ON ur."userId" = u.id JOIN roles r ON r.id = ur."roleId" AND r.name = 'STUDENT'
        WHERE u."deletedAt" IS NULL AND u."createdAt" < now() - interval '30 days'`,
    ]);
    const growth = await this.prisma.$queryRaw<Array<{ day: Date; signups: bigint }>>`
      SELECT d::date AS day, count(u.id) AS signups
      FROM generate_series((now() AT TIME ZONE ${TZ})::date - 89, (now() AT TIME ZONE ${TZ})::date, interval '1 day') d
      LEFT JOIN (users u JOIN user_roles ur ON ur."userId" = u.id JOIN roles r ON r.id = ur."roleId" AND r.name = 'STUDENT')
        ON (u."createdAt" AT TIME ZONE ${TZ})::date = d::date AND u."deletedAt" IS NULL
      GROUP BY d ORDER BY d`;
    const before = total - growth.reduce((a, g) => a + n(g.signups), 0);
    let running = before;
    const joined = n(cohort[0]?.joined);
    return {
      totalStudents: total, newToday, new7, new30, activeToday: active1, active7, active30,
      retention30: { joined, retained: n(cohort[0]?.retained), percent: joined ? Math.round((n(cohort[0]?.retained) / joined) * 1000) / 10 : null },
      growth: growth.map((g) => ({ day: isoDay(g.day), signups: n(g.signups), total: (running += n(g.signups)) })),
    };
  }

  async coaches() {
    const rows = await this.prisma.$queryRaw<Array<{ coachId: string; name: string; status: string; tests: bigint; published: bigint; attempts30: bigint; sales: bigint; taxable: bigint; coachShare: bigint; platformShare: bigint; paidOut: bigint }>>`
      SELECT c."userId" AS "coachId", c."displayName" AS name, c."approvalStatus"::text AS status,
        (SELECT count(*) FROM tests t WHERE t."coachId" = c."userId") AS tests,
        (SELECT count(*) FROM tests t WHERE t."coachId" = c."userId" AND t.status = 'PUBLISHED') AS published,
        (SELECT count(*) FROM attempts a JOIN tests t ON t.id = a."testId" WHERE t."coachId" = c."userId" AND a."startedAt" >= now() - interval '30 days') AS "attempts30",
        (SELECT count(*) FROM order_items oi JOIN orders o ON o.id = oi."orderId" WHERE oi."coachId" = c."userId" AND o.status = 'PAID') AS sales,
        (SELECT coalesce(sum(amount), 0) FROM (SELECT tx."amountPaise" AS amount FROM transactions tx WHERE tx."coachId" = c."userId" AND tx."ledgerAccount" IN ('coach_payable', 'platform_revenue')) z) AS taxable,
        (SELECT coalesce(sum(tx."amountPaise"), 0) FROM transactions tx WHERE tx."coachId" = c."userId" AND tx."ledgerAccount" = 'coach_payable') AS "coachShare",
        (SELECT coalesce(sum(tx."amountPaise"), 0) FROM transactions tx WHERE tx."coachId" = c."userId" AND tx."ledgerAccount" = 'platform_revenue') AS "platformShare",
        (SELECT coalesce(sum(p."grossPaise"), 0) FROM coach_payouts p WHERE p."coachId" = c."userId" AND p.status <> 'FAILED') AS "paidOut"
      FROM coach_profiles c ORDER BY "coachShare" DESC, c."displayName"`;
    const list = rows.map((r) => ({
      coachId: r.coachId, name: r.name, status: r.status, tests: n(r.tests), published: n(r.published), attempts30: n(r.attempts30), sales: n(r.sales),
      taxablePaise: n(r.taxable), coachPaise: n(r.coachShare), platformPaise: n(r.platformShare), paidOutPaise: n(r.paidOut), balancePaise: n(r.coachShare) - n(r.paidOut),
    }));
    return {
      total: list.filter((c) => c.status === "APPROVED").length,
      active: list.filter((c) => c.status === "APPROVED" && (c.attempts30 > 0 || c.published > 0)).length,
      pending: list.filter((c) => c.status === "PENDING").length,
      coaches: list,
    };
  }

  async revenue(period: Period) {
    const unit = Prisma.raw(`'${period}'`);
    const series = await this.prisma.$queryRaw<Array<{ bucket: Date; orders: bigint; gross: bigint; taxable: bigint; gst: bigint }>>`
      SELECT b AS bucket, count(o.id) AS orders, coalesce(sum(o."totalPaise"), 0) AS gross,
             coalesce(sum(o."subtotalPaise" - o."discountPaise"), 0) AS taxable, coalesce(sum(o."gstPaise"), 0) AS gst
      FROM generate_series(date_trunc(${unit}, now() AT TIME ZONE ${TZ}) - ${Prisma.raw(`interval '${WINDOW[period]}'`)} + ${Prisma.raw(`interval '1 ${period}'`)},
                           date_trunc(${unit}, now() AT TIME ZONE ${TZ}), ${Prisma.raw(`interval '1 ${period}'`)}) b
      LEFT JOIN orders o ON o.status IN ('PAID', 'PARTIALLY_REFUNDED') AND date_trunc(${unit}, o."paidAt" AT TIME ZONE ${TZ}) = b
      GROUP BY b ORDER BY b`;
    const totals = await this.prisma.$queryRaw<Array<{ today: bigint; week: bigint; month: bigint; year: bigint; all: bigint }>>`
      SELECT
        coalesce(sum(t) FILTER (WHERE p >= date_trunc('day', now() AT TIME ZONE ${TZ})), 0) AS today,
        coalesce(sum(t) FILTER (WHERE p >= date_trunc('week', now() AT TIME ZONE ${TZ})), 0) AS week,
        coalesce(sum(t) FILTER (WHERE p >= date_trunc('month', now() AT TIME ZONE ${TZ})), 0) AS month,
        coalesce(sum(t) FILTER (WHERE p >= date_trunc('year', now() AT TIME ZONE ${TZ})), 0) AS year,
        coalesce(sum(t), 0) AS "all"
      FROM (SELECT o."totalPaise" AS t, o."paidAt" AT TIME ZONE ${TZ} AS p FROM orders o WHERE o.status IN ('PAID', 'PARTIALLY_REFUNDED')) x`;
    const byDim = (dim: Prisma.Sql) => this.prisma.$queryRaw<Array<{ label: string | null; orders: bigint; taxable: bigint }>>`
      SELECT ${dim} AS label, count(DISTINCT o.id) AS orders, coalesce(sum(oi."pricePaise"), 0) AS taxable
      FROM order_items oi JOIN orders o ON o.id = oi."orderId" AND o.status IN ('PAID', 'PARTIALLY_REFUNDED')
      JOIN products p ON p.id = oi."productId"
      LEFT JOIN tests t ON p.type = 'TEST' AND t.id = p."refId"
      LEFT JOIN categories cat ON cat.id = t."categoryId"
      LEFT JOIN exam_translations et ON et."examId" = t."examId" AND et."languageCode" = 'en'
      LEFT JOIN coach_profiles cp ON cp."userId" = oi."coachId"
      GROUP BY 1 ORDER BY taxable DESC LIMIT 20`;
    const [byCoach, byCategory, byExam] = await Promise.all([
      byDim(Prisma.sql`coalesce(cp."displayName", 'Platform')`),
      byDim(Prisma.sql`coalesce(cat.name->>'en', 'No category')`),
      byDim(Prisma.sql`coalesce(et.name, 'Other')`),
    ]);
    const t = totals[0];
    const dims = (rows: typeof byCoach) => rows.map((r) => ({ label: r.label ?? "—", orders: n(r.orders), pricePaise: n(r.taxable) }));
    return {
      period,
      totals: { todayPaise: n(t?.today), weekPaise: n(t?.week), monthPaise: n(t?.month), yearPaise: n(t?.year), allPaise: n(t?.all) },
      series: series.map((r) => ({ bucket: isoDay(r.bucket), orders: n(r.orders), grossPaise: n(r.gross), taxablePaise: n(r.taxable), gstPaise: n(r.gst) })),
      byCoach: dims(byCoach), byCategory: dims(byCategory), byExam: dims(byExam),
    };
  }

  async system() {
    const t0 = performance.now();
    let dbOk = true, redisOk = true, dbMs = 0, redisMs = 0;
    try { await this.prisma.$queryRaw`SELECT 1`; dbMs = performance.now() - t0; } catch { dbOk = false; }
    const t1 = performance.now();
    try { await this.redis.ping(); redisMs = performance.now() - t1; } catch { redisOk = false; }

    const [activeSessions, liveAttempts, ai] = await Promise.all([
      this.prisma.$queryRaw<Array<{ users: bigint }>>`SELECT count(DISTINCT "userId") AS users FROM sessions WHERE "revokedAt" IS NULL AND "expiresAt" > now() AND "createdAt" >= now() - interval '20 minutes'`,
      this.prisma.attempt.count({ where: { status: "IN_PROGRESS", deadlineAt: { gt: new Date() } } }),
      this.prisma.$queryRaw<Array<{ jobs: bigint; failed: bigint; requested: bigint; tokensIn: bigint; tokensOut: bigint; cost: bigint }>>`
        SELECT count(*) AS jobs, count(*) FILTER (WHERE status = 'FAILED') AS failed, coalesce(sum(count), 0) AS requested,
               coalesce(sum("inputTokens"), 0) AS "tokensIn", coalesce(sum("outputTokens"), 0) AS "tokensOut", coalesce(sum("costPaise"), 0) AS cost
        FROM ai_generation_jobs WHERE "createdAt" >= date_trunc('month', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ}`,
    ]);
    const drafts = await this.prisma.$queryRaw<Array<{ status: string; c: bigint }>>`
      SELECT q."reviewStatus"::text AS status, count(*) AS c FROM ai_generated_questions q JOIN ai_generation_jobs j ON j.id = q."jobId"
      WHERE j."createdAt" >= date_trunc('month', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ} GROUP BY 1`;
    const aiByCoach = await this.prisma.$queryRaw<Array<{ name: string; jobs: bigint; requested: bigint; cost: bigint }>>`
      SELECT c."displayName" AS name, count(*) AS jobs, coalesce(sum(j.count), 0) AS requested, coalesce(sum(j."costPaise"), 0) AS cost
      FROM ai_generation_jobs j JOIN coach_profiles c ON c."userId" = j."coachId"
      WHERE j."createdAt" >= date_trunc('month', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ}
      GROUP BY 1 ORDER BY cost DESC LIMIT 10`;

    // API usage from the Redis counters written by UsageMiddleware.
    const istNow = new Date(Date.now() + 5.5 * 3600_000);
    const minutes = Array.from({ length: 60 }, (_, i) => new Date(istNow.getTime() - (59 - i) * 60_000).toISOString().slice(0, 16));
    const days = Array.from({ length: 14 }, (_, i) => new Date(istNow.getTime() - (13 - i) * DAY).toISOString().slice(0, 10));
    const p = this.redis.pipeline();
    minutes.forEach((m) => p.hgetall(`usage:min:${m}`));
    days.forEach((d) => p.hgetall(`usage:day:${d}`));
    const res = ((await p.exec()) ?? []).map(([, v]) => (v ?? {}) as Record<string, string>);
    const shape = (h: Record<string, string>) => ({ total: n(h.total), errors5xx: n(h.s5xx), errors4xx: n(h.s4xx), avgMs: h.total ? Math.round(n(h.ms) / n(h.total)) : 0 });
    const today = res[60 + 13] ?? {};
    const areas = Object.entries(today).filter(([k]) => k.startsWith("area:")).map(([k, v]) => ({ area: k.slice(5), requests: n(v) })).sort((a, b) => b.requests - a.requests).slice(0, 12);

    const d = Object.fromEntries(drafts.map((r) => [r.status, n(r.c)]));
    const a = ai[0];
    const mem = process.memoryUsage();
    return {
      health: {
        api: "ok", database: dbOk ? "ok" : "down", redis: redisOk ? "ok" : "down", dbMs: Math.round(dbMs), redisMs: Math.round(redisMs),
        uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576),
        loadAvg: os.loadavg().map((x) => Math.round(x * 100) / 100), cpus: os.cpus().length, node: process.version,
        systemMemoryFreeMb: Math.round(os.freemem() / 1048576), systemMemoryTotalMb: Math.round(os.totalmem() / 1048576),
      },
      activeUsers: n(activeSessions[0]?.users),
      concurrentTestTakers: liveAttempts,
      api: {
        lastHour: minutes.map((m, i) => ({ minute: m.slice(11), ...shape(res[i] ?? {}) })),
        last14Days: days.map((day, i) => ({ day, ...shape(res[60 + i] ?? {}) })),
        today: shape(today), todayByArea: areas,
      },
      ai: {
        jobsThisMonth: n(a?.jobs), failedJobs: n(a?.failed), questionsRequested: n(a?.requested),
        drafts: { pending: d.PENDING ?? 0, accepted: (d.ACCEPTED ?? 0) + (d.EDITED ?? 0), rejected: d.REJECTED ?? 0 },
        inputTokens: n(a?.tokensIn), outputTokens: n(a?.tokensOut), costPaise: n(a?.cost),
        byCoach: aiByCoach.map((r) => ({ name: r.name, jobs: n(r.jobs), requested: n(r.requested), costPaise: n(r.cost) })),
      },
    };
  }

  /** GST summary per month and place of supply (B2C), as needed for GSTR-1 / GSTR-3B. */
  async gst(fromMonth: string, toMonth: string) {
    const rows = await this.prisma.$queryRaw<Array<{ month: Date; pos: string; invoices: bigint; taxable: bigint; cgst: bigint; sgst: bigint; igst: bigint }>>`
      SELECT date_trunc('month', i."issuedAt" AT TIME ZONE ${TZ}) AS month, i."placeOfSupply" AS pos, count(*) AS invoices,
             sum(i."taxablePaise") AS taxable, sum(i."cgstPaise") AS cgst, sum(i."sgstPaise") AS sgst, sum(i."igstPaise") AS igst
      FROM invoices i
      WHERE (i."issuedAt" AT TIME ZONE ${TZ}) >= ${fromMonth + "-01"}::date AND (i."issuedAt" AT TIME ZONE ${TZ}) < (${toMonth + "-01"}::date + interval '1 month')
      GROUP BY 1, 2 ORDER BY 1 DESC, 2`;
    const refunds = await this.prisma.$queryRaw<Array<{ month: Date; amount: bigint; count: bigint }>>`
      SELECT date_trunc('month', r."processedAt" AT TIME ZONE ${TZ}) AS month, coalesce(sum(r."amountPaise"), 0) AS amount, count(*) AS count
      FROM refund_requests r WHERE r.status = 'PROCESSED'
        AND (r."processedAt" AT TIME ZONE ${TZ}) >= ${fromMonth + "-01"}::date AND (r."processedAt" AT TIME ZONE ${TZ}) < (${toMonth + "-01"}::date + interval '1 month')
      GROUP BY 1 ORDER BY 1 DESC`;
    return {
      rows: rows.map((r) => ({ month: isoDay(r.month).slice(0, 7), placeOfSupply: r.pos, invoices: n(r.invoices), taxablePaise: n(r.taxable), cgstPaise: n(r.cgst), sgstPaise: n(r.sgst), igstPaise: n(r.igst) })),
      refunds: refunds.map((r) => ({ month: isoDay(r.month).slice(0, 7), amountPaise: n(r.amount), count: n(r.count) })),
    };
  }
}

function startOfIstDay() {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 5.5 * 3600_000);
}
function isoDay(d: Date | string) {
  const x = d instanceof Date ? d : new Date(d);
  return x.toISOString().slice(0, 10);
}
