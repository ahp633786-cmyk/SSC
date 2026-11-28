import { Injectable } from "@nestjs/common";
import { Prisma } from "@srp/db";
import { PrismaService } from "../../infra/prisma.service";
import { AuditService } from "../../common/audit.service";
import { AppError, Errors } from "../../common/errors";

export const DEFAULT_SPLIT_KEY = "revenue.defaultCoachShareBps";
/** Used only until an admin saves a value for the first time. */
const FALLBACK_COACH_SHARE_BPS = 7000;

/**
 * Admin-controlled coach revenue split. Values are basis points (7000 = 70.00%).
 * The split in force at payment time is snapshotted on each order line, so a later
 * change never rewrites past earnings or payouts.
 */
@Injectable()
export class RevenueSplitService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async defaultBps(db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<number> {
    const row = await db.platformSetting.findUnique({ where: { key: DEFAULT_SPLIT_KEY } });
    const v = typeof row?.value === "number" ? row.value : FALLBACK_COACH_SHARE_BPS;
    return v;
  }

  async effectiveBps(coachId: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<number> {
    const coach = await db.coachProfile.findUnique({ where: { userId: coachId }, select: { revenueShareBps: true } });
    return coach?.revenueShareBps ?? (await this.defaultBps(db));
  }

  async overview() {
    const [def, overrides, history] = await Promise.all([
      this.defaultBps(),
      this.prisma.coachProfile.findMany({ where: { revenueShareBps: { not: null } }, select: { userId: true, displayName: true, revenueShareBps: true } }),
      this.prisma.revenueSplitHistory.findMany({ orderBy: { effectiveAt: "desc" }, take: 50 }),
    ]);
    return {
      defaultCoachSharePercent: def / 100,
      platformSharePercent: (10_000 - def) / 100,
      overrides: overrides.map((o) => ({ coachId: o.userId, displayName: o.displayName, coachSharePercent: (o.revenueShareBps ?? 0) / 100 })),
      history: history.map((h) => ({ ...h, oldPercent: h.oldShareBps === null ? null : h.oldShareBps / 100, newPercent: h.newShareBps === null ? null : h.newShareBps / 100 })),
    };
  }

  async setDefault(adminId: string, coachSharePercent: number, reason: string) {
    const bps = toBps(coachSharePercent);
    const old = await this.defaultBps();
    await this.prisma.$transaction(async (tx) => {
      await tx.platformSetting.upsert({ where: { key: DEFAULT_SPLIT_KEY }, create: { key: DEFAULT_SPLIT_KEY, value: bps, updatedById: adminId }, update: { value: bps, updatedById: adminId } });
      await tx.revenueSplitHistory.create({ data: { coachId: null, oldShareBps: old, newShareBps: bps, reason, changedById: adminId } });
      await this.audit.record({ actorId: adminId, actorRole: "ADMIN", action: "REVENUE_SPLIT_DEFAULT_CHANGED", entityType: "platform_setting", entityId: DEFAULT_SPLIT_KEY, before: { bps: old }, after: { bps, reason } }, tx);
    });
    return this.overview();
  }

  /** `coachSharePercent = null` removes the override so the coach follows the default again. */
  async setCoachOverride(adminId: string, coachId: string, coachSharePercent: number | null, reason: string) {
    const coach = await this.prisma.coachProfile.findUnique({ where: { userId: coachId } });
    if (!coach) throw Errors.notFound("COACH");
    const bps = coachSharePercent === null ? null : toBps(coachSharePercent);
    await this.prisma.$transaction(async (tx) => {
      await tx.coachProfile.update({ where: { userId: coachId }, data: { revenueShareBps: bps } });
      await tx.revenueSplitHistory.create({ data: { coachId, oldShareBps: coach.revenueShareBps, newShareBps: bps, reason, changedById: adminId } });
      await this.audit.record({ actorId: adminId, actorRole: "ADMIN", action: "REVENUE_SPLIT_COACH_CHANGED", entityType: "coach", entityId: coachId, before: { bps: coach.revenueShareBps }, after: { bps, reason } }, tx);
    });
    return this.overview();
  }
}

function toBps(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new AppError("INVALID_SPLIT_PERCENT", 422);
  return Math.round(percent * 100);
}

/** Splits a taxable amount (after discount, before GST). GST is never shared with the coach. */
export function splitAmount(taxablePaise: number, coachShareBps: number) {
  const coach = Math.floor((taxablePaise * coachShareBps) / 10_000);
  return { coachPaise: coach, platformPaise: taxablePaise - coach };
}
