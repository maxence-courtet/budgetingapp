import { addDays } from "@/lib/habitStats";

/** The training log, as backend/src/services/training.ts works it out. Targets and summaries come from there. */
export type Block =
  | { id: string; type: "sets"; name: string; sets: number; min: number; max: number; repStep: number; weightStep: number; start: number | null; bodyweight: boolean; hint: string | null; archived?: boolean }
  | { id: string; type: "number"; name: string; unit: string | null; target: number | null; step: number | null; total: boolean; archived?: boolean }
  | { id: string; type: "time"; name: string; target: number | null; archived?: boolean };
export type SetsBlock = Extract<Block, { type: "sets" }>;

export interface Workout {
  id: string;
  name: string;
  hard: boolean;
  /** Usual days, 0 = Monday. */
  days: number[];
  kcal: number | null;
  blocks: Block[];
  archived: boolean;
}
export type WorkoutInput = Pick<Workout, "name" | "hard" | "days" | "kcal" | "blocks">;

export interface Logged { kg?: number | null; reps?: number[]; value?: number | null }
export type Log = Record<string, Logged>;
export interface Target { sets?: number; reps?: number; kg?: number | null; value?: number | null; last?: { week: number; kg: number | null; reps: number[] } | null }

export interface Session {
  id: string;
  week: number;
  /** null = skipped that week. */
  date: string | null;
  workoutId: string | null;
  name: string;
  ownName: string | null;
  /** What to do as it was written, and with the plan's paces filled in. */
  note: string | null;
  text: string;
  summary: string;
  blocks: Block[] | null;
  targets: Record<string, Target>;
  /** Estimated one-rep maximum, by exercise. */
  best: Record<string, number>;
  log: Log;
  comment: string | null;
  done: boolean;
}
export interface SessionInput {
  date?: string | null;
  name?: string | null;
  note?: string | null;
  comment?: string | null;
  targets?: Record<string, { sets?: number | null; value?: number | null }>;
  log?: Log;
  done?: boolean;
}

export interface WeekSettings { label?: string; light?: boolean; note?: string; free?: number[] }
export interface PlanSettings {
  weeks?: Record<string, WeekSettings>;
  pace?: { km: number; seconds: number; goal: number | null } | null;
  food?: { kcal: number; protein: number | null } | null;
}
export interface PlanSummary { id: string; title: string; startDate: string; weeks: number; status: "ACTIVE" | "DONE" }
export interface Plan extends PlanSummary {
  goalId: string | null;
  settings: PlanSettings;
  paces: { easy: string; tempo: string; interval: string; goal: string } | null;
  workouts: Workout[];
  sessions: Session[];
}
export interface NewPlan {
  title: string;
  startDate: string;
  weeks: number;
  settings?: PlanSettings;
  workouts: (Omit<WorkoutInput, "blocks" | "kcal"> & { blocks: Partial<Block>[]; kcal?: number })[];
}
/** A session as the planner's own pages show it. */
export interface PlannedSession { id: string; planId: string; date: string; name: string; summary: string; done: boolean }

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const dateIn = (plan: PlanSummary, week: number, day: number) => addDays(plan.startDate, (week - 1) * 7 + day);

/** The plan's week `today` is in, or its first or last one. */
export function currentWeek(plan: PlanSummary, today: string): number {
  let week = 1;
  while (week < plan.weeks && dateIn(plan, week + 1, 0) <= today) week++;
  return week;
}

const hasEntry = (l?: Logged) => !!l && (l.value != null || (l.reps ?? []).some((r) => r > 0));
export const workoutOf = (plan: Plan, s: Session) => plan.workouts.find((w) => w.id === s.workoutId);
/** What the session logs: parts since taken out of the workout show only where something was logged. */
export const blocksOf = (plan: Plan, s: Session): Block[] =>
  (workoutOf(plan, s)?.blocks ?? s.blocks ?? []).filter((b) => !b.archived || hasEntry(s.log[b.id]));
export const isLogged = (s: Session) => Object.values(s.log).some(hasEntry);

/** 2501 → "41:41"; an hour or more → "1:05:00". */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Seconds from "41:41", "1:05:00" or a plain "45" (minutes); null when it isn't a time. "1:58" next to 21 km can only be
 * hours and minutes, so a pace nobody runs is read that way.
 */
export function readClock(text: string, km?: number | null): number | null {
  const parts = text.trim().split(/[:.h]/).map((p) => (/^\d+$/.test(p.trim()) ? Number(p) : NaN));
  if (!text.trim() || parts.length > 3 || parts.some(Number.isNaN)) return null;
  if (parts.length === 1) return parts[0] * 60;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  const seconds = parts[0] * 60 + parts[1];
  return km && seconds / km < 120 ? seconds * 60 : seconds;
}

/** A number typed with a dot or a comma; null when it is blank or not a number of 0 or more. */
export function readNumber(text: string): number | null {
  const n = text.trim() ? Number(text.trim().replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The distance and time in a log, when the session has both. */
export function run(blocks: Block[], log: Log): { km: number; seconds: number } | null {
  const distance = blocks.find((b) => b.type === "number" && b.unit?.toLowerCase() === "km");
  const time = blocks.find((b) => b.type === "time");
  const km = distance && log[distance.id]?.value;
  const seconds = time && log[time.id]?.value;
  return km && seconds ? { km, seconds } : null;
}

const distanceIn = (plan: Plan, s: Session, from: "log" | "targets") => {
  const b = blocksOf(plan, s).find((x) => x.type === "number" && x.unit?.toLowerCase() === "km");
  return (b && s[from][b.id]?.value) || 0;
};

/**
 * When a session is over 10% longer than anything logged in the 30 days before it: that longest distance, and a safer
 * one to plan instead. Nothing before the first logged distance.
 */
export function tooFar(plan: Plan, s: Session): { longest: number; instead: number } | null {
  const km = distanceIn(plan, s, "targets");
  if (!s.date || !km || s.done) return null;
  const from = addDays(s.date, -30);
  const longest = Math.max(0, ...plan.sessions.filter((o) => o.date && o.date >= from && o.date < s.date!).map((o) => distanceIn(plan, o, "log")));
  return longest && km > longest * 1.1 + 0.25 ? { longest, instead: Math.floor(longest * 2.2) / 2 } : null;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The things that add up over a week (distance, for one), over the whole plan: planned and logged for each week. */
export function volumes(plan: Plan) {
  const found = new Map<string, { name: string; unit: string; planned: number[]; logged: number[] }>();
  for (const s of plan.sessions) {
    for (const b of blocksOf(plan, s)) {
      if (b.type !== "number" || !b.total) continue;
      const key = `${b.name}|${b.unit ?? ""}`.toLowerCase();
      const v = found.get(key) ?? { name: b.name, unit: b.unit ?? "", planned: Array(plan.weeks).fill(0), logged: Array(plan.weeks).fill(0) };
      if (s.date && !b.archived) v.planned[s.week - 1] = round(v.planned[s.week - 1] + (s.targets[b.id]?.value ?? 0));
      v.logged[s.week - 1] = round(v.logged[s.week - 1] + (s.log[b.id]?.value ?? 0));
      found.set(key, v);
    }
  }
  return [...found.values()];
}

/** Sessions planned and done in each week. */
export function sessionCounts(plan: Plan) {
  const planned: number[] = Array(plan.weeks).fill(0);
  const logged: number[] = Array(plan.weeks).fill(0);
  for (const s of plan.sessions) {
    if (s.date) planned[s.week - 1]++;
    if (s.done) logged[s.week - 1]++;
  }
  return { name: "Sessions", unit: "", planned, logged };
}

/** What was logged for one part, in short: "60 kg, 8, 8, 7" or "10.2 km". */
export function showLogged(b: Block, l?: Logged): string {
  if (!hasEntry(l)) return "";
  if (b.type === "sets") return `${l!.kg == null ? "" : !b.bodyweight ? `${l!.kg} kg, ` : l!.kg ? `body weight + ${l!.kg} kg, ` : "body weight, "}${(l!.reps ?? []).filter((r) => r > 0).join(", ")}`;
  if (b.type === "time") return clock(l!.value!);
  return `${l!.value}${b.unit ? ` ${b.unit}` : ""}`;
}

/** Every logged part on its own line, for a spreadsheet. */
export function toCsv(plan: Plan): string {
  const cell = (v: unknown) => {
    const text = String(v ?? "");
    // A cell that starts like a formula would run as one.
    return `"${(/^[=+\-@]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text).replace(/"/g, '""')}"`;
  };
  const lines = [["date", "week", "session", "part", "kg", "reps", "value", "unit", "notes"]];
  for (const s of plan.sessions) {
    for (const b of blocksOf(plan, s)) {
      const l = s.log[b.id];
      if (!hasEntry(l)) continue;
      const time = b.type === "time";
      lines.push([s.date ?? "", String(s.week), s.name, b.name, String(l.kg ?? ""), (l.reps ?? []).filter((r) => r > 0).join(" "), l.value == null ? "" : time ? clock(l.value) : String(l.value), b.type === "number" ? b.unit ?? "" : "", s.comment ?? ""]);
    }
  }
  return lines.map((l) => l.map(cell).join(",")).join("\n");
}

// ─── Starting points for a new plan ──────────────────────────────────────────

const lift = (name: string, sets: number, min: number, max: number, extra: Partial<SetsBlock> = {}): Partial<Block> => ({ type: "sets", name, sets, min, max, repStep: 1, weightStep: 2.5, ...extra });
const RUN: Partial<Block>[] = [
  { type: "time", name: "Time" },
  { type: "number", name: "Average heart rate", unit: "bpm" },
  { type: "number", name: "Effort", unit: "of 10" },
];
const distance = (target: number, step: number): Partial<Block> => ({ type: "number", name: "Distance", unit: "km", target, step, total: true });

const STRENGTH: NewPlan["workouts"] = [
  { name: "Push", hard: false, days: [0], blocks: [lift("Bench press", 4, 5, 8), lift("Shoulder press", 3, 6, 10), lift("Lateral raise", 3, 12, 20, { weightStep: 1, repStep: 2 }), lift("Triceps pushdown", 3, 10, 15)] },
  { name: "Pull", hard: false, days: [2], blocks: [lift("Pull-up", 4, 5, 8, { bodyweight: true, start: 0 }), lift("Barbell row", 4, 6, 10), lift("Face pull", 3, 12, 20), lift("Curl", 3, 8, 12)] },
  { name: "Legs", hard: true, days: [4], blocks: [lift("Squat", 4, 4, 6), lift("Romanian deadlift", 3, 6, 8), lift("Leg curl", 3, 10, 15), lift("Calf raise", 4, 8, 15)] },
];
const RUNS: NewPlan["workouts"] = [
  { name: "Easy run", hard: false, days: [1], blocks: [distance(5, 0), ...RUN] },
  { name: "Faster run", hard: true, days: [3], blocks: [distance(5, 0.2), ...RUN] },
  { name: "Long run", hard: true, days: [6], blocks: [distance(8, 0.5), ...RUN] },
];
export const STARTS: { id: string; label: string; workouts: NewPlan["workouts"] }[] = [
  { id: "both", label: "Strength and running", workouts: [...STRENGTH, ...RUNS] },
  { id: "strength", label: "Strength, three days a week", workouts: STRENGTH },
  { id: "run", label: "Running, three days a week", workouts: RUNS },
  { id: "empty", label: "Empty, I add my own workouts", workouts: [] },
];
