"use client";

import { useCallback, useEffect, useState } from "react";
import { createTask, deleteTask, getPlannerGoals, getProjects, getTasks, updateTask } from "@/lib/api";
import type { PlannerGoal, Project, Task, TaskInput } from "@/lib/planner";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Open tasks (plus the ones finished while the page is open), goals and projects, with the actions on tasks. */
export function usePlanner() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goals, setGoals] = useState<PlannerGoal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([getTasks(), getPlannerGoals(), getProjects()])
      .then(([t, g, p]) => {
        setTasks(t);
        setGoals(g);
        setProjects(p);
      })
      .catch((e) => setError(message(e)))
      .finally(() => setLoading(false));
  }, []);

  const put = (task: Task) => setTasks((ts) => (ts.some((t) => t.id === task.id) ? ts.map((t) => (t.id === task.id ? task : t)) : [...ts, task]));
  const refreshGoals = () => getPlannerGoals().then(setGoals).catch((e) => setError(message(e)));

  /** Creates (no id) or changes a task. Resolves to false, with the error shown, when it didn't save. */
  const save = useCallback(async (id: string | null, data: TaskInput & { done?: boolean }): Promise<boolean> => {
    setError("");
    try {
      put(id ? await updateTask(id, data) : await createTask({ ...data, title: data.title ?? "" }));
      refreshGoals();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  }, []);

  const remove = useCallback(async (id: string): Promise<boolean> => {
    setError("");
    try {
      await deleteTask(id);
      setTasks((ts) => ts.filter((t) => t.id !== id));
      refreshGoals();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  }, []);

  return { tasks, goals, projects, loading, error, setError, save, remove };
}

export type Planner = ReturnType<typeof usePlanner>;
