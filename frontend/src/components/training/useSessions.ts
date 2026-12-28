"use client";

import { useCallback, useEffect, useState } from "react";
import { failure } from "@/components/planner/usePlanner";
import { usePreferences } from "@/components/PreferencesProvider";
import { getTrainingSessions, updateTrainingSession } from "@/lib/api";
import { showNotice } from "@/lib/notice";
import { relativeDay } from "@/lib/planner";
import type { PlannedSession } from "@/lib/training";

type Change = { done?: boolean; date?: string };

/** The training sessions between two days, for the planner's Today and Plan pages. */
export function useSessions(from: string, to: string, onError: (message: string) => void) {
  // Without consent to store health data there is no training to ask for.
  const { healthConsentAt } = usePreferences();
  const [sessions, setSessions] = useState<PlannedSession[]>([]);

  useEffect(() => {
    if (!healthConsentAt) return;
    let current = true;
    getTrainingSessions(from, to)
      .then((list) => current && setSessions(list))
      .catch((e) => current && onError(failure("Your training didn’t load", e)));
    return () => { current = false; };
  }, [from, to, healthConsentAt, onError]);

  /** Shows the change at once, and takes it back if it doesn't save. */
  const save = useCallback(async (s: PlannedSession, data: Change): Promise<boolean> => {
    const put = (next: PlannedSession) => setSessions((list) => [...list.filter((x) => x.id !== s.id), next]);
    put({ ...s, ...data });
    try {
      await updateTrainingSession(s.id, data);
      return true;
    } catch (e) {
      put(s);
      onError(failure(`“${s.name}” wasn’t changed`, e));
      return false;
    }
  }, [onError]);

  /** Makes a change and offers to undo it. */
  const change = useCallback(async (s: PlannedSession, data: Change, text: string) => {
    if (await save(s, data)) showNotice({ text, action: { label: "Undo", run: () => { save({ ...s, ...data }, "done" in data ? { done: s.done } : { date: s.date }); } } });
  }, [save]);

  const toggle = useCallback((s: PlannedSession, done: boolean) => change(s, { done }, `“${s.name}” ${done ? "done" : "is open again"}`), [change]);
  const move = useCallback((s: PlannedSession, date: string) => change(s, { date }, `“${s.name}” moved to ${relativeDay(date).replace(/^(Today|Tomorrow)$/, (w) => w.toLowerCase())}`), [change]);
  return { sessions, toggle, move };
}
