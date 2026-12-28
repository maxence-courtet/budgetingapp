"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getTrainingPlan, getTrainingPlans, updateTrainingSession } from "@/lib/api";
import { failure } from "@/components/planner/usePlanner";
import { localISO } from "@/lib/date";
import { dateIn } from "@/lib/training";
import type { Plan, PlanSummary, Session, SessionInput } from "@/lib/training";

/** Typed but not saved yet, by session. Kept on this device too, so a lost connection or a closed tab loses nothing. */
type Pending = Record<string, Pick<SessionInput, "log" | "comment">>;
const KEPT = "hive:training-unsaved";
const readKept = (): Pending => {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  } catch {
    return {};
  }
};

/** One training plan, with the changes to it. What is typed in a session saves itself. */
export function useTraining(asked: string | null) {
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<"" | "saving" | "saved" | "offline">("");
  const [pending, setPending] = useState<Pending>({});
  const latest = useRef<Pending>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Changes go out one after the other, so the last answer is the newest plan. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(() => {
    getTrainingPlans()
      .then(async (list) => {
        const today = localISO();
        const active = list.filter((p) => p.status === "ACTIVE");
        // Without one in the address: the plan running today, then one still to come.
        const start = active.find((p) => p.startDate <= today && dateIn(p, p.weeks, 6) >= today) ?? active.find((p) => p.startDate > today) ?? list[0];
        const id = list.find((p) => p.id === asked)?.id ?? start?.id;
        // After any change on its way, so an older answer can't replace a newer one.
        const open = id ? await queue.current.then(() => getTrainingPlan(id)) : null;
        setPlans(list);
        setPlan(open);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [asked]);
  useEffect(load, [load]);
  const retry = useCallback(() => {
    setLoading(true);
    load();
  }, [load]);

  /** Makes one change and shows the plan it leads to. Resolves to false, with the error shown, when it didn't save. */
  const change = useCallback(async <T extends Plan>(what: string, send: () => Promise<T>): Promise<T | false> => {
    setError("");
    const next = queue.current.then(send);
    queue.current = next.catch(() => undefined);
    try {
      const result = await next;
      setPlan(result);
      setPlans((list) => {
        const summary = { id: result.id, title: result.title, startDate: result.startDate, weeks: result.weeks, status: result.status };
        return list.some((p) => p.id === result.id) ? list.map((p) => (p.id === result.id ? summary : p)) : [summary, ...list];
      });
      return result;
    } catch (e) {
      setError(failure(what, e));
      return false;
    }
  }, []);

  const keep = useCallback((next: Pending) => {
    latest.current = next;
    setPending(next);
    try {
      localStorage.setItem(KEPT, JSON.stringify(next));
    } catch {
      // Private windows can refuse storage: saving to the server still works.
    }
  }, []);

  /** The current `flush`, for timers and events that outlive a render. */
  const flushRef = useRef<() => Promise<void>>(async () => undefined);
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    for (const [id, data] of Object.entries(latest.current)) {
      setSaving("saving");
      const sent = queue.current.then(() => updateTrainingSession(id, data));
      queue.current = sent.catch(() => undefined);
      try {
        const result = await sent;
        setPlan((p) => (!p || p.id === result.id ? result : p));
        setSaving("saved");
      } catch (e) {
        // No connection: keep it and try again. A refusal by the server won't change, so say it and let go.
        if (e instanceof TypeError) {
          setSaving("offline");
          timer.current = setTimeout(() => flushRef.current(), 8000);
          return;
        }
        setSaving("");
        setError(failure("Your entry wasn’t saved", e));
      }
      // Something newer may have been typed while this was on its way.
      if (latest.current[id] === data) {
        const rest = { ...latest.current };
        delete rest[id];
        keep(rest);
      } else timer.current = setTimeout(() => flushRef.current(), 50);
    }
  }, [keep]);
  useEffect(() => { flushRef.current = flush; }, [flush]);

  useEffect(() => {
    const kept = readKept();
    if (Object.keys(kept).length) {
      latest.current = kept;
      timer.current = setTimeout(() => flushRef.current(), 0);
    }
    const now = () => flushRef.current();
    window.addEventListener("online", now);
    return () => {
      window.removeEventListener("online", now);
      now();
    };
  }, []);

  /** From the session form, on every key: shown at once, saved shortly after. */
  const type = useCallback((id: string, data: Pending[string]) => {
    keep({ ...latest.current, [id]: { ...latest.current[id], ...data } });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flushRef.current(), 600);
  }, [keep]);

  /** Any other change to a session. What was typed in it goes first. */
  const update = useCallback(async (session: Session, data: SessionInput) => {
    await flushRef.current();
    return change(`“${session.name}” wasn’t changed`, () => updateTrainingSession(session.id, data));
  }, [change]);

  // Typed entries show as they are, before the server has them.
  const shown = plan && { ...plan, sessions: plan.sessions.map((s) => (pending[s.id] ? { ...s, ...(pending[s.id] as Partial<Session>) } : s)) };
  return { plans, setPlans, plan: shown, setPlan, loading, failed, retry, error, setError, saving, change, type, update };
}

export type Training = ReturnType<typeof useTraining>;
