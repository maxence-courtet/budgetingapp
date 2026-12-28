"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import {
  createArea, createProject, deleteArea, deleteProject, getAreas, getPlannerGoals, getProjects, setGoalArea, updateArea, updateProject,
} from "@/lib/api";
import { Area, PlannerGoal, Project, PROJECT_STATUSES, ProjectStatus } from "@/lib/planner";
import { goalFigure } from "@/lib/goals";
import { LoadingState } from "@/components/ui/LoadingState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { ConfirmDelete } from "@/components/ui/ConfirmDelete";
import { Section } from "@/components/planner/Section";
import { failure } from "@/components/planner/usePlanner";
import { FIELD, LABEL, PRIMARY, SECONDARY } from "@/components/planner/TaskEditor";

/** What the form at the top is editing; no id = a new one. A goal is made and edited on Goals: only its area is set here. */
type Editing = { kind: "goal"; item: PlannerGoal } | { kind: "area"; item: Partial<Area> } | { kind: "project"; item: Partial<Project> } | null;

export default function AreasPage() {
  const [areas, setAreas] = useState<Area[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [goals, setGoals] = useState<PlannerGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Editing>(null);

  const load = useCallback(
    () =>
      Promise.all([getAreas(), getProjects(), getPlannerGoals()]).then(([a, p, g]) => {
        setAreas(a);
        setProjects(p);
        setGoals(g);
      }),
    []
  );
  /** Runs a change, reloads, and says whether it worked. */
  const run = useCallback(async (change: () => Promise<unknown>) => {
    setError("");
    try {
      await change();
      await load();
      return true;
    } catch (e) {
      setError(failure("That change wasn’t saved", e));
      return false;
    }
  }, [load]);
  const start = useCallback(() => {
    load().catch(() => setFailed(true)).finally(() => setLoading(false));
  }, [load]);
  useEffect(start, [start]);

  if (loading) return <LoadingState message="Loading your areas…" />;

  if (failed) return <LoadFailed what="Your areas" onRetry={() => { setLoading(true); setFailed(false); start(); }} />;

  const groups: (Area | null)[] = [...areas];
  const unsorted = (x: { areaId: string | null }) => !areas.some((a) => a.id === x.areaId);
  if (projects.some(unsorted) || goals.some(unsorted)) groups.push(null);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[21px] font-[650] tracking-[-0.02em] text-fg mr-auto">Areas and projects</h1>
        <button type="button" onClick={() => setEditing({ kind: "area", item: {} })} className={`${SECONDARY} flex items-center gap-1.5`}><Plus size={16} aria-hidden="true" /> Area</button>
        <button type="button" onClick={() => setEditing({ kind: "project", item: {} })} className={`${SECONDARY} flex items-center gap-1.5`}><Plus size={16} aria-hidden="true" /> Project</button>
      </div>
      {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}
      {editing && (
        <Editor key={`${editing.kind}-${editing.item.id ?? "new"}`} editing={editing} areas={areas} run={run} onClose={() => setEditing(null)} />
      )}
      {!groups.length && <p className="text-sm text-muted">Start with the parts of your life you want to look after, such as health, money or work.</p>}
      <div className="grid gap-4 items-start lg:grid-cols-2">
        {groups.map((area) => {
          const mine = (x: { areaId: string | null }) => (area ? x.areaId === area.id : unsorted(x));
          const order = (s: ProjectStatus) => PROJECT_STATUSES.findIndex((x) => x.id === s);
          const its = projects.filter(mine).sort((a, b) => order(a.status) - order(b.status));
          return (
            <Section
              key={area?.id ?? "none"}
              title={area?.name ?? "No area yet"}
              side={area && <button type="button" onClick={() => setEditing({ kind: "area", item: area })} className="underline underline-offset-4 hover:text-fg" aria-label={`Edit ${area.name}`}>Edit</button>}
            >
              {(area?.currentState || area?.idealState) && (
                <dl className="grid grid-cols-[3.5rem_1fr] gap-x-3 gap-y-1 py-3 text-sm">
                  {area.currentState && <><dt className="text-muted">Now</dt><dd className="whitespace-pre-line">{area.currentState}</dd></>}
                  {area.idealState && <><dt className="text-muted">Ideal</dt><dd className="whitespace-pre-line">{area.idealState}</dd></>}
                </dl>
              )}
              <ul>
                {goals.filter(mine).map((g) => (
                  <li key={g.id} className="border-b border-line">
                    <button type="button" onClick={() => setEditing({ kind: "goal", item: g })} className="w-full flex items-baseline gap-3 py-2.5 text-left text-sm hover:bg-surface-2">
                      <span className="flex-1 min-w-0 break-words text-fg">{g.title}</span>
                      <span className="text-xs text-muted">{goalFigure(g)}</span>
                      <span className="w-10 text-right text-xs font-medium">Goal</span>
                    </button>
                  </li>
                ))}
                {its.map((p) => (
                  <li key={p.id} className="border-b border-line">
                    <button type="button" onClick={() => setEditing({ kind: "project", item: p })} className="w-full flex items-baseline gap-3 py-2.5 text-left text-sm hover:bg-surface-2">
                      <span className="flex-1 min-w-0">
                        <span className={`block break-words ${p.status === "DONE" ? "text-faint line-through" : "text-fg"}`}>{p.name}</span>
                        {p.description && <span className="block text-xs text-muted truncate">{p.description}</span>}
                      </span>
                      <span className="text-xs text-muted">{p.tasksTotal ? `${p.tasksDone} of ${p.tasksTotal} tasks` : ""}</span>
                      <span className="w-10 text-right text-xs font-medium">{PROJECT_STATUSES[order(p.status)]?.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {!its.length && !goals.some(mine) && <p className="py-3 text-sm text-muted">No goals or projects here yet.</p>}
            </Section>
          );
        })}
      </div>
    </div>
  );
}

function Editor({ editing, areas, run, onClose }: { editing: NonNullable<Editing>; areas: Area[]; run: (change: () => Promise<unknown>) => Promise<boolean>; onClose: () => void }) {
  const { kind } = editing;
  const area = kind === "area" ? editing.item : {};
  const project = kind === "project" ? editing.item : {};
  const id = editing.item.id;
  const [name, setName] = useState(kind === "goal" ? editing.item.title : editing.item.name ?? "");
  const [currentState, setCurrentState] = useState(area.currentState ?? "");
  const [idealState, setIdealState] = useState(area.idealState ?? "");
  const [description, setDescription] = useState(project.description ?? "");
  const [status, setStatus] = useState<ProjectStatus>(project.status ?? "NOW");
  const [areaId, setAreaId] = useState((kind === "goal" ? editing.item.areaId : project.areaId) ?? "");
  const [confirming, setConfirming] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(() => {
      if (kind === "goal") return setGoalArea(editing.item.id, areaId || null);
      if (kind === "area") {
        const data = { name, currentState: currentState || null, idealState: idealState || null };
        return id ? updateArea(id, data) : createArea(data);
      }
      const data = { name, description: description || null, status, areaId: areaId || null };
      return id ? updateProject(id, data) : createProject(data);
    });
    if (ok) onClose();
  }

  const areaField = (
    <div>
      <label htmlFor="planner-area" className={LABEL}>Area</label>
      <select id="planner-area" value={areaId} onChange={(e) => setAreaId(e.target.value)} className={FIELD}>
        <option value="">No area</option>
        {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </div>
  );

  return (
    <form onSubmit={submit} className="max-w-2xl rounded-xl border border-line bg-surface p-5 space-y-4">
      <h2 className="font-semibold">{id ? "Edit" : "New"} {kind}</h2>
      {kind === "goal" ? (
        <p className="text-sm text-fg">{name}</p>
      ) : (
        <div>
          <label htmlFor="planner-name" className={LABEL}>Name</label>
          <input id="planner-name" autoFocus required maxLength={kind === "area" ? 80 : 120} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
        </div>
      )}
      {kind === "goal" ? (
        areaField
      ) : kind === "area" ? (
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="planner-now" className={LABEL}>How it is now</label>
            <textarea id="planner-now" rows={3} maxLength={5000} value={currentState} onChange={(e) => setCurrentState(e.target.value)} className={`${FIELD} h-auto py-2`} />
          </div>
          <div>
            <label htmlFor="planner-ideal" className={LABEL}>How it should be</label>
            <textarea id="planner-ideal" rows={3} maxLength={5000} value={idealState} onChange={(e) => setIdealState(e.target.value)} className={`${FIELD} h-auto py-2`} />
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="planner-description" className={LABEL}>What it is for</label>
            <input id="planner-description" maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} className={FIELD} />
          </div>
          <div>
            <label htmlFor="planner-status" className={LABEL}>When</label>
            <select id="planner-status" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)} className={FIELD}>
              {PROJECT_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          {areaField}
        </div>
      )}
      <div className="flex items-center gap-3">
        {confirming ? (
          <ConfirmDelete
            label={kind === "area" ? "Its goals and projects move to “No area yet”." : "Its tasks are kept."}
            action={`Delete ${kind}`}
            onCancel={() => setConfirming(false)}
            onConfirm={async () => { if (await run(() => (kind === "area" ? deleteArea(id!) : deleteProject(id!)))) onClose(); }}
          />
        ) : (
          <>
            <button type="submit" disabled={!name.trim()} className={PRIMARY}>Save {kind}</button>
            <button type="button" onClick={onClose} className={SECONDARY}>Cancel</button>
            {kind === "goal" && <Link href="/goals" className="ml-auto text-sm text-muted underline underline-offset-4 hover:text-fg">Open Goals</Link>}
            {id && kind !== "goal" && <button type="button" onClick={() => setConfirming(true)} className="ml-auto text-sm text-muted hover:text-loss">Delete</button>}
          </>
        )}
      </div>
    </form>
  );
}
