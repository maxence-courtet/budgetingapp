"use client";

import { useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { addTrainingSession, arrangeTrainingWeek, updateTrainingWeek } from "@/lib/api";
import { localISO, plural } from "@/lib/date";
import { showDay } from "@/lib/planner";
import { blocksOf, DAYS, dateIn, isLogged, Plan, Session, volumes, workoutOf } from "@/lib/training";
import { FIELD, LABEL, PRIMARY, SECONDARY } from "@/components/planner/TaskEditor";
import { Card, CardNote } from "@/components/ui/Card";
import { Section } from "@/components/planner/Section";
import { Tick } from "@/components/planner/Tick";
import { SessionPanel } from "./SessionPanel";
import type { Training } from "./useTraining";

const LINK = "underline underline-offset-4 hover:text-fg";
/** Room for the open session beside the week; otherwise it opens under its day. */
const WIDE = "(min-width: 1024px)";
function useWide() {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(WIDE).matches,
    () => true
  );
}
const ALL = [0, 1, 2, 3, 4, 5, 6];

/** One week: its sessions by day on the left, the open one with its targets and log on the right. */
export function WeekView({ training, plan, week, onWeek, open, onOpen }: {
  training: Training; plan: Plan; week: number; onWeek: (week: number) => void; open: string | null; onOpen: (id: string | null) => void;
}) {
  const { change, update } = training;
  const today = localISO();
  const wide = useWide();
  const settings = plan.settings.weeks?.[week] ?? {};
  const sessions = plan.sessions.filter((s) => s.week === week);
  const skipped = sessions.filter((s) => !s.date);
  const free = settings.free ?? ALL;
  const session = sessions.find((s) => s.id === open) ?? null;
  const [adding, setAdding] = useState<string | null>(null);

  const totals = volumes(plan)
    .map((v) => ({ ...v, planned: v.planned[week - 1], logged: v.logged[week - 1] }))
    .filter((v) => v.planned || v.logged)
    .map((v) => `${v.planned} ${v.unit || v.name.toLowerCase()} planned${v.logged ? `, ${v.logged} done` : ""}`);
  const done = sessions.filter((s) => s.done).length;

  const hard = (date: string) => sessions.filter((s) => s.date === date && workoutOf(plan, s)?.hard);
  // Two strength days in a row are fine: they train different things.
  const strength = (s: Session) => blocksOf(plan, s).some((b) => b.type === "sets");
  const close = ALL.slice(0, 6).flatMap((d) =>
    hard(dateIn(plan, week, d)).flatMap((a) => hard(dateIn(plan, week, d + 1)).filter((b) => !(strength(a) && strength(b)) && !(a.done && b.done)).map((b) => `${a.name} and ${b.name}`))
  )[0];

  const arrange = (days: number[] | null) => change("The week wasn’t rearranged", () => arrangeTrainingWeek(plan.id, week, days));
  // Beside the week there is room for one anyway: the next one to do.
  const next = sessions.filter((s) => s.date && !s.done).sort((a, b) => a.date!.localeCompare(b.date!));
  // It stays the same one while the week is open, also once logging it has made it done.
  const [suggested, setSuggested] = useState<{ week: number; id?: string } | null>(null);
  if (suggested?.week !== week) setSuggested({ week, id: (next.find((s) => s.date! >= today) ?? next[0])?.id });
  const upcoming = sessions.find((s) => s.id === suggested?.id);
  const row = (s: Session) => (
    <SessionRow key={s.id} session={s} open={s.id === (open ?? (wide ? upcoming?.id : null))} onOpen={() => onOpen(s.id === open ? null : s.id)} onDone={(d) => update(s, { done: d })} />
  );
  const panel = session && <SessionPanel key={session.id} session={session} plan={plan} training={training} onClose={() => onOpen(null)} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-2">
        <div className="flex items-center gap-2 mr-auto">
          <button type="button" disabled={week === 1} onClick={() => onWeek(week - 1)} aria-label="Week before" className="w-8 h-8 -ml-2 flex items-center justify-center text-muted hover:text-fg disabled:opacity-30"><ChevronLeft size={18} aria-hidden="true" /></button>
          <h2 className="text-base font-semibold" aria-live="polite">Week {week}, {showDay(dateIn(plan, week, 0))} to {showDay(dateIn(plan, week, 6))}</h2>
          <button type="button" disabled={week === plan.weeks} onClick={() => onWeek(week + 1)} aria-label="Week after" className="w-8 h-8 flex items-center justify-center text-muted hover:text-fg disabled:opacity-30"><ChevronRight size={18} aria-hidden="true" /></button>
          {(settings.label || settings.light) && <span className="text-sm text-muted">{settings.label ?? "Lighter week"}</span>}
        </div>
        <fieldset className="flex flex-wrap items-center gap-1.5 text-sm">
          <legend className="sr-only">Days you can train</legend>
          <span aria-hidden="true" className="mr-1.5 text-muted max-sm:w-full">Days you can train</span>
          {DAYS.map((d, i) => (
            <button
              key={d}
              type="button"
              aria-pressed={free.includes(i)}
              onClick={() => arrange(free.includes(i) ? free.filter((x) => x !== i) : [...free, i])}
              className={`h-8 w-10 sm:w-11 rounded-md border text-xs font-medium ${free.includes(i) ? "border-line-strong text-fg hover:border-fg" : "border-transparent bg-surface-2 text-faint line-through hover:text-fg"}`}
            >
              {d}
            </button>
          ))}
          <button type="button" onClick={() => arrange(null)} className={`ml-2 text-muted ${LINK}`}>Usual days</button>
        </fieldset>
      </div>
      <p className="!mt-2 text-sm text-muted">
        {[plural(sessions.length - skipped.length, "session") + (done ? `, ${done} done` : ""), ...totals].join(" · ")}
        {close && <span className="block">{close} are on days next to each other, and both are hard. Move one if you can.</span>}
      </p>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] items-start">
        <div className="space-y-4 min-w-0">
          <Card>
            {ALL.map((d) => {
              const date = dateIn(plan, week, d);
              const list = sessions.filter((s) => s.date === date);
              const food = plan.settings.food;
              const kcal = food && food.kcal + list.reduce((n, s) => n + (workoutOf(plan, s)?.kcal ?? 0), 0);
              return (
                <section key={d} aria-label={showDay(date, { weekday: "long", day: "numeric", month: "long" })} className="group/day grid grid-cols-[4rem_minmax(0,1fr)] gap-3 border-b border-line last:border-b-0 pl-5 pr-2 py-2">
                  <div className={`pt-1.5 text-sm leading-tight ${date === today ? "font-semibold text-fg" : "text-muted"}`}>
                    {DAYS[d]} <span className="block text-xs">{date === today ? "Today" : showDay(date)}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        {list.length ? <ul>{list.map(row)}</ul> : <p className="py-1.5 text-sm text-faint">Rest</p>}
                      </div>
                      <button type="button" onClick={() => setAdding(adding === date ? null : date)} aria-expanded={adding === date} aria-label={`Add a session on ${showDay(date, { weekday: "long" })}`} className="w-8 h-8 shrink-0 flex items-center justify-center text-faint sm:opacity-0 group-hover/day:opacity-100 focus:opacity-100 hover:text-fg">
                        <Plus size={16} aria-hidden="true" />
                      </button>
                    </div>
                    {adding === date && <AddSession plan={plan} date={date} training={training} onDone={(id) => { setAdding(null); if (id) onOpen(id); }} />}
                    {!!kcal && <p className="px-2 pb-1 text-xs text-muted">{kcal.toLocaleString("en-US")} kcal{food!.protein ? `, ${food!.protein} g protein` : ""}</p>}
                    {!wide && session && list.includes(session) && <div className="mt-2">{panel}</div>}
                  </div>
                </section>
              );
            })}
          </Card>
          {skipped.length > 0 && (
            <Section title="Not this week" side="Open one to give it a day">
              <ul className="pt-1">{skipped.map(row)}</ul>
              {!wide && session && !session.date && <div className="mt-2">{panel}</div>}
            </Section>
          )}
          <WeekNotes key={week} week={week} settings={settings} onSave={(data) => change("The week wasn’t changed", () => updateTrainingWeek(plan.id, week, data))} />
        </div>
        {wide && (
          <div className="sticky top-6 min-w-0">
            {panel ?? (upcoming ? <SessionPanel key={upcoming.id} session={upcoming} plan={plan} training={training} /> : <Card><CardNote title="No session open">Pick one to see what you did.</CardNote></Card>)}
          </div>
        )}
      </div>
    </div>
  );
}

function SessionRow({ session: s, open, onOpen, onDone }: { session: Session; open: boolean; onOpen: () => void; onDone: (done: boolean) => void }) {
  const missed = !s.done && !!s.date && s.date < localISO();
  return (
    <li className="flex items-start gap-2">
      <span className="pt-2"><Tick done={s.done} name={s.name} onToggle={onDone} /></span>
      <button type="button" onClick={onOpen} aria-expanded={open} className={`flex-1 min-w-0 flex items-baseline gap-3 rounded-md px-2 py-1.5 text-left text-[15px] ${open ? "bg-surface-2" : "hover:bg-surface-2"}`}>
        <span className={`font-medium break-words ${s.done ? "text-muted" : "text-fg"}`}>{s.name}</span>
        <span className="text-sm text-muted">{s.summary}</span>
        <span className="ml-auto shrink-0 text-xs text-muted">{s.done ? (isLogged(s) ? "Logged" : "Done") : missed ? "Not done" : ""}</span>
      </button>
    </li>
  );
}

/** A session of one of the plan's workouts, or something on its own under any name. */
function AddSession({ plan, date, training, onDone }: { plan: Plan; date: string; training: Training; onDone: (id: string | null) => void }) {
  const workouts = plan.workouts.filter((w) => !w.archived);
  const [what, setWhat] = useState("");
  const [name, setName] = useState("");
  const other = what === "";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const added = await training.change("The session wasn’t added", () => addTrainingSession(plan.id, other ? { date, name } : { date, workoutId: what }));
    if (added) onDone(added.added);
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2 px-2 py-2">
      <label className="flex-1 min-w-32">
        <span className={LABEL}>Session</span>
        <select autoFocus value={what} onChange={(e) => setWhat(e.target.value)} className={FIELD}>
          <option value="">Something else</option>
          {workouts.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </label>
      {other && (
        <label className="flex-1 min-w-32">
          <span className={LABEL}>Name</span>
          <input required maxLength={80} placeholder="Padel" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
        </label>
      )}
      <button type="submit" disabled={other && !name.trim()} className={PRIMARY}>Add session</button>
      <button type="button" onClick={() => onDone(null)} className={SECONDARY}>Cancel</button>
    </form>
  );
}

function WeekNotes({ week, settings, onSave }: { week: number; settings: { label?: string; light?: boolean; note?: string }; onSave: (data: { label?: string; light?: boolean; note?: string }) => void }) {
  const [note, setNote] = useState(settings.note ?? "");
  const [label, setLabel] = useState(settings.label ?? "");
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="week-note" className={LABEL}>Notes for week {week}</label>
        <textarea id="week-note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (settings.note ?? "") && onSave({ note })} className={`${FIELD} h-auto py-2`} />
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={!!settings.light} onChange={(e) => onSave({ light: e.target.checked })} className="w-4 h-4 accent-[var(--fg)]" />
          Lighter week
        </label>
        <label className="flex items-center gap-2">
          <span className="text-muted">Label</span>
          <input maxLength={40} placeholder="Race week" value={label} onChange={(e) => setLabel(e.target.value)} onBlur={() => label !== (settings.label ?? "") && onSave({ label })} className={`${FIELD} !h-8 !w-40`} />
        </label>
      </div>
      <p className="text-xs text-muted">A lighter week has about a third fewer sets, and no weight goes up.</p>
    </div>
  );
}
