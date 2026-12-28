import { localISO } from "@/lib/date";
import { addDays } from "@/lib/habitStats";

export interface Task {
  id: string;
  title: string;
  note: string | null;
  /** The planned day, YYYY-MM-DD. */
  date: string | null;
  urgent: boolean;
  completedAt: string | null;
  goalId: string | null;
  goal: { id: string; title: string } | null;
  projectId: string | null;
  project: { id: string; name: string } | null;
}

export type TaskInput = Partial<Pick<Task, "title" | "note" | "date" | "urgent" | "goalId" | "projectId">>;

export interface PlannerGoal {
  id: string;
  title: string;
  deadline: string | null;
  areaId: string | null;
  targetValue: number | null;
  currentValue: number | null;
  unit: string | null;
  startValue: number | null;
  createdAt: string;
  tasksDone: number;
  tasksTotal: number;
  /** Tasks planned for a day before today, done or not. */
  tasksDue: number;
  /** 0 to 1, or null when there is no target and no task yet. */
  progress: number | null;
}

export interface Area {
  id: string;
  name: string;
  currentState: string | null;
  idealState: string | null;
}

export type ProjectStatus = "NOW" | "NEXT" | "LATER" | "DONE";
export const PROJECT_STATUSES: { id: ProjectStatus; label: string }[] = [
  { id: "NOW", label: "Now" },
  { id: "NEXT", label: "Next" },
  { id: "LATER", label: "Later" },
  { id: "DONE", label: "Done" },
];

export interface Project {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  areaId: string | null;
  tasksDone: number;
  tasksTotal: number;
}

/** Parse YYYY-MM-DD as local noon, so no timezone or clock change moves it to another day. */
const at = (iso: string) => new Date(`${iso}T12:00:00`);

export function showDay(iso: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }): string {
  return at(iso).toLocaleDateString("en-GB", options);
}

/** Monday of the week `iso` is in. */
export function mondayOf(iso: string): string {
  return addDays(iso, -((at(iso).getDay() + 6) % 7));
}

/** "Today", "Yesterday", "Thursday" within a week ahead, otherwise "14 Mar" (with the year when it isn't this one). */
export function relativeDay(iso: string, today: string = localISO()): string {
  if (iso === today) return "Today";
  if (iso === addDays(today, 1)) return "Tomorrow";
  if (iso === addDays(today, -1)) return "Yesterday";
  if (iso > today && iso < addDays(today, 7)) return showDay(iso, { weekday: "long" });
  return showDay(iso, { day: "numeric", month: "short", ...(iso.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
}

/** Goals keep one colour everywhere: by the order they were created. Tasks without a goal are grey. */
const GOAL_COLOURS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export function goalColour(goals: PlannerGoal[], goalId: string | null): string {
  const i = goals.findIndex((g) => g.id === goalId);
  return i < 0 ? "color-mix(in oklab, var(--faint) 60%, var(--bg))" : GOAL_COLOURS[i % GOAL_COLOURS.length];
}

/** Not sorted yet: no day, goal or project. */
export const isInbox = (t: Task) => !t.date && !t.goalId && !t.projectId;

/** What a task belongs to, for its second line. */
export const taskParent = (t: Task) => t.goal?.title ?? t.project?.name ?? "";
