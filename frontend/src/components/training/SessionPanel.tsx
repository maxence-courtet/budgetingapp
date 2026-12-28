"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { ConfirmDelete } from "@/components/ui/ConfirmDelete";
import { FIELD, LABEL, SECONDARY } from "@/components/planner/TaskEditor";
import { Tick } from "@/components/planner/Tick";
import { deleteTrainingSession, updateTrainingPlan } from "@/lib/api";
import { showDay } from "@/lib/planner";
import { Block, blocksOf, clock, DAYS, dateIn, Log, Plan, readClock, readNumber, run, Session, SetsBlock, showLogged, Target, tooFar } from "@/lib/training";
import type { Training } from "./useTraining";

const LINK = "underline underline-offset-4 hover:text-fg";
/** What is in the fields, as typed: "60", ["8", "8", ""] or "41:41". */
type Typed = Record<string, { kg: string; reps: string[]; value: string }>;

const empty = { kg: "", reps: [] as string[], value: "" };
const asTyped = (blocks: Block[], log: Log): Typed =>
  Object.fromEntries(blocks.map((b) => {
    const l = log[b.id];
    return [b.id, { kg: l?.kg != null ? String(l.kg) : "", reps: (l?.reps ?? []).map((r) => (r ? String(r) : "")), value: l?.value == null ? "" : b.type === "time" ? clock(l.value) : String(l.value) }];
  }));

function asLog(blocks: Block[], typed: Typed): Log {
  const log: Log = {};
  const distance = blocks.find((b) => b.type === "number" && b.unit?.toLowerCase() === "km");
  const km = distance ? readNumber(typed[distance.id]?.value ?? "") : null;
  for (const b of blocks) {
    const t = typed[b.id] ?? empty;
    if (b.type === "sets") {
      const reps = t.reps.map((r) => Math.round(readNumber(r) ?? 0));
      const kg = readNumber(t.kg);
      if (kg !== null || reps.some(Boolean)) log[b.id] = { kg, reps };
    } else {
      const value = b.type === "time" ? readClock(t.value, km) : readNumber(t.value);
      if (value !== null) log[b.id] = { value };
    }
  }
  return log;
}

const weightText = (b: SetsBlock, kg?: number | null) =>
  kg == null ? "a weight you choose" : b.bodyweight ? (kg ? `body weight + ${kg} kg` : "body weight") : `${kg} kg`;

/** One session: what to do, and what was done. Typing saves by itself. */
export function SessionPanel({ session: s, plan, training, onClose }: { session: Session; plan: Plan; training: Training; onClose?: () => void }) {
  const { change, update, type, saving } = training;
  const blocks = blocksOf(plan, s);
  const [typed, setTyped] = useState<Typed>(() => asTyped(blocks, s.log));
  const [comment, setComment] = useState(s.comment ?? "");
  const [confirming, setConfirming] = useState(false);
  const exercises = blocks.filter((b): b is SetsBlock => b.type === "sets");
  const figures = blocks.filter((b) => b.type !== "sets");
  const far = tooFar(plan, s);
  const pace = run(blocks, asLog(blocks, typed));
  const day = s.date ? DAYS.findIndex((_, d) => dateIn(plan, s.week, d) === s.date) : -1;
  const noWeight = exercises.some((b) => s.targets[b.id]?.kg == null && !typed[b.id]?.kg);

  function enter(next: Typed) {
    setTyped(next);
    type(s.id, { log: asLog(blocks, next) });
  }
  const set = (id: string, data: Partial<Typed[string]>) => enter({ ...typed, [id]: { ...(typed[id] ?? empty), ...data } });

  function setRep(b: SetsBlock, target: Target, i: number, value: string) {
    const t = typed[b.id] ?? empty;
    const reps = Array.from({ length: Math.max(target.sets ?? b.sets, t.reps.length) }, (_, n) => (n === i ? value : t.reps[n] ?? ""));
    // Reps without a weight were done at the target.
    set(b.id, { reps, ...(!t.kg && target.kg != null && value ? { kg: String(target.kg) } : {}) });
  }

  const fill = () =>
    enter({
      ...typed,
      ...Object.fromEntries(exercises.filter((b) => s.targets[b.id]?.kg != null || typed[b.id]?.kg).map((b) => {
        const target = s.targets[b.id] ?? {};
        const t = typed[b.id] ?? empty;
        return [b.id, { ...t, kg: t.kg || String(target.kg), reps: Array.from({ length: target.sets ?? b.sets }, (_, i) => t.reps[i] || String(target.reps ?? b.min)) }];
      })),
    });

  async function usePace() {
    if (!pace) return;
    await change("Your paces weren’t changed", () => updateTrainingPlan(plan.id, { settings: { pace: { ...pace, goal: plan.settings.pace?.goal ?? null } } }));
  }

  return (
    <section aria-label={s.name} className="rounded-2xl border border-line bg-surface px-5 pt-1 pb-2">
      <header className="flex items-center gap-3 py-3">
        <Tick done={s.done} name={s.name} onToggle={(done) => update(s, { done })} />
        <h2 className="text-lg font-semibold mr-auto">{s.name}</h2>
        <span role="status" className={`text-xs ${saving === "offline" ? "text-loss" : "text-muted"}`}>
          {saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "offline" ? "No connection. Kept on this device until it’s back." : ""}
        </span>
        <select aria-label="Day" value={day} onChange={(e) => update(s, { date: e.target.value === "-1" ? null : dateIn(plan, s.week, Number(e.target.value)) })} className={`${FIELD} !h-8 !w-auto`}>
          {DAYS.map((d, i) => <option key={d} value={i}>{d} {showDay(dateIn(plan, s.week, i))}</option>)}
          <option value={-1}>Not this week</option>
        </select>
        {onClose && <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 -mr-2 flex items-center justify-center text-muted hover:text-fg"><X size={18} aria-hidden="true" /></button>}
      </header>

      {s.text && <p className="pb-3 text-sm whitespace-pre-line">{s.text}</p>}
      {far && (
        <p className="mb-3 rounded-lg bg-surface-2 px-3 py-2.5 text-sm">
          The longest you logged in the 30 days before is {far.longest} km. Going more than 10% over that raises the risk of injury.{" "}
          <button type="button" onClick={() => { const b = blocks.find((x) => x.type === "number" && x.unit?.toLowerCase() === "km"); if (b) update(s, { targets: { [b.id]: { value: far.instead } } }); }} className={LINK}>Plan {far.instead} km instead</button>
        </p>
      )}

      {exercises.map((b) => {
        const target = s.targets[b.id] ?? {};
        const t = typed[b.id] ?? empty;
        const sets = Math.max(target.sets ?? b.sets, t.reps.length);
        const last = target.last;
        return (
          <fieldset key={b.id} className="border-t border-line py-3">
            <legend className="sr-only">{b.name}</legend>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-medium">{b.name}</span>
              <span className="text-right font-semibold tabular-nums">{target.sets} × {target.reps} at {weightText(b, target.kg)}</span>
            </div>
            <p className="text-xs text-muted">
              {[b.hint, last ? `Last time, week ${last.week}: ${showLogged(b, last)}` : `Reps go from ${b.min} to ${b.max}, then the weight goes up ${b.weightStep} kg`].filter(Boolean).join(". ")}
            </p>
            <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `minmax(4.5rem,1.4fr) repeat(${sets}, minmax(2.5rem,1fr))` }}>
              <label className="text-xs text-muted">{b.bodyweight ? "Added kg" : "kg"}
                <input inputMode="decimal" autoComplete="off" value={t.kg} placeholder={target.kg != null ? String(target.kg) : ""} onChange={(e) => set(b.id, { kg: e.target.value })} className={`${FIELD} !px-2 text-center tabular-nums`} />
              </label>
              {Array.from({ length: sets }, (_, i) => (
                <label key={i} className="text-xs text-muted">Set {i + 1}
                  <input inputMode="numeric" autoComplete="off" value={t.reps[i] ?? ""} placeholder={String(target.reps ?? "")} onChange={(e) => setRep(b, target, i, e.target.value)} className={`${FIELD} !px-1 text-center tabular-nums`} />
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      {exercises.length > 0 && (
        <div className="border-t border-line py-3 text-sm text-muted">
          <button type="button" onClick={fill} className={SECONDARY}>Fill in the targets</button>
          {noWeight && <p className="mt-2 text-xs">Exercises without a weight are left out. The first weight you log becomes the start.</p>}
        </div>
      )}

      {figures.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border-t border-line py-3">
          {figures.map((b) => {
            const target = s.targets[b.id]?.value;
            const show = target == null ? "" : b.type === "time" ? clock(target) : String(target);
            const text = typed[b.id]?.value ?? "";
            const wrong = !!text.trim() && (b.type === "time" ? readClock(text) : readNumber(text)) === null;
            return (
              <label key={b.id} className="block">
                <span className={LABEL}>{b.name}{b.type === "number" && b.unit ? ` (${b.unit})` : ""}</span>
                <input inputMode={b.type === "time" ? "text" : "decimal"} autoComplete="off" value={text} placeholder={show || (b.type === "time" ? "41:41" : "")} aria-invalid={wrong || undefined} onChange={(e) => set(b.id, { value: e.target.value })} className={`${FIELD} tabular-nums`} />
                {wrong && <span className="block mt-1 text-xs text-loss">{b.type === "time" ? "Write it as 41:41" : "Write a number"}</span>}
              </label>
            );
          })}
          {pace && (
            <p className="col-span-full text-sm">
              <span className="font-semibold tabular-nums">{clock(pace.seconds / pace.km)} per km</span>
              {pace.km >= 3 && <button type="button" onClick={usePace} disabled={plan.settings.pace?.seconds === pace.seconds && plan.settings.pace?.km === pace.km} className={`ml-4 text-muted disabled:no-underline ${LINK}`}>{plan.settings.pace?.seconds === pace.seconds && plan.settings.pace?.km === pace.km ? "Sets your paces" : "Set my paces from this run"}</button>}
            </p>
          )}
        </div>
      )}

      <div className="border-t border-line py-3">
        <label htmlFor="session-comment" className={LABEL}>How it went</label>
        <textarea id="session-comment" rows={2} maxLength={5000} value={comment} onChange={(e) => { setComment(e.target.value); type(s.id, { comment: e.target.value }); }} className={`${FIELD} h-auto py-2`} />
      </div>

      <details className="border-t border-line py-3 text-sm">
        <summary className="cursor-pointer text-muted hover:text-fg">Change what’s planned for this session</summary>
        <Planned key={JSON.stringify([s.targets, s.note, s.ownName])} session={s} blocks={blocks.filter((b) => !b.archived)} onSave={(data) => update(s, data)} />
        <div className="pt-3">
          {confirming ? (
            <ConfirmDelete label="What you logged in it goes too." action="Delete session" onCancel={() => setConfirming(false)} onConfirm={async () => { if (await change("The session wasn’t deleted", () => deleteTrainingSession(s.id))) onClose?.(); }} />
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="text-sm text-muted hover:text-loss">Delete session</button>
          )}
        </div>
      </details>
    </section>
  );
}

/** This session's own name, instructions and targets, apart from its workout's. */
function Planned({ session: s, blocks, onSave }: { session: Session; blocks: Block[]; onSave: (data: Parameters<Training["update"]>[1]) => Promise<unknown> }) {
  const planned = (b: Block) => {
    const t = s.targets[b.id];
    return b.type === "sets" ? String(t?.sets ?? b.sets) : t?.value == null ? "" : b.type === "time" ? clock(t.value) : String(t.value);
  };
  const [name, setName] = useState(s.name);
  const [note, setNote] = useState(s.note ?? "");
  const [targets, setTargets] = useState<Record<string, string>>(() => Object.fromEntries(blocks.map((b) => [b.id, planned(b)])));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const changed = blocks.filter((b) => targets[b.id] !== planned(b));
    onSave({
      ...(name.trim() !== s.name ? { name: name.trim() || null } : {}),
      ...(note !== (s.note ?? "") ? { note: note || null } : {}),
      ...(changed.length ? { targets: Object.fromEntries(changed.map((b) => [b.id, b.type === "sets" ? { sets: readNumber(targets[b.id]) } : { value: b.type === "time" ? readClock(targets[b.id]) : readNumber(targets[b.id]) }])) } : {}),
    });
  }
  return (
    <form onSubmit={submit} className="space-y-3 pt-3">
      <label className="block"><span className={LABEL}>Name</span><input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} /></label>
      <label className="block">
        <span className={LABEL}>What to do</span>
        <textarea rows={3} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} className={`${FIELD} h-auto py-2`} />
        <span className="block mt-1 text-xs text-muted">{"Write {easy}, {tempo}, {interval} or {goal} and your current pace fills in."}</span>
      </label>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {blocks.map((b) => (
          <label key={b.id} className="block">
            <span className={`${LABEL} truncate`}>{b.type === "sets" ? `${b.name}, sets` : `${b.name}${b.type === "number" && b.unit ? ` (${b.unit})` : ""}`}</span>
            <input value={targets[b.id] ?? ""} autoComplete="off" onChange={(e) => setTargets({ ...targets, [b.id]: e.target.value })} className={`${FIELD} tabular-nums`} />
          </label>
        ))}
      </div>
      <button type="submit" className={SECONDARY}>Save this session’s plan</button>
    </form>
  );
}
