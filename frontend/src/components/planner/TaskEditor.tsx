"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { ConfirmDelete } from "@/components/ui/ConfirmDelete";
import { localISO } from "@/lib/date";
import type { Task, TaskInput } from "@/lib/planner";
import { readTask } from "@/lib/taskText";
import type { Planner } from "./usePlanner";

export const FIELD = "w-full h-10 border border-line-strong rounded-lg px-3 text-sm text-fg bg-surface focus:outline-none focus:ring-2 focus:ring-accent";
export const LABEL = "block text-xs font-medium text-muted mb-1";
export const PRIMARY = "h-10 px-4 rounded-lg bg-fg text-canvas text-sm font-semibold hover:opacity-85 disabled:opacity-50";
export const SECONDARY = "h-10 px-4 rounded-lg border border-line-strong text-sm font-medium text-fg hover:border-fg";

/**
 * Add or change one task. A new one can end in its day ("call mum tomorrow"): the Day field fills in by itself, and
 * changing that field, even to nothing, wins over the words.
 * `task` holds what is already known: an existing task (with an id) or a new one's day.
 */
export function TaskEditor({ task, planner, onClose }: { task: Partial<Task>; planner: Planner; onClose: () => void }) {
  const { goals, projects, save, remove, error, setError } = planner;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<Required<TaskInput>>({
    title: task.title ?? "",
    note: task.note ?? "",
    date: task.date ?? "",
    urgent: task.urgent ?? false,
    goalId: task.goalId ?? "",
    projectId: task.projectId ?? "",
  });
  const [dayChosen, setDayChosen] = useState(!!task.id || !!task.date);
  const words = readTask(form.title, localISO());
  const day = dayChosen ? form.date : words.date;
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = (change: Partial<TaskInput>) => setForm((f) => ({ ...f, ...change }));

  useEffect(() => {
    setError("");
    dialog.current?.showModal();
    // showModal() focuses the first button; typing should go to the title.
    titleInput.current?.focus();
  }, [setError]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await save(task.id ?? null, {
      ...form,
      title: dayChosen ? form.title.trim() : words.title,
      note: form.note || null,
      date: day || null,
      goalId: form.goalId || null,
      projectId: form.projectId || null,
    });
    setBusy(false);
    if (ok) onClose();
  }

  // The task's own goal or project stays selectable after it is finished or dropped.
  const goalOptions = task.goal && !goals.some((g) => g.id === task.goal!.id) ? [task.goal, ...goals] : goals;
  const openProjects = projects.filter((p) => p.status !== "DONE");
  const projectOptions = task.project && !openProjects.some((p) => p.id === task.project!.id) ? [task.project, ...openProjects] : openProjects;

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="task-editor-title"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface text-fg p-6 backdrop:bg-black/40"
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 id="task-editor-title" className="text-lg font-semibold">{task.id ? "Edit task" : "New task"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 -mr-2 flex items-center justify-center text-muted hover:text-fg">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-loss">{error}</p>}
        <div>
          <label htmlFor="task-title" className={LABEL}>Task</label>
          <input id="task-title" ref={titleInput} required maxLength={300} placeholder={task.id ? undefined : "Call mum tomorrow"} value={form.title} onChange={(e) => set({ title: e.target.value })} className={FIELD} />
        </div>
        <div className="grid grid-cols-2 gap-4 items-end">
          <div>
            <label htmlFor="task-date" className={LABEL}>Day</label>
            <input id="task-date" type="date" value={day ?? ""} onChange={(e) => { setDayChosen(true); set({ date: e.target.value }); }} className={FIELD} />
          </div>
          <label className="flex items-center gap-2 h-10 text-sm">
            <input type="checkbox" checked={form.urgent} onChange={(e) => set({ urgent: e.target.checked })} className="w-4 h-4 accent-[var(--fg)]" />
            Urgent
          </label>
          <div>
            <label htmlFor="task-goal" className={LABEL}>Goal</label>
            <select id="task-goal" value={form.goalId ?? ""} onChange={(e) => set({ goalId: e.target.value })} className={FIELD}>
              <option value="">None</option>
              {goalOptions.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="task-project" className={LABEL}>Project</label>
            <select id="task-project" value={form.projectId ?? ""} onChange={(e) => set({ projectId: e.target.value })} className={FIELD}>
              <option value="">None</option>
              {projectOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="task-note" className={LABEL}>Note</label>
          <textarea id="task-note" rows={3} maxLength={5000} value={form.note ?? ""} onChange={(e) => set({ note: e.target.value })} className={`${FIELD} h-auto py-2`} />
        </div>
        <div className="flex items-center justify-between gap-3 pt-1">
          {!task.id ? <span /> : confirming ? (
            <ConfirmDelete label="This can’t be undone." action="Delete task" onCancel={() => setConfirming(false)} onConfirm={async () => { if (await remove(task.id!)) onClose(); }} />
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="text-sm text-muted hover:text-loss">Delete</button>
          )}
          {!confirming && <button type="submit" disabled={busy || !form.title.trim()} className={PRIMARY}>{busy ? "Saving…" : task.id ? "Save task" : "Add task"}</button>}
        </div>
      </form>
    </dialog>
  );
}
