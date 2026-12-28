"use client";

import { Suspense, useState, useEffect, useCallback } from "react";
import {
  getGoals,
  createGoal,
  updateGoal,
  updateGoalProgress,
  deleteGoal,
} from "@/lib/api";
import { LoadingState } from "@/components/ui/LoadingState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDelete } from "@/components/ui/ConfirmDelete";
import { PageHeader } from "@/components/ui/PageHeader";
import { GoalMilestones } from "@/components/GoalMilestones";
import { Card, ROW_BUTTON } from "@/components/ui/Card";
import { Figure, Figures } from "@/components/ui/Figures";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { PaceWord } from "@/components/GoalList";
import { goalFigure, goalPace, fraction, milestoneReached, isDecreasing, fmtNum } from "@/lib/goals";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";

type StatusFilter = "ALL" | "ACTIVE" | "COMPLETED" | "ABANDONED";

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "ACTIVE", label: "Active" },
  { id: "COMPLETED", label: "Done" },
  { id: "ABANDONED", label: "Dropped" },
  { id: "ALL", label: "All" },
];

const INPUT = "w-full h-10 border border-line-strong rounded-xl px-3 text-sm text-fg bg-surface focus:outline-none focus:ring-2 focus:ring-accent";
const LABEL = "block text-xs font-medium text-muted mb-1";

const TYPES: Record<string, string> = { FINANCIAL: "Financial", HABIT: "Habit", FITNESS: "Fitness", PERSONAL: "Personal" };
const STATUSES: Record<string, string> = { COMPLETED: "Done", ABANDONED: "Dropped" };
/** The columns of the table, from the sm breakpoint up. */
const COLUMNS = "sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_6.5rem_7.5rem_1rem]";

function daysUntil(dateISO: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateISO);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-GB", {
      month: "short",
      day: "numeric",
      ...(iso.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: "numeric" }),
    });
  } catch {
    return iso;
  }
}

export default function GoalsPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading goals…" />}>
      <Goals />
    </Suspense>
  );
}

function Goals() {
  const [goals, setGoals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ACTIVE");

  // One goal is open at a time; Home links straight to one.
  const asked = useSearchParams().get("open");
  const [openId, setOpenId] = useState<string | null>(asked);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [formTitle, setFormTitle] = useState("");
  const [formType, setFormType] = useState("PERSONAL");
  const [formDescription, setFormDescription] = useState("");
  const [formTarget, setFormTarget] = useState("");
  const [formUnit, setFormUnit] = useState("");
  const [formDeadline, setFormDeadline] = useState("");
  const [formLowerBetter, setFormLowerBetter] = useState(false);
  const [formStart, setFormStart] = useState("");
  const [saving, setSaving] = useState(false);

  // Per-goal state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");
  const [editTarget, setEditTarget] = useState("");
  const [editStart, setEditStart] = useState("");
  const [editUnit, setEditUnit] = useState("");
  const [editDeadline, setEditDeadline] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [progressInputs, setProgressInputs] = useState<Record<string, string>>({});
  const [updatingProgress, setUpdatingProgress] = useState<string | null>(null);

  const loadGoals = useCallback(async () => {
    setError("");
    try {
      const data = await getGoals();
      setGoals(data ?? []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGoals();
  }, [loadGoals]);

  const resetForm = () => {
    setFormTitle("");
    setFormType("PERSONAL");
    setFormDescription("");
    setFormTarget("");
    setFormUnit("");
    setFormDeadline("");
    setFormLowerBetter(false);
    setFormStart("");
    setShowCreate(false);
  };

  const handleCreate = async () => {
    if (!formTitle.trim()) return;
    if (formLowerBetter && (!formTarget || !formStart || parseFloat(formStart) <= parseFloat(formTarget))) {
      setError("For a goal where lower is better, the starting value must be above the target.");
      return;
    }
    setSaving(true);
    try {
      await createGoal({
        title: formTitle.trim(),
        type: formType,
        description: formDescription.trim() || undefined,
        targetValue: formTarget ? parseFloat(formTarget) : undefined,
        unit: formUnit.trim() || undefined,
        deadline: formDeadline || undefined,
        startValue: formLowerBetter && formStart ? parseFloat(formStart) : undefined,
      });
      resetForm();
      await loadGoals();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editTitle.trim()) return;
    setSaving(true);
    try {
      await updateGoal(id, {
        title: editTitle.trim(),
        status: editStatus,
        targetValue: editTarget === "" ? null : parseFloat(editTarget),
        startValue: editStart === "" ? null : parseFloat(editStart),
        unit: editUnit.trim() || null,
        deadline: editDeadline || null,
      });
      setEditingId(null);
      await loadGoals();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleProgressUpdate = async (goal: any) => {
    const raw = progressInputs[goal.id] ?? "";
    const delta = parseFloat(raw);
    if (isNaN(delta)) return;
    setUpdatingProgress(goal.id);
    try {
      const next = isDecreasing(goal) ? delta : (goal.currentValue ?? 0) + delta;
      await updateGoalProgress(goal.id, next);
      setProgressInputs((prev) => ({ ...prev, [goal.id]: "" }));
      await loadGoals();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUpdatingProgress(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteGoal(id);
      setDeleteConfirm(null);
      await loadGoals();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const filteredGoals =
    statusFilter === "ALL"
      ? goals
      : goals.filter((g) => g.status === statusFilter);

  if (loading) return <LoadingState message="Loading goals…" />;

  const openCreate = () => {
    resetForm();
    setShowCreate(true);
  };

  const startEdit = (goal: any) => {
    setEditingId(goal.id);
    setDeleteConfirm(null);
    setEditTitle(goal.title);
    setEditStatus(goal.status ?? "ACTIVE");
    setEditTarget(goal.targetValue != null ? String(goal.targetValue) : "");
    setEditStart(goal.startValue != null ? String(goal.startValue) : "");
    setEditUnit(goal.unit ?? "");
    setEditDeadline(goal.deadline ? goal.deadline.slice(0, 10) : "");
  };

  const active = goals.filter((g) => g.status === "ACTIVE");
  const late = active.filter((g) => goalPace(g).late);
  // The share of the way it is short of its plan, so kilos and francs compare.
  const gap = (g: any) => (goalPace(g).plan ?? 0) - (g.progress ?? 0);
  const furthest = [...late].sort((a, b) => gap(b) - gap(a))[0];
  const next = active.filter((g) => g.deadline && daysUntil(g.deadline) >= 0).sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  const figures: Figure[] = [
    { name: "On track", value: `${active.length - late.length} of ${active.length}`, note: late.length ? `${late.length} behind` : "All of them", tone: late.length ? "text-loss" : undefined },
    ...(furthest ? [{ name: "Furthest behind", value: furthest.title, note: goalFigure(furthest) }] : []),
    ...(next ? [{ name: "Due next", value: formatDate(next.deadline), note: next.title }] : []),
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Goals"
        action={
          !showCreate ? (
            <button
              onClick={openCreate}
              className={ROW_BUTTON}
            >
              New goal
            </button>
          ) : undefined
        }
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}

      {active.length > 0 && <Figures items={figures} />}

      {/* Status filter, once there is more than one kind to see */}
      {goals.some((g) => g.status !== "ACTIVE") && (
      <div role="group" aria-label="Filter by status" className="flex gap-0.5 -ml-1">
        {STATUS_FILTERS.map((f) => {
          const count = f.id === "ALL" ? goals.length : goals.filter((g) => g.status === f.id).length;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              aria-pressed={statusFilter === f.id}
              className={`h-9 px-3 rounded-lg text-sm transition-colors ${
                statusFilter === f.id ? "bg-surface-2 font-semibold text-fg" : "text-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              {f.label}
              {count > 0 && <span className="ml-1 text-xs text-faint">{count}</span>}
            </button>
          );
        })}
      </div>
      )}

      {/* Create form */}
      {showCreate && (
        <div className="bg-surface border border-line rounded-2xl p-4 sm:p-6">
          <h2 className="text-base font-semibold text-fg mb-4">New goal</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="goal-title" className={LABEL}>
                Title <span className="text-neg">*</span>
              </label>
              <input
                id="goal-title"
                type="text"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g. Run a 5K"
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="goal-type" className={LABEL}>Type</label>
              <select id="goal-type" value={formType} onChange={(e) => setFormType(e.target.value)} className={INPUT}>
                <option value="PERSONAL">Personal</option>
                <option value="FINANCIAL">Financial</option>
                <option value="HABIT">Habit</option>
                <option value="FITNESS">Fitness</option>
              </select>
            </div>
            <div>
              <label htmlFor="goal-deadline" className={LABEL}>Deadline</label>
              <input
                id="goal-deadline"
                type="date"
                value={formDeadline}
                onChange={(e) => setFormDeadline(e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="goal-target" className={LABEL}>Target value</label>
              <input
                id="goal-target"
                type="number"
                inputMode="decimal"
                value={formTarget}
                onChange={(e) => setFormTarget(e.target.value)}
                placeholder="Optional"
                step="any"
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="goal-unit" className={LABEL}>Unit</label>
              <input
                id="goal-unit"
                type="text"
                value={formUnit}
                onChange={(e) => setFormUnit(e.target.value)}
                placeholder='e.g. "$", "kg", "days"'
                className={INPUT}
              />
            </div>
            <div className="sm:col-span-2 flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3 sm:gap-4">
              <label className="flex items-center gap-2 text-sm text-fg-2 min-h-10">
                <input
                  type="checkbox"
                  checked={formLowerBetter}
                  onChange={(e) => setFormLowerBetter(e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                Lower is better (e.g. weight, debt)
              </label>
              {formLowerBetter && (
                <div className="flex-1 sm:min-w-[10rem]">
                  <label htmlFor="goal-start" className={LABEL}>Starting value</label>
                  <input
                    id="goal-start"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={formStart}
                    onChange={(e) => setFormStart(e.target.value)}
                    placeholder="e.g. 79.4"
                    className={INPUT}
                  />
                </div>
              )}
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="goal-description" className={LABEL}>Description</label>
              <textarea
                id="goal-description"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                rows={2}
                placeholder="Optional"
                className="w-full border border-line-strong rounded-xl px-3 py-2 text-sm text-fg bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button
              onClick={handleCreate}
              disabled={saving || !formTitle.trim()}
              className="flex-1 sm:flex-none h-10 px-4 text-sm font-medium bg-accent text-accent-ink rounded-xl hover:bg-accent-hover disabled:opacity-50 transition-colors"
            >
              {saving ? "Creating..." : "Create goal"}
            </button>
            <button
              onClick={resetForm}
              className="flex-1 sm:flex-none h-10 px-4 text-sm font-medium border border-line-strong text-fg-2 rounded-xl hover:bg-surface-2 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Goals grid */}
      {filteredGoals.length === 0 ? (
        <EmptyState
          message={goals.length === 0 ? "No goals yet." : `No ${statusFilter.toLowerCase()} goals.`}
          cta={goals.length === 0 ? { label: "Create your first goal", onClick: openCreate } : undefined}
        />
      ) : (
        <Card>
          <div aria-hidden="true" className={`hidden sm:grid ${COLUMNS} gap-4 px-5 py-2.5 border-b border-line text-[13px] text-muted`}>
            <span>Goal</span>
            <span>Progress, and where you planned to be</span>
            <span>Status</span>
            <span className="text-right">Due</span>
          </div>
          <div className="divide-y divide-line">
          {filteredGoals.map((goal: any) => {
            const hasTarget = goal.targetValue != null && (goal.targetValue > 0 || isDecreasing(goal));
            const current = goal.currentValue ?? 0;
            const decreasing = isDecreasing(goal);
            const hasBar = hasTarget || goal.tasksTotal > 0;
            const finished = goal.status !== "ACTIVE";
            const unitSuffix = goal.unit ? ` ${goal.unit}` : "";

            const pace = goalPace(goal);
            const overdue = !finished && goal.deadline && daysUntil(goal.deadline) < 0;
            const open = openId === goal.id;
            const steps = (goal.milestones ?? []).filter((m: any) => m.targetValue != null && fraction(goal, m.targetValue) > 0 && fraction(goal, m.targetValue) < 1);

            return (
              <article key={goal.id} aria-label={goal.title}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => { setOpenId(open ? null : goal.id); setEditingId(null); setDeleteConfirm(null); }}
                  className={`w-full grid grid-cols-[minmax(0,1fr)_auto] ${COLUMNS} items-center gap-x-4 gap-y-2 min-h-[62px] px-5 py-3 text-left transition-colors ${open ? "bg-surface-2/50" : "hover:bg-surface-2/50"}`}
                >
                  <span className="min-w-0">
                    <span className="block text-[15px] font-[550] text-fg">{goal.title}</span>
                    <span className="block text-sm text-muted">{goalFigure(goal)}</span>
                  </span>
                  <span className="order-last sm:order-none col-span-2 sm:col-span-1">{hasBar && <ProgressBar value={goal.progress ?? 0} plan={finished ? null : pace.plan} late={!finished && pace.late} label={goal.title} />}</span>
                  {finished ? <PaceWord late={false} word={STATUSES[goal.status] ?? goal.status} /> : <PaceWord {...pace} />}
                  <span className={`hidden sm:block text-right text-sm ${overdue ? "font-semibold text-loss" : "text-muted"}`}>{goal.deadline ? formatDate(goal.deadline) : "No date"}</span>
                  <ChevronDown size={16} aria-hidden="true" className={`hidden sm:block text-faint transition-transform ${open ? "rotate-180" : ""}`} />
                </button>
                {open && (
                <div className="border-t border-line px-5 py-4 flex flex-col gap-4 max-w-2xl">
                {editingId === goal.id ? (
                  <form
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleUpdate(goal.id);
                    }}
                  >
                    <h3 className="sm:col-span-2 text-sm font-semibold text-fg">Edit goal</h3>
                    <label className="sm:col-span-2 text-xs font-medium text-muted">
                      Title
                      <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className={`mt-1 ${INPUT}`} autoFocus />
                    </label>
                    <label className="sm:col-span-2 text-xs font-medium text-muted">
                      Status
                      <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className={`mt-1 ${INPUT}`}>
                        {!["ACTIVE", "COMPLETED", "ABANDONED"].includes(editStatus) && <option value={editStatus}>{editStatus}</option>}
                        <option value="ACTIVE">Active</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="ABANDONED">Abandoned</option>
                      </select>
                    </label>
                    <label className="text-xs font-medium text-muted">
                      Target
                      <input type="number" inputMode="decimal" step="any" value={editTarget} onChange={(e) => setEditTarget(e.target.value)} className={`mt-1 ${INPUT}`} />
                    </label>
                    <label className="text-xs font-medium text-muted">
                      Unit
                      <input type="text" value={editUnit} onChange={(e) => setEditUnit(e.target.value)} className={`mt-1 ${INPUT}`} />
                    </label>
                    <label className="text-xs font-medium text-muted">
                      Start (lower is better if above target)
                      <input type="number" inputMode="decimal" step="any" value={editStart} onChange={(e) => setEditStart(e.target.value)} className={`mt-1 ${INPUT}`} />
                    </label>
                    <label className="text-xs font-medium text-muted">
                      Deadline
                      <input type="date" value={editDeadline} onChange={(e) => setEditDeadline(e.target.value)} className={`mt-1 ${INPUT}`} />
                    </label>
                    <div className="sm:col-span-2 flex gap-2">
                      <button
                        type="submit"
                        disabled={saving || !editTitle.trim()}
                        className="flex-1 sm:flex-none h-10 px-4 text-sm font-medium bg-accent text-accent-ink rounded-xl hover:bg-accent-hover disabled:opacity-50 transition-colors"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="flex-1 sm:flex-none h-10 px-4 text-sm font-medium border border-line-strong text-fg-2 rounded-xl hover:bg-surface-2 transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-start gap-4">
                      <p className="flex-1 min-w-0 text-sm text-muted leading-relaxed">
                        {goal.description && <span className="block text-fg-2">{goal.description}</span>}
                        {[TYPES[goal.type], goal.deadline && `due ${formatDate(goal.deadline)}`, goal.startValue != null && `started at ${fmtNum(goal.startValue)}${unitSuffix}`].filter(Boolean).join(", ")}
                        {steps.length > 0 && <span className="block">{steps.map((m: any) => `${m.title} at ${fmtNum(m.targetValue)}${unitSuffix}${m.completedAt || milestoneReached(goal, m.targetValue) ? " (reached)" : ""}`).join(", ")}</span>}
                      </p>
                      <div className="flex shrink-0 -mr-1.5 -mt-1">
                        <button
                          type="button"
                          onClick={() => startEdit(goal)}
                          aria-label={`Edit ${goal.title}`}
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-faint hover:text-fg hover:bg-surface-2"
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirm(deleteConfirm === goal.id ? null : goal.id)}
                          aria-label={`Delete ${goal.title}`}
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-faint hover:text-neg hover:bg-surface-2"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {deleteConfirm === goal.id && (
                      <ConfirmDelete
                        onConfirm={() => handleDelete(goal.id)}
                        onCancel={() => setDeleteConfirm(null)}
                        label="Delete this goal?"
                      />
                    )}

                    {/* Quick progress update */}
                    {hasTarget && goal.status === "ACTIVE" && (
                      <form
                        className="flex items-center gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleProgressUpdate(goal);
                        }}
                      >
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          value={progressInputs[goal.id] ?? ""}
                          onChange={(e) =>
                            setProgressInputs((prev) => ({ ...prev, [goal.id]: e.target.value }))
                          }
                          placeholder={decreasing ? "New value" : "Add or subtract"}
                          aria-label={decreasing ? `New value for ${goal.title}` : `Change progress of ${goal.title} by`}
                          className="w-44 h-10 border border-line-strong rounded-xl px-3 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
                        />
                        <button
                          type="submit"
                          disabled={updatingProgress === goal.id || !progressInputs[goal.id]}
                          className="h-10 px-3.5 text-sm font-semibold bg-accent text-accent-ink rounded-xl hover:bg-accent-hover disabled:opacity-50 transition-colors"
                        >
                          {updatingProgress === goal.id ? "..." : decreasing ? "Set" : "Update"}
                        </button>
                      </form>
                    )}

                    {/* Milestones */}
                    <div className="pt-3 border-t border-line">
                      <GoalMilestones
                        goal={goal}
                        goalId={goal.id}
                        unit={goal.unit ?? null}
                        currentValue={current}
                        milestones={goal.milestones ?? []}
                        onChange={(ms) =>
                          setGoals((gs) => gs.map((g) => (g.id === goal.id ? { ...g, milestones: ms } : g)))
                        }
                        onError={setError}
                      />
                    </div>
                  </>
                )}
                </div>
                )}
              </article>
            );
          })}
          </div>
        </Card>
      )}
    </div>
  );
}
