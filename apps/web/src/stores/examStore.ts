import { create } from "zustand";
import type { OptionKey } from "@srp/contracts";

export interface LocalResponse { selected: OptionKey | null; markedForReview: boolean; timeSpentMs: number }

interface ExamState {
  index: number;
  paletteOpen: boolean;
  responses: Record<string, LocalResponse>;
  visited: Record<string, true>;
  setIndex: (i: number) => void;
  togglePalette: (open?: boolean) => void;
  hydrate: (r: Record<string, LocalResponse>) => void;
  select: (qid: string, option: OptionKey | null) => void;
  toggleReview: (qid: string) => void;
  addTime: (qid: string, ms: number) => void;
  visit: (qid: string) => void;
}

const blank: LocalResponse = { selected: null, markedForReview: false, timeSpentMs: 0 };

/** Exam-room UI state only. Server data lives in TanStack Query; the durable copy lives in IndexedDB. */
export const useExamStore = create<ExamState>((set) => ({
  index: 0,
  paletteOpen: false,
  responses: {},
  visited: {},
  setIndex: (index) => set({ index, paletteOpen: false }),
  togglePalette: (open) => set((s) => ({ paletteOpen: open ?? !s.paletteOpen })),
  hydrate: (responses) => set({ responses }),
  select: (qid, option) => set((s) => ({ responses: { ...s.responses, [qid]: { ...(s.responses[qid] ?? blank), selected: option } } })),
  toggleReview: (qid) => set((s) => {
    const r = s.responses[qid] ?? blank;
    return { responses: { ...s.responses, [qid]: { ...r, markedForReview: !r.markedForReview } } };
  }),
  addTime: (qid, ms) => set((s) => {
    const r = s.responses[qid] ?? blank;
    return { responses: { ...s.responses, [qid]: { ...r, timeSpentMs: r.timeSpentMs + ms } } };
  }),
  visit: (qid) => set((s) => (s.visited[qid] ? s : { visited: { ...s.visited, [qid]: true } })),
}));
