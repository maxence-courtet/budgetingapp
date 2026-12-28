import { BadRequest, num, oneOf, text } from "./validate";

/**
 * The training log. A plan has workouts; a workout is a list of blocks, and a block is one thing to do and log: an
 * exercise in sets, a number (distance, heart rate, laps…) or a time. Everything the app shows about a session (its
 * targets, summary, estimated maximum) is worked out here, so every page says the same.
 */
const DAY = 86_400_000;

export interface SetsBlock {
  id: string;
  type: "sets";
  name: string;
  sets: number;
  /** The rep range: reps go up at the same weight to `max`, then the weight goes up a step and they restart at `min`. */
  min: number;
  max: number;
  repStep: number;
  weightStep: number;
  /** The weight to begin with; null = the first one logged. */
  start: number | null;
  /** The logged weight is on top of body weight (pull-ups, dips). */
  bodyweight: boolean;
  hint: string | null;
}
export interface NumberBlock {
  id: string;
  type: "number";
  name: string;
  unit: string | null;
  target: number | null;
  /** Added to the target each week. */
  step: number | null;
  /** Adds up over a week (distance does, heart rate doesn't). */
  total: boolean;
}
export interface TimeBlock {
  id: string;
  type: "time";
  name: string;
  /** Seconds. */
  target: number | null;
}
/** `archived`: taken out of the workout, but older sessions were logged with it. */
export type Block = (SetsBlock | NumberBlock | TimeBlock) & { archived?: boolean };

export interface Logged {
  kg?: number | null;
  reps?: number[];
  value?: number | null;
}
export interface Target {
  sets?: number;
  reps?: number;
  kg?: number | null;
  value?: number | null;
}
export interface PlanSettings {
  /** By week number. A light week has about a third fewer sets, and nothing goes up. */
  weeks?: Record<string, { label?: string; light?: boolean; note?: string; free?: number[] }>;
  /** A hard run that sets the paces, and the race pace aimed for in seconds per km. */
  pace?: { km: number; seconds: number; goal: number | null } | null;
  /** Food on a day without training. */
  food?: { kcal: number; protein: number | null } | null;
}

// ─── Reading what is sent ────────────────────────────────────────────────────

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export function int(v: unknown, field: string, min: number, max: number): number {
  const n = Math.round(num(v, field, { min })!);
  if (n > max) throw new BadRequest(`${field} must be at most ${max}`);
  return n;
}
/** A number of 0 or more, or null when blank. */
const amount = (v: unknown, field: string) => {
  const n = num(v, field, { optional: true, min: 0 });
  if (n !== null && n > 1_000_000) throw new BadRequest(`${field} is too large`);
  return n;
};

export function readBlocks(v: unknown): Block[] {
  if (!Array.isArray(v)) throw new BadRequest("blocks must be a list");
  if (v.length > 30) throw new BadRequest("A workout can have at most 30 parts");
  const ids = new Set<string>();
  return v.map((raw, i) => {
    const b = obj(raw);
    let id = String(b.id ?? "").trim().slice(0, 60);
    if (!/^[\w-]+$/.test(id) || id === "__proto__" || ids.has(id)) id = crypto.randomUUID();
    ids.add(id);
    const type = oneOf(b.type, "type", ["sets", "number", "time"] as const)!;
    const name = text(b.name, `The name of part ${i + 1}`, { max: 80 })!;
    if (type === "time") return { id, type, name, target: amount(b.target, `${name}: target`) };
    if (type === "number") {
      return {
        id, type, name,
        unit: text(b.unit, `${name}: unit`, { optional: true, max: 20 }),
        target: amount(b.target, `${name}: target`),
        step: num(b.step, `${name}: change each week`, { optional: true }),
        total: b.total === true,
      };
    }
    const min = int(b.min ?? 8, `${name}: lowest reps`, 1, 200);
    return {
      id, type, name,
      sets: int(b.sets ?? 3, `${name}: sets`, 1, 12),
      min,
      max: Math.max(min, int(b.max ?? min, `${name}: highest reps`, 1, 200)),
      repStep: int(b.repStep ?? 1, `${name}: reps added`, 1, 20),
      weightStep: amount(b.weightStep, `${name}: weight added`) ?? 2.5,
      start: amount(b.start, `${name}: starting weight`),
      bodyweight: b.bodyweight === true,
      hint: text(b.hint, `${name}: note`, { optional: true, max: 200 }),
    };
  });
}

/** What was logged, for the blocks the session has. Empty entries are left out. */
export function readLog(v: unknown, blocks: Block[]): Record<string, Logged> {
  const given = obj(v);
  const log: Record<string, Logged> = {};
  for (const b of blocks) {
    const l = obj(given[b.id]);
    if (b.type === "sets") {
      const reps = (Array.isArray(l.reps) ? l.reps : []).slice(0, 12).map((r) => Math.round(amount(r, `${b.name}: reps`) ?? 0));
      const kg = amount(l.kg, `${b.name}: weight`);
      if (kg !== null || reps.some((r) => r > 0)) log[b.id] = { kg, reps };
    } else {
      const value = amount(l.value, b.name);
      if (value !== null) log[b.id] = { value };
    }
  }
  return log;
}

export function readTargets(v: unknown, blocks: Block[]): Record<string, Target> {
  const given = obj(v);
  const targets: Record<string, Target> = {};
  for (const b of blocks) {
    const t = obj(given[b.id]);
    if (b.type === "sets") {
      if (t.sets !== undefined && t.sets !== null) targets[b.id] = { sets: int(t.sets, `${b.name}: sets`, 1, 12) };
    } else {
      const value = amount(t.value, b.name);
      if (value !== null) targets[b.id] = { value };
    }
  }
  return targets;
}

export const readDays = (v: unknown): number[] => {
  if (!Array.isArray(v)) throw new BadRequest("days must be a list of days, 0 = Monday");
  return [...new Set(v.map((d) => int(d, "day", 0, 6)))].sort((a, b) => a - b);
};

export function readSettings(v: unknown, weeks: number): PlanSettings {
  const s = obj(v);
  const settings: PlanSettings = {};
  const byWeek: NonNullable<PlanSettings["weeks"]> = {};
  for (const [k, raw] of Object.entries(obj(s.weeks))) {
    const w = Number(k);
    if (!Number.isInteger(w) || w < 1 || w > weeks) continue;
    const g = obj(raw);
    const label = text(g.label, "Week label", { optional: true, max: 40 });
    const note = text(g.note, "Week note", { optional: true, max: 2000 });
    const free = g.free === undefined || g.free === null ? null : readDays(g.free);
    const week = { ...(label ? { label } : {}), ...(g.light === true ? { light: true } : {}), ...(note ? { note } : {}), ...(free ? { free } : {}) };
    if (Object.keys(week).length) byWeek[w] = week;
  }
  if (Object.keys(byWeek).length) settings.weeks = byWeek;
  if (s.pace) {
    const p = obj(s.pace);
    const km = num(p.km, "Distance", { min: 1 })!;
    const seconds = num(p.seconds, "Time", { positive: true })!;
    if (seconds / km < 120 || seconds / km > 900) throw new BadRequest("That time and distance don't make a running pace. Write the time as 41:41.");
    settings.pace = { km, seconds, goal: num(p.goal, "Goal pace", { optional: true, positive: true }) };
  }
  if (s.food) {
    const f = obj(s.food);
    settings.food = { kcal: int(f.kcal, "Calories", 0, 20_000), protein: amount(f.protein, "Protein") };
  }
  return settings;
}

// ─── Working out what to show ────────────────────────────────────────────────

export const dayOf = (d: Date) => d.toISOString().slice(0, 10);
export const dateIn = (start: Date, week: number, day: number) => new Date(start.getTime() + ((week - 1) * 7 + day) * DAY);
export const weekOf = (start: Date, date: Date) => Math.floor((date.getTime() - start.getTime()) / DAY / 7) + 1;
export const mondayOf = (d: Date) => new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
const round = (n: number, step = 0.01) => Math.round(Math.round(n / step) * step * 100) / 100;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
/** What a run of `km` in `seconds` predicts for another distance (Riegel). */
const predict = (km: number, seconds: number, to: number) => seconds * (to / km) ** 1.06;

/** Paces per km from one hard run: easy, tempo, interval, and the goal pace. */
export function paces(pace: PlanSettings["pace"]): Record<"easy" | "tempo" | "interval" | "goal", string> | null {
  if (!pace) return null;
  const five = predict(pace.km, pace.seconds, 5) / 5;
  const ten = predict(pace.km, pace.seconds, 10) / 10;
  const show = (s: number) => clock(Math.round(s / 5) * 5);
  return {
    easy: `${show(ten + 53)}–${show(ten + 83)}`,
    tempo: `${show(ten - 2)}–${show(ten + 8)}`,
    interval: `${show(five - 6)}–${show(five + 3)}`,
    goal: pace.goal ? clock(Math.round(pace.goal)) : show(ten),
  };
}
/** {easy}, {tempo}, {interval} and {goal} in a session's note become the plan's paces. */
const withPaces = (note: string, p: ReturnType<typeof paces>) =>
  note.replace(/\{(easy|tempo|interval|goal)\}/g, (_, k: "easy" | "tempo" | "interval" | "goal") => (p ? p[k] : k === "goal" ? "goal pace" : `${k} pace`));

interface WorkoutRow { id: string; name: string; hard: boolean; days: number[]; blocks: unknown; kcal: number | null; archivedAt: Date | null; position: number }
interface SessionRow {
  id: string; week: number; date: Date | null; name: string | null; note: string | null; blocks: unknown; targets: unknown; log: unknown;
  comment: string | null; doneAt: Date | null; workoutId: string | null;
}
interface PlanRow { id: string; title: string; startDate: Date; weeks: number; status: string; settings: unknown; goalId: string | null }

export const blocksOf = (s: { blocks: unknown }, w?: { blocks: unknown } | null) => ((w ? w.blocks : s.blocks) ?? []) as Block[];
const repsOf = (l?: Logged) => (l?.reps ?? []).filter((r) => r > 0);
export const hasLog = (log: unknown) => Object.values((log ?? {}) as Record<string, Logged>).some((l) => repsOf(l).length > 0 || l.value != null);

/** Earliest first; skipped sessions at the end of their week. */
export const inOrder = <T extends { week: number; date: Date | null }>(list: T[]) =>
  [...list].sort((a, b) => a.week - b.week || (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity) || 0);

/**
 * The targets of one exercise, session by session. Reach the top of the range in every set and the weight goes up;
 * miss the bottom and it stays; miss it twice in a row and it drops about 5%. Sessions still ahead assume the ones
 * before them go to plan. `weights` gives body weight on a day, for exercises done on top of it.
 */
function progression(block: SetsBlock, sessions: SessionRow[], light: (week: number) => boolean, today: string, weightOn: (day: string) => number | null) {
  const result = new Map<string, { target: Target & { last: { week: number; kg: number | null; reps: number[] } | null }; best: number | null }>();
  let kg = block.start;
  let reps = block.min;
  let missed = 0;
  let last: { week: number; kg: number | null; reps: number[] } | null = null;
  for (const s of sessions) {
    const easy = light(s.week);
    const sets = ((s.targets ?? {}) as Record<string, Target>)[block.id]?.sets ?? (easy ? Math.max(1, Math.round(block.sets * 0.65)) : block.sets);
    const log = ((s.log ?? {}) as Record<string, Logged>)[block.id];
    const done = repsOf(log);
    const extra = block.bodyweight ? (s.date ? weightOn(dayOf(s.date)) : null) : 0;
    const best = done.length && log?.kg != null && extra !== null ? round((log.kg + extra) * (1 + Math.max(...done) / 30), 0.1) : null;
    result.set(s.id, { target: { sets, reps: easy ? block.min : reps, kg: kg === null ? null : round(kg), last }, best });
    if (done.length) {
      last = { week: s.week, kg: log?.kg ?? null, reps: done };
      if (easy) continue;
      if (log?.kg != null) kg = log.kg;
      const lowest = Math.min(...done);
      const full = done.length >= sets;
      if (lowest >= block.max && full) {
        if (kg !== null) kg += block.weightStep;
        reps = block.min;
        missed = 0;
      } else if (lowest >= block.min) {
        reps = Math.min(block.max, full ? lowest + block.repStep : lowest);
        missed = 0;
      } else {
        reps = block.min;
        if (++missed > 1 && kg) {
          kg = Math.max(0, Math.min(kg - block.weightStep, block.weightStep ? round(kg * 0.95, block.weightStep) : kg * 0.95));
          missed = 0;
        }
      }
    } else if (!easy && s.date && dayOf(s.date) >= today) {
      if (reps >= block.max) {
        if (kg !== null) kg += block.weightStep;
        reps = block.min;
      } else reps = Math.min(block.max, reps + block.repStep);
    }
  }
  return result;
}

/** A plan as the app shows it. `weights`: the user's body weights, earliest first. */
export function describe(plan: PlanRow, workouts: WorkoutRow[], rows: SessionRow[], weights: { date: Date; value: number }[], today: string) {
  const settings = (plan.settings ?? {}) as PlanSettings;
  const light = (week: number) => !!settings.weeks?.[week]?.light;
  const pace = paces(settings.pace);
  const weightOn = (day: string) => {
    const before = weights.filter((w) => dayOf(w.date) <= day);
    return before[before.length - 1]?.value ?? weights[0]?.value ?? null;
  };
  const sessions = inOrder(rows);
  const byWorkout = new Map(workouts.map((w) => [w.id, w]));
  const figures = new Map<string, Record<string, ReturnType<typeof progression> extends Map<string, infer V> ? V : never>>();
  for (const w of workouts) {
    const mine = sessions.filter((s) => s.workoutId === w.id);
    for (const b of blocksOf(w)) {
      if (b.type !== "sets") continue;
      for (const [id, f] of progression(b, mine, light, today, weightOn)) figures.set(id, { ...figures.get(id), [b.id]: f });
    }
  }
  return {
    id: plan.id,
    title: plan.title,
    startDate: dayOf(plan.startDate),
    weeks: plan.weeks,
    status: plan.status,
    goalId: plan.goalId,
    settings,
    paces: pace,
    workouts: [...workouts].sort((a, b) => a.position - b.position).map((w) => ({
      id: w.id, name: w.name, hard: w.hard, days: w.days, kcal: w.kcal, blocks: w.blocks as Block[], archived: !!w.archivedAt,
    })),
    sessions: sessions.map((s) => {
      const workout = s.workoutId ? byWorkout.get(s.workoutId) : undefined;
      const own = (s.targets ?? {}) as Record<string, Target>;
      const log = (s.log ?? {}) as Record<string, Logged>;
      const all = blocksOf(s, workout);
      const blocks = all.filter((b) => !b.archived || log[b.id]);
      const targets: Record<string, Target> = {};
      const best: Record<string, number> = {};
      for (const b of blocks) {
        if (b.type === "sets") {
          const f = figures.get(s.id)?.[b.id];
          targets[b.id] = f?.target ?? { sets: own[b.id]?.sets ?? b.sets, reps: b.min, kg: b.start };
          if (f?.best) best[b.id] = f.best;
        } else {
          const usual = b.target === null ? null : b.type === "number" && b.step ? Math.max(0, round(b.target + b.step * (s.week - 1), 0.1)) : b.target;
          targets[b.id] = { value: own[b.id]?.value ?? usual };
        }
      }
      return {
        id: s.id,
        week: s.week,
        date: s.date ? dayOf(s.date) : null,
        workoutId: s.workoutId,
        name: s.name ?? workout?.name ?? "Session",
        ownName: s.name,
        note: s.note,
        text: s.note ? withPaces(s.note, pace) : "",
        summary: summary(blocks.filter((b) => !b.archived), targets),
        blocks: s.workoutId ? null : (s.blocks as Block[] | null),
        targets,
        best,
        log,
        comment: s.comment,
        done: !!s.doneAt,
      };
    }),
  };
}

/** "20 sets", "10 km", "45 min": what a session asks for, in a few words. */
export function summary(blocks: Block[], targets: Record<string, Target>): string {
  const sets = blocks.reduce((n, b) => n + (b.type === "sets" ? targets[b.id]?.sets ?? 0 : 0), 0);
  const parts = sets ? [`${sets} ${sets === 1 ? "set" : "sets"}`] : [];
  for (const b of blocks) {
    const value = b.type === "sets" ? null : targets[b.id]?.value;
    if (value == null) continue;
    if (b.type === "time") parts.push(value >= 60 ? `${Math.round(value / 60)} min` : `${value} s`);
    else if (b.type === "number" && b.total) parts.push(`${value} ${b.unit ?? b.name.toLowerCase()}`);
  }
  return parts.join(", ");
}

// ─── Fitting a week into the days that are free ──────────────────────────────

export interface Placeable {
  id: string;
  /** 0 = Monday; null = no day. */
  day: number | null;
  usual: number;
  hard: boolean;
  /** Has exercises in sets. Two of these, or two without, don't share a day. */
  strength: boolean;
  /** Stays where it is: done, or in the past. */
  fixed: boolean;
}

/** The best day for each session: near its usual one, hard ones apart, and one kind a day. One that can't fit gets none. */
export function arrange(list: Placeable[], free: number[]): Map<string, number | null> {
  const fixed = list.filter((s) => s.fixed);
  const loose = list.filter((s) => !s.fixed).sort((a, b) => Number(b.hard) - Number(a.hard) || a.usual - b.usual);
  const pair = (a: Placeable, b: Placeable, x: number, y: number) => {
    if (x === y) return a.strength === b.strength ? 1000 : 8 + (a.hard && b.hard ? 14 : 0);
    if (Math.abs(x - y) !== 1) return 0;
    if (a.strength && b.strength) return 2;
    return a.hard && b.hard ? 30 : 0;
  };
  let best = Infinity;
  let answer = new Map<string, number | null>();
  const chosen: { s: Placeable; day: number | null }[] = fixed.map((s) => ({ s, day: s.day }));
  let steps = 0;
  const go = (i: number, cost: number) => {
    if (cost >= best || steps++ > 400_000) return;
    if (i === loose.length) {
      best = cost;
      answer = new Map(chosen.map((c) => [c.s.id, c.day]));
      return;
    }
    const s = loose[i];
    const near = [...free].sort((a, b) => Math.abs(a - s.usual) - Math.abs(b - s.usual));
    for (const day of [...near, null]) {
      let c = day === null ? (s.hard ? 60 : 30) : Math.abs(day - s.usual) * 0.9;
      if (day !== null) for (const o of chosen) if (o.day !== null) c += pair(s, o.s, day, o.day);
      chosen.push({ s, day });
      go(i + 1, cost + c);
      chosen.pop();
    }
  };
  go(0, 0);
  return answer;
}
