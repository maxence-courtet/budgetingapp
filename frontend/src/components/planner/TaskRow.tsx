"use client";

import { Check, Pencil } from "lucide-react";
import { localISO } from "@/lib/date";
import { relativeDay, Task, taskParent } from "@/lib/planner";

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

/** One task in a list: tick it, or open it to edit. */
export function TaskRow({ task, onToggle, onEdit, showDate = true }: { task: Task; onToggle: (done: boolean) => void; onEdit: () => void; showDate?: boolean }) {
  const today = localISO();
  const done = !!task.completedAt;
  const late = !done && !!task.date && task.date < today;
  const parent = taskParent(task);
  return (
    <li className="group flex items-start gap-3 py-2.5 border-b border-line">
      <span className="pt-0.5">
        <TaskCheck task={task} onToggle={onToggle} />
      </span>
      <button type="button" onClick={onEdit} className="flex-1 min-w-0 text-left">
        <span className={`block text-sm break-words ${done ? "line-through text-faint" : "text-fg"}`}>
          {task.title}
          <Pencil size={12} className="inline ml-2 text-faint opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" aria-label="Edit" />
        </span>
        {parent && <span className="block text-xs text-muted truncate">{parent}</span>}
      </button>
      <span className={`shrink-0 text-sm ${late ? "font-semibold text-loss" : task.urgent && !done ? "font-semibold text-fg" : "text-muted"}`}>
        {[task.urgent && !done && !late ? "Urgent" : "", showDate && task.date ? relativeDay(task.date, today) : ""].filter(Boolean).join(" · ")}
      </span>
    </li>
  );
}
