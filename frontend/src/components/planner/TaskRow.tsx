"use client";

import { useRef } from "react";
import { Check, Pencil } from "lucide-react";
import { localISO } from "@/lib/date";
import { addDays } from "@/lib/habitStats";
import { relativeDay, Task, taskParent } from "@/lib/planner";
import { openTask } from "./NewTask";
import type { Planner } from "./usePlanner";

export function TaskCheck({ task, onToggle }: { task: Task; onToggle: (done: boolean) => void }) {
  const done = !!task.completedAt;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`Done: ${task.title}`}
      onClick={() => onToggle(!done)}
      className="shrink-0 w-6 h-6 -m-1 flex items-center justify-center group/check"
    >
      <span
        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors ${
          done ? "bg-fg border-fg text-canvas" : "border-line-strong bg-surface group-hover/check:border-fg"
        }`}
      >
        {done && <Check size={12} strokeWidth={3} aria-hidden="true" />}
      </span>
    </button>
  );
}

const MOVE = "relative underline underline-offset-4 hover:text-fg";

/** Today, tomorrow or a day from the calendar, without opening the task. */
function MoveTo({ task, today, onMove }: { task: Task; today: string; onMove: (day: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const tomorrow = addDays(today, 1);
  return (
    <>
      {task.date !== today && <button type="button" onClick={() => onMove(today)} aria-label={`Move ${task.title} to today`} className={MOVE}>Today</button>}
      {task.date !== tomorrow && <button type="button" onClick={() => onMove(tomorrow)} aria-label={`Move ${task.title} to tomorrow`} className={MOVE}>Tomorrow</button>}
      <button type="button" onClick={() => input.current?.showPicker()} aria-label={`Pick a day for ${task.title}`} className={MOVE}>
        Pick a day
        <input
          ref={input}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={task.date ?? ""}
          onChange={(e) => e.target.value && onMove(e.target.value)}
          className="absolute inset-0 opacity-0 pointer-events-none"
        />
      </button>
    </>
  );
}

/** One task in a list: tick it, open it to edit, or move it (the choices replace the day while the row is pointed at). */
export function TaskRow({ task, planner, showDate = true }: { task: Task; planner: Planner; showDate?: boolean }) {
  const today = localISO();
  const done = !!task.completedAt;
  const late = !done && !!task.date && task.date < today;
  const parent = taskParent(task);
  return (
    <li className="group flex items-start gap-3 py-2.5 border-b border-line">
      <span className="pt-0.5">
        <TaskCheck task={task} onToggle={(d) => planner.toggle(task, d)} />
      </span>
      <button type="button" onClick={() => openTask(task)} className="flex-1 min-w-0 text-left">
        <span className={`block text-sm break-words ${done ? "line-through text-faint" : "text-fg"}`}>
          {task.title}
          <Pencil size={12} className="inline ml-2 text-faint opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" aria-label="Edit" />
        </span>
        {parent && <span className="block text-xs text-muted truncate">{parent}</span>}
      </button>
      <span className={`shrink-0 text-sm ${done ? "" : "group-hover:hidden group-focus-within:hidden"} ${late ? "font-semibold text-loss" : task.urgent && !done ? "font-semibold text-fg" : "text-muted"}`}>
        {[task.urgent && !done && !late ? "Urgent" : "", showDate && task.date ? relativeDay(task.date, today) : ""].filter(Boolean).join(" · ")}
      </span>
      {!done && (
        <span className="hidden group-hover:flex group-focus-within:flex shrink-0 gap-3 text-xs leading-5 text-muted">
          <MoveTo task={task} today={today} onMove={(day) => planner.move(task, day)} />
        </span>
      )}
    </li>
  );
}
