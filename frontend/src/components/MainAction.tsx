"use client";

import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { usePreferences } from "@/components/PreferencesProvider";
import { ADD, QuickAddButton } from "@/components/QuickAddTransaction";
import { openTask } from "@/components/planner/NewTask";

/** The + in the side menu adds what the page is about: a task in the planner, a transaction elsewhere. */
export function MainAction() {
  const { modules } = usePreferences();
  if (!usePathname().startsWith("/planner") || !modules.includes("planner")) return <QuickAddButton />;
  return (
    <button
      type="button"
      onClick={() => openTask()}
      aria-label="New task"
      title="New task (N)"
      className={ADD}
    >
      <Plus size={18} aria-hidden="true" />
    </button>
  );
}
