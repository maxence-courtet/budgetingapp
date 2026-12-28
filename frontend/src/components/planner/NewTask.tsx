"use client";

import { useEffect, useState } from "react";
import type { Task } from "@/lib/planner";
import { usePreferences } from "@/components/PreferencesProvider";
import { TaskEditor } from "./TaskEditor";
import { usePlanner } from "./usePlanner";

const OPEN_EVENT = "hive:open-task";

/** Opens the task window from anywhere: empty, with a day filled in, or on an existing task. */
export function openTask(task: Partial<Task> = {}) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: task }));
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** The task window, one for the whole app. N opens it unless something is being typed or another window is open. */
export function NewTask() {
  const on = usePreferences().modules.includes("planner");
  const [task, setTask] = useState<Partial<Task> | null>(null);

  useEffect(() => {
    if (!on) return;
    const open = (e: Event) => setTask((e as CustomEvent<Partial<Task>>).detail);
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (isTyping(e.target) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setTask({});
    };
    window.addEventListener(OPEN_EVENT, open);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(OPEN_EVENT, open);
      window.removeEventListener("keydown", key);
    };
  }, [on]);

  return on && task ? <Loaded task={task} onClose={() => setTask(null)} /> : null;
}

function Loaded({ task, onClose }: { task: Partial<Task>; onClose: () => void }) {
  return <TaskEditor task={task} planner={usePlanner()} onClose={onClose} />;
}
