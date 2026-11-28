"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AttemptStateDto, OptionKey, SaveAckDto } from "@srp/contracts";
import { api, ApiError } from "@/lib/api";
import { useExamStore, type LocalResponse } from "@/stores/examStore";
import { ack, clearOutbox, loadOutbox, queue } from "./outbox";

export type SyncState = "synced" | "saving" | "offline";

/**
 * Drives one attempt: loads state, keeps a server-anchored clock, autosaves
 * (instantly on change, every 10 s, on tab hide, and on reconnect), reports
 * proctoring events, and submits when time runs out.
 */
export function useExamEngine(attemptId: string) {
  const [state, setState] = useState<AttemptStateDto | null>(null);
  const [remaining, setRemaining] = useState<number>(0);
  const [sync, setSync] = useState<SyncState>("synced");
  const [fatal, setFatal] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const deadlineMono = useRef(0); // deadline on the performance.now() timeline: immune to phone clock changes
  const lastSeq = useRef(0);
  const flushing = useRef(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const store = useExamStore;

  const anchorClock = useCallback((serverTimeIso: string, deadlineIso: string) => {
    const remainingMs = Date.parse(deadlineIso) - Date.parse(serverTimeIso);
    deadlineMono.current = performance.now() + remainingMs;
  }, []);

  // ── Load + hydrate (server state, then replay anything still in the local outbox) ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await api<AttemptStateDto>(`/attempts/${attemptId}`);
        if (cancelled) return;
        if (s.status !== "IN_PROGRESS") { setSubmitted(true); setState(s); return; }
        const box = await loadOutbox(attemptId);
        const merged: Record<string, LocalResponse> = {};
        for (const r of s.responses) merged[r.questionId] = { selected: r.selected, markedForReview: r.markedForReview, timeSpentMs: r.timeSpentMs };
        for (const [qid, p] of Object.entries(box.pending)) merged[qid] = { selected: p.selected, markedForReview: p.markedForReview, timeSpentMs: p.timeSpentMs };
        store.getState().hydrate(merged);
        lastSeq.current = Math.max(s.lastSeq, box.seq);
        anchorClock(s.serverTime, s.deadlineAt);
        setRemaining(s.remainingSeconds);
        setState(s);
        if (Object.keys(box.pending).length) void flush();
      } catch (e) {
        setFatal(e instanceof ApiError ? e.problem.code : "NETWORK");
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  // ── Flush outbox to the server ──
  const flush = useCallback(async (keepalive = false) => {
    if (flushing.current && !keepalive) return;
    const box = await loadOutbox(attemptId);
    const entries = Object.entries(box.pending);
    if (!entries.length) { setSync("synced"); return; }
    if (typeof navigator !== "undefined" && !navigator.onLine) { setSync("offline"); return; }
    flushing.current = true;
    setSync("saving");
    try {
      const seq = box.seq;
      const res = await api<SaveAckDto>(`/attempts/${attemptId}/responses`, {
        method: "PUT",
        keepalive,
        json: { seq, responses: entries.map(([questionId, p]) => ({ questionId, selected: p.selected, markedForReview: p.markedForReview, timeSpentMs: Math.min(Math.round(p.timeSpentMs), 6 * 3600 * 1000) })) },
      });
      await ack(attemptId, res.ackSeq);
      lastSeq.current = Math.max(lastSeq.current, res.ackSeq);
      anchorClock(res.serverTime, res.deadlineAt);
      const left = await loadOutbox(attemptId);
      setSync(Object.keys(left.pending).length ? "saving" : "synced");
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.problem.code === "ATTEMPT_DEADLINE_PASSED") { setSubmitted(true); await clearOutbox(attemptId); }
        else if (e.problem.code === "ATTEMPT_OPEN_ON_OTHER_DEVICE") setFatal("ATTEMPT_OPEN_ON_OTHER_DEVICE");
        else setSync("offline");
      } else setSync("offline");
    } finally { flushing.current = false; }
  }, [attemptId, anchorClock]);

  /** Record a change locally (IndexedDB) right away, then send after a short debounce. */
  const record = useCallback(async (qid: string) => {
    const s = store.getState();
    const r = s.responses[qid];
    if (!r) return;
    await queue(attemptId, qid, r, s.responses, lastSeq.current);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void flush(), 300);
  }, [attemptId, flush, store]);

  const select = useCallback((qid: string, option: OptionKey | null) => { store.getState().select(qid, option); void record(qid); }, [record, store]);
  const toggleReview = useCallback((qid: string) => { store.getState().toggleReview(qid); void record(qid); }, [record, store]);

  const submit = useCallback(async () => {
    await flush();
    try { await api(`/attempts/${attemptId}/submit`, { method: "POST" }); } catch { /* server auto-submits at deadline anyway */ }
    await clearOutbox(attemptId);
    setSubmitted(true);
  }, [attemptId, flush]);

  // ── Ticking clock + per-question time + auto-submit ──
  useEffect(() => {
    if (!state || submitted) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const left = Math.max(0, Math.round((deadlineMono.current - now) / 1000));
      setRemaining(left);
      const q = state.questions[store.getState().index];
      if (q && document.visibilityState === "visible") store.getState().addTime(q.id, now - last);
      last = now;
      if (left === 0) { clearInterval(id); void submit(); }
    }, 1000);
    return () => clearInterval(id);
  }, [state, submitted, submit, store]);

  // ── Periodic flush, reconnect flush, flush on hide ──
  useEffect(() => {
    if (!state || submitted) return;
    const periodic = setInterval(() => {
      const q = state.questions[store.getState().index];
      if (q) void record(q.id); // persists time-spent deltas
    }, 10_000);
    const online = () => void flush();
    const offline = () => setSync("offline");
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    const hide = () => void flush(true);
    window.addEventListener("pagehide", hide);
    return () => {
      clearInterval(periodic);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pagehide", hide);
    };
  }, [state, submitted, flush, record, store]);

  // ── Proctoring: report suspicious events (the server decides what to do) ──
  useEffect(() => {
    if (!state || submitted) return;
    const send = (type: string, meta?: Record<string, string | number | boolean>) =>
      void api<{ submitted: boolean }>(`/attempts/${attemptId}/events`, { method: "POST", json: { events: [{ type, occurredAt: new Date().toISOString(), meta }] } })
        .then((r) => { if (r.submitted) setSubmitted(true); })
        .catch(() => undefined);
    const onVis = () => { if (document.visibilityState === "hidden") { send("TAB_HIDDEN"); void flush(true); } };
    const onBlur = () => send("WINDOW_BLUR");
    const onCopy = (e: Event) => { e.preventDefault(); send("COPY"); };
    const onCtx = (e: Event) => { e.preventDefault(); send("CONTEXT_MENU"); };
    const onFs = () => { if (!document.fullscreenElement) send("FULLSCREEN_EXIT"); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    document.addEventListener("copy", onCopy);
    document.addEventListener("contextmenu", onCtx);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("contextmenu", onCtx);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [state, submitted, attemptId, flush]);

  return { state, remaining, sync, fatal, submitted, select, toggleReview, submit };
}
