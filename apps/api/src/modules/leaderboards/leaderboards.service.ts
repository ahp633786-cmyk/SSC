import { Injectable } from "@nestjs/common";
import { leaderboardValue, percentile } from "@srp/scoring";
import { PrismaService } from "../../infra/prisma.service";
import { RedisService } from "../../infra/redis.service";

export interface RankInfo { air: number; stateRank: number | null; categoryRank: number | null; percentile: number; candidates: number }

/**
 * Ranks live in Redis sorted sets (O(log n) rank lookups at any scale) and are
 * mirrored to the `leaderboards` table so Redis can be rebuilt from Postgres.
 * Only a student's first attempt at a test counts toward rank.
 */
@Injectable()
export class LeaderboardsService {
  constructor(private readonly redis: RedisService, private readonly prisma: PrismaService) {}

  private keys(testId: string, state?: string | null, category?: string | null) {
    return {
      all: `lb:${testId}`,
      state: state ? `lb:${testId}:state:${state}` : null,
      cat: category ? `lb:${testId}:cat:${category}` : null,
    };
  }

  async record(p: { testId: string; userId: string; attemptId: string; score: number; timeSpentSeconds: number; stateCode?: string | null; category?: "GEN" | "OBC" | "SC" | "ST" | "EWS" | null }): Promise<RankInfo> {
    const k = this.keys(p.testId, p.stateCode, p.category);
    const existing = await this.prisma.leaderboard.findUnique({ where: { testId_userId: { testId: p.testId, userId: p.userId } } });
    if (!existing) {
      const value = leaderboardValue(p.score, p.timeSpentSeconds);
      const multi = this.redis.multi().zadd(k.all, value, p.userId);
      if (k.state) multi.zadd(k.state, value, p.userId);
      if (k.cat) multi.zadd(k.cat, value, p.userId);
      await multi.exec();
      await this.prisma.leaderboard.create({
        data: { testId: p.testId, userId: p.userId, bestAttemptId: p.attemptId, score: p.score, timeSpent: p.timeSpentSeconds, stateCode: p.stateCode ?? undefined, category: p.category ?? undefined },
      });
    }
    return this.rankOf(p.testId, p.userId, p.stateCode, p.category);
  }

  async rankOf(testId: string, userId: string, stateCode?: string | null, category?: string | null): Promise<RankInfo> {
    const k = this.keys(testId, stateCode, category);
    const [air, total, sr, cr] = await Promise.all([
      this.redis.zrevrank(k.all, userId),
      this.redis.zcard(k.all),
      k.state ? this.redis.zrevrank(k.state, userId) : Promise.resolve(null),
      k.cat ? this.redis.zrevrank(k.cat, userId) : Promise.resolve(null),
    ]);
    const rank = (air ?? total) + 1;
    return { air: rank, stateRank: sr === null ? null : sr + 1, categoryRank: cr === null ? null : cr + 1, percentile: percentile(rank, Math.max(total, 1)), candidates: total };
  }

  async top(testId: string, limit = 50) {
    const rows = await this.redis.zrevrange(`lb:${testId}`, 0, limit - 1);
    const lb = await this.prisma.leaderboard.findMany({ where: { testId, userId: { in: rows } }, select: { userId: true, score: true, timeSpent: true } });
    const byId = new Map(lb.map((r) => [r.userId, r]));
    const profiles = await this.prisma.studentProfile.findMany({ where: { userId: { in: rows } }, select: { userId: true, fullName: true, stateCode: true } });
    const nameById = new Map(profiles.map((p) => [p.userId, p]));
    // Only first name + state are exposed publicly (privacy).
    return rows.map((userId, i) => ({
      rank: i + 1,
      name: nameById.get(userId)?.fullName.split(" ")[0] ?? "Aspirant",
      state: nameById.get(userId)?.stateCode ?? null,
      score: Number(byId.get(userId)?.score ?? 0),
      timeSpentSeconds: byId.get(userId)?.timeSpent ?? 0,
    }));
  }
}
