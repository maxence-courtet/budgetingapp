"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { LoadingState } from "@/components/ui/LoadingState";
import { NewPlan } from "@/components/training/NewPlan";
import { Progress } from "@/components/training/Progress";
import { Setup } from "@/components/training/Setup";
import { useTraining } from "@/components/training/useTraining";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { WeekFigures } from "@/components/training/WeekFigures";
import { WeekStrip } from "@/components/training/WeekStrip";
import { WeekView } from "@/components/training/WeekView";
import { ROW_BUTTON } from "@/components/ui/Card";
import { localISO, plural } from "@/lib/date";
import { currentWeek } from "@/lib/training";

const VIEWS = [
  { id: "week", label: "Week" },
  { id: "progress", label: "Progress" },
  { id: "setup", label: "Workouts and setup" },
];

export default function TrainingPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading your training…" />}>
      <Training />
    </Suspense>
  );
}

/** The address holds the plan, view, week and open session, so back, reload and links from Today work. */
function Training() {
  const params = useSearchParams();
  const router = useRouter();
  const training = useTraining(params.get("plan"));
  const { plan, plans } = training;
  const [creating, setCreating] = useState(false);

  if (training.loading) return <LoadingState message="Loading your training…" />;
  if (training.failed) return <LoadFailed what="Your training" onRetry={training.retry} />;

  const view = VIEWS.some((v) => v.id === params.get("view")) ? params.get("view")! : "week";
  const session = plan?.sessions.find((s) => s.id === params.get("session"));
  const asked = Number(params.get("week"));
  const week = plan ? session?.week ?? (asked >= 1 && asked <= plan.weeks ? asked : currentWeek(plan, localISO())) : 1;
  const address = (to: Record<string, string | number | null>) => {
    const next = new URLSearchParams({ ...(plan ? { plan: plan.id } : {}), ...Object.fromEntries(Object.entries(to).filter(([, v]) => v !== null).map(([k, v]) => [k, String(v)])) });
    return `/planner/training?${next}`;
  };
  const go = (to: Record<string, string | number | null>) => router.replace(address(to), { scroll: false });

  return (
    <div>
      <PageHeader
        title={creating || !plan ? "New training plan" : "Training"}
        note={!creating && plan && plans.length < 2 ? `${plan.title}, ${plural(plan.weeks, "week")}` : undefined}
        action={!creating && plan && (
          <>
            {plans.length > 1 && (
              <select aria-label="Plan" value={plan.id} onChange={(e) => router.push(`/planner/training?plan=${e.target.value}`)} className="h-10 rounded-lg border border-line-strong bg-surface px-2 text-sm">
                {plans.map((p) => <option key={p.id} value={p.id}>{p.title}{p.status === "DONE" ? " (finished)" : ""}</option>)}
              </select>
            )}
            <button type="button" onClick={() => setCreating(true)} className={ROW_BUTTON}>New plan</button>
          </>
        )}
      />
      {!creating && plan && <Tabs label="View" items={VIEWS.map((v) => ({ href: address({ view: v.id }), label: v.label, current: v.id === view }))} />}
      {training.error && <div className="mb-5"><ErrorBanner message={training.error} onDismiss={() => training.setError("")} /></div>}
      {creating || !plan ? (
        <NewPlan
          training={training}
          onDone={(id) => {
            setCreating(false);
            if (id) router.push(`/planner/training?plan=${id}&view=setup`);
          }}
        />
      ) : view === "progress" ? (
        <Progress plan={plan} />
      ) : view === "setup" ? (
        <Setup training={training} plan={plan} onDeleted={() => { training.retry(); router.replace("/planner/training"); }} />
      ) : (
        <>
          <WeekFigures plan={plan} week={week} />
          <WeekStrip plan={plan} week={week} onPick={(w) => go({ week: w })} />
          <WeekView training={training} plan={plan} week={week} onWeek={(w) => go({ week: w })} open={session?.id ?? null} onOpen={(id) => go(id ? { session: id } : { week })} />
        </>
      )}
    </div>
  );
}
