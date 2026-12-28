"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createTask, deleteTask, getPlannerGoals, getProjects, getTasks, updateTask } from "@/lib/api";
import { localISO } from "@/lib/date";
import { isInbox, relativeDay } from "@/lib/planner";
import type { PlannerGoal, Project, Task, TaskInput } from "@/lib/planner";
import { showNotice } from "@/lib/notice";
import { readTask } from "@/lib/taskText";

type Change = TaskInput & { done?: boolean };

/** A task was saved or deleted somewhere (a page, the new-task window, an undo): every open list follows. */
const TASK_SAVED = "hive:task-saved";
const TASK_DELETED = "hive:task-deleted";
const tell = (name: string, detail: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

/** What failed and what to do. A lost connection has no useful message of its own. */
export const failure = (what: string, e: unknown) =>
  e instanceof Error && !(e instanceof TypeError) ? `${what}: ${e.message}` : `${what}. Check your connection and try again.`;

const quoted = (title: string) => `“${title.length > 40 ? `${title.slice(0, 40).trim()}…` : title}”`;
const inWords = (date: string) => relativeDay(date).replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase());

/** Changes to one task go out one after the other, so a quick tick and un-tick can't arrive swapped. */
const queues = new Map<string, Promise<unknown>>();
function inOrder<T>(id: string, run: () => Promise<T>): Promise<T> {
  const next = (queues.get(id) ?? Promise.resolve()).catch(() => undefined).then(run);
  queues.set(id, next);
  const clear = () => { if (queues.get(id) === next) queues.delete(id); };
  next.then(clear, clear);
  return next;
}

/** Saves a new task, tells the open lists, and says where it went. Throws when it didn't save. */
async function add(data: TaskInput) {
  const task = await createTask({ ...data, title: data.title ?? "" });
  tell(TASK_SAVED, task);
  if (task.date) return showNotice({ text: `${quoted(task.title)} added for ${inWords(task.date)}` });
  const today = async () => {
    try {
      tell(TASK_SAVED, await updateTask(task.id, { date: localISO() }));
    } catch {
      showNotice({ text: "That didn’t save. Check your connection and try again." });
    }
  };
  showNotice({ text: `${quoted(task.title)} added ${isInbox(task) ? "to the inbox" : "without a day"}`, action: { label: "Do it today", run: today } });
}

/** From the command bar: one line of text, with its day at the end if there is one. */
export function createTaskFromText(text: string) {
  add(readTask(text, localISO())).catch((e) => {
    // The bar has closed, so keep the words one click away.
    showNotice({ text: failure(`${quoted(text)} wasn’t added`, e), action: { label: "Try again", run: () => createTaskFromText(text) } });
  });
}

/** The open tasks and the latest finished ones, goals and projects, with the actions on tasks. */
export function usePlanner() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goals, setGoals] = useState<PlannerGoal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  /** Finished while this page is open: these stay in their list, struck through. */
  const [justDone, setJustDone] = useState<Set<string>>(new Set());
  /** Each task as the server last confirmed it, to go back to when a change doesn't save. */
  const confirmed = useRef(new Map<string, Task>());

  const merge = useCallback((list: Task[]) => {
    for (const t of list) confirmed.current.set(t.id, t);
    setTasks((ts) => {
      const fresh = new Map(list.map((t) => [t.id, t]));
      return [...ts.map((t) => fresh.get(t.id) ?? t), ...list.filter((t) => !ts.some((x) => x.id === t.id))];
    });
  }, []);

  const load = useCallback(() => {
    Promise.all([getTasks(), getTasks({ status: "done", limit: "100" }), getPlannerGoals(), getProjects()])
      .then(([open, done, g, p]) => {
        merge([...open, ...done]);
        setGoals(g);
        setProjects(p);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [merge]);
  useEffect(load, [load]);
  const retry = useCallback(() => {
    setLoading(true);
    setFailed(false);
    load();
  }, [load]);

  /** Older finished tasks, for the views that look back. */
  const loadDone = useCallback(
    (params: { from?: string; to?: string; limit?: string }) =>
      getTasks({ status: "done", ...params }).then(merge).catch((e) => setError(failure("The finished tasks didn’t load", e))),
    [merge]
  );

  useEffect(() => {
    const saved = (e: Event) => {
      merge([(e as CustomEvent<Task>).detail]);
      getPlannerGoals().then(setGoals).catch(() => undefined); // the counts catch up on the next change
    };
    const deleted = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      confirmed.current.delete(id);
      setTasks((ts) => ts.filter((t) => t.id !== id));
      getPlannerGoals().then(setGoals).catch(() => undefined);
    };
    window.addEventListener(TASK_SAVED, saved);
    window.addEventListener(TASK_DELETED, deleted);
    return () => {
      window.removeEventListener(TASK_SAVED, saved);
      window.removeEventListener(TASK_DELETED, deleted);
    };
  }, [merge]);

  /** Shows the change at once, and takes it back if it doesn't save. */
  const change = useCallback(async (id: string, data: Change): Promise<boolean> => {
    setError("");
    const { done, ...fields } = data;
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...fields, ...(done === undefined ? {} : { completedAt: done ? new Date().toISOString() : null }) } : t)));
    if (done !== undefined) {
      setJustDone((s) => {
        const next = new Set(s);
        if (done) next.add(id);
        else next.delete(id);
        return next;
      });
    }
    try {
      const task = await inOrder(id, () => updateTask(id, data));
      confirmed.current.set(id, task);
      // A newer change is already on its way: leave its result on screen.
      if (!queues.has(id)) tell(TASK_SAVED, task);
      return true;
    } catch (e) {
      const before = confirmed.current.get(id);
      if (before && !queues.has(id)) setTasks((ts) => ts.map((t) => (t.id === id ? before : t)));
      setError(failure(`${before ? quoted(before.title) : "The task"} wasn’t changed`, e));
      return false;
    }
  }, []);

  /** A change started from the notice. The page it came from may be gone, so a failure is said there too. */
  const fromNotice = useCallback(async (id: string, data: Change) => {
    if (!(await change(id, data))) showNotice({ text: "That didn’t save. Check your connection and try again." });
  }, [change]);

  /** Changes a task and offers to undo it. */
  const act = useCallback(async (task: Task, data: Change, text: string): Promise<boolean> => {
    const back: Change = {
      ...("done" in data ? { done: !!task.completedAt } : {}),
      ...("date" in data ? { date: task.date } : {}),
    };
    showNotice(null);
    const ok = await change(task.id, data);
    if (ok) showNotice({ text, action: { label: "Undo", run: () => fromNotice(task.id, back) } });
    return ok;
  }, [change, fromNotice]);

  const toggle = useCallback((task: Task, done: boolean) => act(task, { done }, `${quoted(task.title)} ${done ? "done" : "is open again"}`), [act]);
  const move = useCallback(
    (task: Task, date: string | null) => act(task, { date }, date ? `${quoted(task.title)} moved to ${inWords(date)}` : `${quoted(task.title)} has no day now`),
    [act]
  );

  /** Creates (no id) or edits a task. Resolves to false, with the error shown, when it didn't save. */
  const save = useCallback(async (id: string | null, data: TaskInput): Promise<boolean> => {
    if (id) return change(id, data);
    setError("");
    try {
      await add(data);
      return true;
    } catch (e) {
      setError(failure(`${quoted(data.title ?? "")} wasn’t added`, e));
      return false;
    }
  }, [change]);

  const remove = useCallback(async (id: string): Promise<boolean> => {
    setError("");
    try {
      await inOrder(id, () => deleteTask(id));
      tell(TASK_DELETED, id);
      return true;
    } catch (e) {
      setError(failure("The task wasn’t deleted", e));
      return false;
    }
  }, []);

  /** Open, or finished just now: what belongs in a list of things to do. */
  const current = tasks.filter((t) => !t.completedAt || justDone.has(t.id));

  return { tasks, current, goals, projects, loading, failed, retry, loadDone, error, setError, save, toggle, move, remove };
}

export type Planner = ReturnType<typeof usePlanner>;
