import { del, get, set } from "idb-keyval";
import type { LocalResponse } from "@/stores/examStore";

/**
 * Durable, per-attempt answer outbox in IndexedDB. Every change is written here
 * first, so a refresh, crash, or lost connection never loses an answer. Entries
 * are removed only after the server acknowledges a sequence number >= theirs.
 */
export interface Outbox { seq: number; pending: Record<string, LocalResponse & { seq: number }>; snapshot: Record<string, LocalResponse> }

const key = (attemptId: string) => `srp:outbox:${attemptId}`;

export async function loadOutbox(attemptId: string): Promise<Outbox> {
  return (await get<Outbox>(key(attemptId))) ?? { seq: 0, pending: {}, snapshot: {} };
}

export async function queue(attemptId: string, qid: string, r: LocalResponse, all: Record<string, LocalResponse>, minSeq: number): Promise<number> {
  const box = await loadOutbox(attemptId);
  const seq = Math.max(box.seq, minSeq) + 1;
  box.seq = seq;
  box.pending[qid] = { ...r, seq };
  box.snapshot = all;
  await set(key(attemptId), box);
  return seq;
}

export async function ack(attemptId: string, ackSeq: number) {
  const box = await loadOutbox(attemptId);
  for (const [qid, p] of Object.entries(box.pending)) if (p.seq <= ackSeq) delete box.pending[qid];
  await set(key(attemptId), box);
}

export const clearOutbox = (attemptId: string) => del(key(attemptId));
