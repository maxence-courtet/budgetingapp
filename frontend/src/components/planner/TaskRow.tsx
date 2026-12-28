"use client";

import { useRef } from "react";
import { Pencil } from "lucide-react";
import { localISO } from "@/lib/date";
import { addDays } from "@/lib/habitStats";
import { relativeDay, Task, taskParent } from "@/lib/planner";
import { Tick } from "./Tick";
import { openTask } from "./NewTask";
import type { Planner } from "./usePlanner";

export function TaskCheck({ task, onToggle }: { task: Task; onToggle: (done: boolean) => void }) {
  return <Tick done={!!task.completedAt} name={task.title} onToggle={onToggle} />;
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

/**
 * One task in a list: tick it, open it to edit, or move it (the choices replace the day while the row is pointed at).
 * `wide` is for a full-width card: the row reaches its edges and the goal gets a column.
 */
export function TaskRow({ task, planner, showDate = true, wide = false }: { task: Task; planner: Planner; showDate?: boolean; wide?: boolean }) {
  const today = localISO();
  const done = !!task.completedAt;
  const late = !done && !!task.date && task.date < today;
  const parent = taskParent(task);
  return (
    <li className={`group flex items-center gap-3.5 min-h-[54px] py-2 border-b border-line ${wide ? "px-5 hover:bg-surface-2/40" : ""}`}>
      <TaskCheck task={task} onToggle={(d) => planner.toggle(task, d)} />
      <button type="button" onClick={() => openTask(task)} className="flex-1 min-w-0 flex items-center gap-4 text-left">
        <span className="flex-1 min-w-0">
          <span className={`block text-[15px] font-[550] break-words ${done ? "line-through text-faint" : "text-fg"}`}>
            {task.title}
            <Pencil size={12} className="inline ml-2 text-faint opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" aria-label="Edit" />
          </span>
          {parent && <span className={`block text-sm text-muted truncate ${wide ? "sm:hidden" : ""}`}>{parent}</span>}
        </span>
        {wide && <span className="hidden sm:block w-48 shrink-0 text-sm text-muted truncate">{parent}</span>}
      </button>
      <span className={`shrink-0 text-right text-sm ${wide ? "sm:min-w-28" : ""} ${done ? "" : "group-hover:hidden group-focus-within:hidden"} ${late ? "font-semibold text-loss" : task.urgent && !done ? "font-semibold text-fg" : "text-muted"}`}>
        {[late && wide ? "Late" : task.urgent && !done && !late ? "Urgent" : "", showDate && task.date && !(late && wide) ? relativeDay(task.date, today) : ""].filter(Boolean).join(" · ")}
      </span>
      {!done && (
        <span className="hidden group-hover:flex group-focus-within:flex shrink-0 gap-3 text-sm text-muted">
          <MoveTo task={task} today={today} onMove={(day) => planner.move(task, day)} />
        </span>
      )}
    </li>
  );
}
