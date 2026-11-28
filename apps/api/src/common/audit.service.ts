import { Injectable } from "@nestjs/common";
import { Prisma } from "@srp/db";
import { PrismaService } from "../infra/prisma.service";
import { sha256 } from "./crypto";

export interface AuditEntry {
  actorId?: string;
  actorRole?: string;
  action: string; // e.g. COACH_APPROVED, TEST_PUBLISHED, REFUND_APPROVED
  entityType: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  ipHash?: string;
  requestId?: string;
}

/**
 * Append-only, hash-chained audit trail. Each row stores the previous row's hash,
 * so deleting or editing a row breaks the chain and is detectable by a verifier job.
 * An advisory lock serialises writers so the chain stays linear.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const run = async (db: Prisma.TransactionClient) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(42001)`;
      const prev = await db.auditLog.findFirst({ orderBy: { id: "desc" }, select: { hash: true } });
      const body = JSON.stringify({ ...entry, prev: prev?.hash ?? null, at: new Date().toISOString() });
      await db.auditLog.create({
        data: {
          actorId: entry.actorId,
          actorRole: entry.actorRole,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
          after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
          ipHash: entry.ipHash,
          requestId: entry.requestId,
          prevHash: prev?.hash,
          hash: sha256(body),
        },
      });
    };
    if (tx) await run(tx);
    else await this.prisma.$transaction(run);
  }
}
