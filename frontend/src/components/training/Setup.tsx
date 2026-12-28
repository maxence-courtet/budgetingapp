"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { ConfirmDelete } from "@/components/ui/ConfirmDelete";
import { FIELD, LABEL, PRIMARY, SECONDARY } from "@/components/planner/TaskEditor";
import { Section } from "@/components/planner/Section";
import { createWorkout, deleteTrainingPlan, deleteWorkout, updateTrainingPlan, updateWorkout } from "@/lib/api";
import { plural } from "@/lib/date";
import { Block, clock, DAYS, Plan, readClock, readNumber, Workout } from "@/lib/training";
import { failure } from "@/components/planner/usePlanner";
import type { Training } from "./useTraining";

/** What the plan is made of: its workouts, and the numbers behind paces and food. */
export function Setup({ training, plan, onDeleted }: { training: Training; plan: Plan; onDeleted: () => void }) {
  /** The workout being edited: an id, "new", or none. */
  const [editing, setEditing] = useState<string | null>(null);
  const workouts = plan.workouts.filter((w) => !w.archived);
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] items-start">
      <Section title="Workouts" side={editing !== "new" && <button type="button" onClick={() => setEditing("new")} className="underline underline-offset-4 hover:text-fg">Add a workout</button>}>
        {editing === "new" && <WorkoutEditor plan={plan} training={training} onClose={() => setEditing(null)} />}
        {!workouts.length && editing !== "new" && (
          <div className="py-5 text-sm text-muted space-y-3">
            <p>A workout is a list of parts, such as exercises, a distance or a time. You choose the parts and the days.</p>
            <button type="button" onClick={() => setEditing("new")} className={PRIMARY}>Add a workout</button>
          </div>
        )}
        <ul>
          {workouts.map((w) => (
            <li key={w.id} className="border-b border-line">
              {editing === w.id ? (
                <WorkoutEditor workout={w} plan={plan} training={training} onClose={() => setEditing(null)} />
              ) : (
                <button type="button" onClick={() => setEditing(w.id)} className="w-full py-3 text-left text-sm hover:bg-surface-2">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="font-medium text-fg">{w.name}</span>
                    <span className="shrink-0 text-xs text-muted">{w.days.length ? w.days.map((d) => DAYS[d]).join(", ") : "No usual day"}{w.hard ? " · hard" : ""}</span>
                  </span>
                  <span className="block text-xs text-muted">{w.blocks.filter((b) => !b.archived).map((b) => b.name).join(", ") || "Nothing to log yet"}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <PlanSettings key={plan.id} training={training} plan={plan} onDeleted={onDeleted} />
    </div>
  );
}

/** A part as it is being typed: numbers stay text until they are saved. */
interface Part { id: string; type: Block["type"]; name: string; text: Record<string, string>; on: boolean }
const show = (v: number | null | undefined) => (v == null ? "" : String(v));
const toPart = (b: Block): Part => ({
  id: b.id, type: b.type, name: b.name,
  on: b.type === "sets" ? b.bodyweight : b.type === "number" ? b.total : false,
  text: b.type === "sets"
    ? { sets: show(b.sets), min: show(b.min), max: show(b.max), repStep: show(b.repStep), weightStep: show(b.weightStep), start: show(b.start), hint: b.hint ?? "" }
    : b.type === "number" ? { unit: b.unit ?? "", target: show(b.target), step: show(b.step) } : { target: b.target == null ? "" : clock(b.target) },
});
function toBlock(p: Part): Block {
  const n = (k: string, or: number) => readNumber(p.text[k] ?? "") ?? or;
  if (p.type === "sets") {
    const min = n("min", 8);
    return { id: p.id, type: "sets", name: p.name, sets: n("sets", 3), min, max: Math.max(min, n("max", min)), repStep: n("repStep", 1), weightStep: n("weightStep", 2.5), start: readNumber(p.text.start ?? ""), bodyweight: p.on, hint: p.text.hint || null };
  }
  if (p.type === "number") {
    // The weekly change can go down as well as up.
    const step = Number((p.text.step ?? "").trim().replace(",", "."));
    return { id: p.id, type: "number", name: p.name, unit: p.text.unit || null, target: readNumber(p.text.target ?? ""), step: p.text.step?.trim() && Number.isFinite(step) ? step : null, total: p.on };
  }
  return { id: p.id, type: "time", name: p.name, target: readClock(p.text.target ?? "") };
}
const newPart = (type: Block["type"], name = "", text: Record<string, string> = {}, on = false): Part => ({
  id: crypto.randomUUID(), type, name, on, text: { ...(type === "sets" ? { sets: "3", min: "8", max: "12", repStep: "1", weightStep: "2.5" } : {}), ...text },
});
const ADD: { label: string; part: () => Part }[] = [
  { label: "Exercise", part: () => newPart("sets") },
  { label: "Distance", part: () => newPart("number", "Distance", { unit: "km" }, true) },
  { label: "Time", part: () => newPart("time", "Time") },
  { label: "Heart rate", part: () => newPart("number", "Average heart rate", { unit: "bpm" }) },
  { label: "Effort", part: () => newPart("number", "Effort", { unit: "of 10" }) },
  { label: "Any number", part: () => newPart("number") },
];

function WorkoutEditor({ workout, plan, training, onClose }: { workout?: Workout; plan: Plan; training: Training; onClose: () => void }) {
  const [name, setName] = useState(workout?.name ?? "");
  const [hard, setHard] = useState(workout?.hard ?? false);
  const [days, setDays] = useState(workout?.days ?? []);
  const [kcal, setKcal] = useState(show(workout?.kcal));
  const [parts, setParts] = useState<Part[]>(() => (workout?.blocks ?? []).filter((b) => !b.archived).map(toPart));
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const logged = workout ? plan.sessions.filter((s) => s.workoutId === workout.id && s.done).length : 0;
  const set = (id: string, change: (p: Part) => Part) => setParts((ps) => ps.map((p) => (p.id === id ? change(p) : p)));
  const shift = (i: number, by: number) => setParts((ps) => { const next = [...ps]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const data = { name, hard, days, kcal: readNumber(kcal), blocks: parts.map(toBlock) };
    const ok = await training.change(`“${name}” wasn’t saved`, () => (workout ? updateWorkout(workout.id, data) : createWorkout(plan.id, data)));
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <form onSubmit={submit} className="space-y-5 py-4">
      <div className="grid sm:grid-cols-[minmax(0,1fr)_auto] gap-4 items-end">
        <label><span className={LABEL}>Workout</span><input autoFocus required maxLength={80} placeholder="Long run" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} /></label>
        <fieldset>
          <legend className={LABEL}>Usual days</legend>
          <div className="flex gap-1">
            {DAYS.map((d, i) => (
              <button key={d} type="button" aria-pressed={days.includes(i)} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort((a, b) => a - b))} className={`h-10 w-11 rounded-lg border text-xs font-medium ${days.includes(i) ? "bg-fg text-canvas border-fg" : "border-line-strong text-muted hover:border-fg hover:text-fg"}`}>{d}</button>
            ))}
          </div>
        </fieldset>
      </div>

      <div>
        <h3 className={LABEL}>What to do and log</h3>
        <ul className="border-t border-line">
          {parts.map((p, i) => (
            <li key={p.id} className="border-b border-line py-3">
              <div className="flex items-end gap-2">
                <label className="flex-1 min-w-0"><span className={LABEL}>{p.type === "sets" ? "Exercise" : p.type === "time" ? "Time" : "Number"}</span><input required maxLength={80} placeholder={p.type === "sets" ? "Squat" : "Laps"} value={p.name} onChange={(e) => set(p.id, (x) => ({ ...x, name: e.target.value }))} className={FIELD} /></label>
                <button type="button" disabled={i === 0} onClick={() => shift(i, -1)} aria-label={`Move ${p.name || "this part"} up`} className="w-8 h-10 flex items-center justify-center text-muted hover:text-fg disabled:opacity-30"><ArrowUp size={16} aria-hidden="true" /></button>
                <button type="button" disabled={i === parts.length - 1} onClick={() => shift(i, 1)} aria-label={`Move ${p.name || "this part"} down`} className="w-8 h-10 flex items-center justify-center text-muted hover:text-fg disabled:opacity-30"><ArrowDown size={16} aria-hidden="true" /></button>
                <button type="button" onClick={() => setParts(parts.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.name || "this part"}`} className="w-8 h-10 flex items-center justify-center text-muted hover:text-loss"><X size={16} aria-hidden="true" /></button>
              </div>
              <PartFields part={p} onText={(k, v) => set(p.id, (x) => ({ ...x, text: { ...x.text, [k]: v } }))} onOn={(on) => set(p.id, (x) => ({ ...x, on }))} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2 pt-3">
          <span className="text-xs text-muted">Add</span>
          {ADD.map((a) => (
            <button key={a.label} type="button" onClick={() => setParts([...parts, a.part()])} className="h-8 px-3 rounded-md border border-line-strong text-xs font-medium hover:border-fg flex items-center gap-1"><Plus size={13} aria-hidden="true" />{a.label}</button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 text-sm">
        <label className="flex items-center gap-2 h-10"><input type="checkbox" checked={hard} onChange={(e) => setHard(e.target.checked)} className="w-4 h-4 accent-[var(--fg)]" />Hard, keep apart from other hard sessions</label>
        {plan.settings.food && <label><span className={LABEL}>Extra kcal that day</span><input inputMode="numeric" value={kcal} onChange={(e) => setKcal(e.target.value)} className={`${FIELD} !w-32`} /></label>}
      </div>

      <div className="flex items-center gap-3">
        {confirming ? (
          <ConfirmDelete label={logged ? `${plural(logged, "done session")} ${logged === 1 ? "stays" : "stay"}, the rest go.` : "Its sessions go too."} action="Delete workout" onCancel={() => setConfirming(false)} onConfirm={async () => { if (await training.change("The workout wasn’t deleted", () => deleteWorkout(workout!.id))) onClose(); }} />
        ) : (
          <>
            <button type="submit" disabled={busy || !name.trim()} className={PRIMARY}>{busy ? "Saving…" : "Save workout"}</button>
            <button type="button" onClick={onClose} className={SECONDARY}>Cancel</button>
            {workout && <button type="button" onClick={() => setConfirming(true)} className="ml-auto text-sm text-muted hover:text-loss">Delete</button>}
          </>
        )}
      </div>
    </form>
  );
}

function PartFields({ part: p, onText, onOn }: { part: Part; onText: (key: string, value: string) => void; onOn: (on: boolean) => void }) {
  const field = (key: string, label: string, placeholder = "", width = "w-24") => (
    <label key={key} className={width}><span className={LABEL}>{label}</span><input value={p.text[key] ?? ""} placeholder={placeholder} autoComplete="off" onChange={(e) => onText(key, e.target.value)} className={`${FIELD} !h-9 tabular-nums`} /></label>
  );
  const check = (label: string) => (
    <label className="flex items-center gap-2 h-9 text-sm"><input type="checkbox" checked={p.on} onChange={(e) => onOn(e.target.checked)} className="w-4 h-4 accent-[var(--fg)]" />{label}</label>
  );
  return (
    <div className="flex flex-wrap items-end gap-x-3 gap-y-2 pt-2">
      {p.type === "sets" && [field("sets", "Sets", "", "w-14"), field("min", "Reps from", "", "w-20"), field("max", "to", "", "w-14"), field("repStep", "Add reps", "", "w-20"), field("weightStep", "Then add kg"), field("start", "Start at kg", "First logged"), field("hint", "Rest or cue", "2 min rest", "flex-1 min-w-36")]}
      {p.type === "sets" && check("On top of body weight")}
      {p.type === "number" && [field("unit", "Unit", "laps"), field("target", "Target"), field("step", "Change each week", "0.5", "w-32")]}
      {p.type === "number" && check("Adds up over the week")}
      {p.type === "time" && field("target", "Target", "45:00")}
    </div>
  );
}

function PlanSettings({ training, plan, onDeleted }: { training: Training; plan: Plan; onDeleted: () => void }) {
  const { change, setError } = training;
  const { pace, food } = plan.settings;
  const [title, setTitle] = useState(plan.title);
  const [start, setStart] = useState(plan.startDate);
  const [weeks, setWeeks] = useState(String(plan.weeks));
  const [km, setKm] = useState(show(pace?.km));
  const [time, setTime] = useState(pace ? clock(pace.seconds) : "");
  const [goal, setGoal] = useState(pace?.goal ? clock(pace.goal) : "");
  const [kcal, setKcal] = useState(show(food?.kcal));
  const [protein, setProtein] = useState(show(food?.protein));
  const [confirming, setConfirming] = useState(false);
  const logged = plan.sessions.filter((s) => s.done).length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const distance = readNumber(km);
    const seconds = readClock(time, distance);
    if ((km.trim() || time.trim()) && (!distance || !seconds)) return setError("Give both the distance and the time of the run, such as 10 km in 52:30.");
    const result = await change("The plan wasn’t changed", () =>
      updateTrainingPlan(plan.id, {
        title,
        ...(start !== plan.startDate ? { startDate: start } : {}),
        ...(readNumber(weeks) !== plan.weeks ? { weeks: readNumber(weeks) ?? plan.weeks } : {}),
        settings: {
          pace: distance && seconds ? { km: distance, seconds, goal: readClock(goal) } : null,
          food: readNumber(kcal) ? { kcal: readNumber(kcal)!, protein: readNumber(protein) } : null,
        },
      })
    );
    if (result) setStart(result.startDate);
  }

  return (
    <Section title="Plan">
      <form onSubmit={submit} className="space-y-5 pt-4">
        <label className="block"><span className={LABEL}>Name</span><input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label><span className={LABEL}>First week</span><input type="date" required value={start} onChange={(e) => setStart(e.target.value)} className={FIELD} /></label>
          <label><span className={LABEL}>Weeks</span><input inputMode="numeric" required value={weeks} onChange={(e) => setWeeks(e.target.value)} className={FIELD} /></label>
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Running paces</legend>
          <p className="mb-2 text-xs text-muted">One hard run of 3 km or more sets them.</p>
          <div className="grid grid-cols-3 gap-3">
            <label><span className={LABEL}>Distance (km)</span><input inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} className={FIELD} /></label>
            <label><span className={LABEL}>Time</span><input placeholder="52:30" value={time} onChange={(e) => setTime(e.target.value)} className={FIELD} /></label>
            <label><span className={LABEL}>Goal, per km</span><input placeholder="5:40" value={goal} onChange={(e) => setGoal(e.target.value)} className={FIELD} /></label>
          </div>
          {plan.paces && <p className="mt-2 text-xs text-muted tabular-nums">Per km: easy {plan.paces.easy}, tempo {plan.paces.tempo}, interval {plan.paces.interval}, goal {plan.paces.goal}.</p>}
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium">Food</legend>
          <p className="mb-2 text-xs text-muted">Shown under each day. A workout can add to it.</p>
          <div className="grid grid-cols-2 gap-3">
            <label><span className={LABEL}>kcal on a rest day</span><input inputMode="numeric" value={kcal} onChange={(e) => setKcal(e.target.value)} className={FIELD} /></label>
            <label><span className={LABEL}>Protein (g)</span><input inputMode="numeric" value={protein} onChange={(e) => setProtein(e.target.value)} className={FIELD} /></label>
          </div>
        </fieldset>
        <button type="submit" className={PRIMARY}>Save plan</button>
      </form>
      <div className="flex flex-wrap items-center gap-5 pt-5 text-sm text-muted">
        <button type="button" onClick={() => change("The plan wasn’t changed", () => updateTrainingPlan(plan.id, { status: plan.status === "DONE" ? "ACTIVE" : "DONE" }))} className="underline underline-offset-4 hover:text-fg">{plan.status === "DONE" ? "Reopen the plan" : "Finish the plan"}</button>
        {confirming ? (
          <ConfirmDelete
            label={logged ? `${plural(logged, "done session")} will be lost.` : "This can’t be undone."}
            action="Delete plan"
            onCancel={() => setConfirming(false)}
            onConfirm={async () => {
              try {
                await deleteTrainingPlan(plan.id);
                onDeleted();
              } catch (e) {
                setError(failure("The plan wasn’t deleted", e));
              }
            }}
          />
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="hover:text-loss">Delete plan</button>
        )}
      </div>
      {plan.status === "DONE" && <p className="pt-2 text-xs text-muted">Finished plans keep their log and leave Today and Plan.</p>}
    </Section>
  );
}
