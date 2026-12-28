"use client";

import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { usePreferences } from "@/components/PreferencesProvider";
import { QuickAddButton } from "@/components/QuickAddTransaction";
import { openTask } from "@/components/planner/NewTask";

/** The button beside the command bar adds what the page is about: a task in the planner, a transaction elsewhere. */
export function MainAction() {
  const { modules } = usePreferences();
  if (!usePathname().startsWith("/planner") || !modules.includes("planner")) return <QuickAddButton />;
  return (
    <button
      type="button"
      onClick={() => openTask()}
      title="New task (N)"
      className="flex items-center gap-2 h-12 px-4 shrink-0 rounded-xl bg-accent text-accent-ink text-sm font-semibold hover:bg-accent-hover transition-colors"
    >
      <Plus size={16} strokeWidth={2.4} aria-hidden="true" />
      New task
    </button>
  );
}
