"use client";

import { useState } from "react";
import { FIELD, LABEL, PRIMARY, SECONDARY } from "@/components/planner/TaskEditor";
import { createTrainingPlan } from "@/lib/api";
import { localISO } from "@/lib/date";
import { addDays } from "@/lib/habitStats";
import { mondayOf } from "@/lib/planner";
import { readNumber, STARTS } from "@/lib/training";
import type { Training } from "./useTraining";

export function NewPlan({ training, onDone }: { training: Training; onDone: (id: string | null) => void }) {
  const [title, setTitle] = useState("");
  const [startDate, setStart] = useState(() => addDays(mondayOf(localISO()), 7));
  const [weeks, setWeeks] = useState("12");
  const [from, setFrom] = useState(STARTS[0].id);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const made = await training.change("The plan wasn’t created", () => createTrainingPlan({ title, startDate, weeks: readNumber(weeks) ?? 0, workouts: STARTS.find((s) => s.id === from)!.workouts }));
    setBusy(false);
    if (made) onDone(made.id);
  }
  return (
    <form onSubmit={submit} className="max-w-xl space-y-4">
      <label className="block"><span className={LABEL}>Name</span><input autoFocus required maxLength={120} placeholder="Half marathon in May" value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} /></label>
      <div className="grid grid-cols-2 gap-4">
        <label><span className={LABEL}>First week</span><input type="date" required value={startDate} onChange={(e) => setStart(e.target.value)} className={FIELD} /></label>
        <label><span className={LABEL}>Weeks</span><input inputMode="numeric" required value={weeks} onChange={(e) => setWeeks(e.target.value)} className={FIELD} /></label>
      </div>
      <fieldset>
        <legend className={LABEL}>Start from</legend>
        <div className="space-y-2 text-sm">
          {STARTS.map((s) => (
            <label key={s.id} className="flex items-center gap-2"><input type="radio" name="start" checked={from === s.id} onChange={() => setFrom(s.id)} className="w-4 h-4 accent-[var(--fg)]" />{s.label}</label>
          ))}
        </div>
      </fieldset>
      <p className="text-xs text-muted">Everything can be changed afterwards: workouts, exercises, days and targets.</p>
      <div className="flex gap-3">
        <button type="submit" disabled={busy || !title.trim()} className={PRIMARY}>{busy ? "Creating…" : "Create plan"}</button>
        {training.plan && <button type="button" onClick={() => onDone(null)} className={SECONDARY}>Cancel</button>}
      </div>
    </form>
  );
}
