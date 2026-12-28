"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { LoadingState } from "@/components/ui/LoadingState";
import { NewPlan } from "@/components/training/NewPlan";
import { Progress } from "@/components/training/Progress";
import { Setup } from "@/components/training/Setup";
import { useTraining } from "@/components/training/useTraining";
import { WeekStrip } from "@/components/training/WeekStrip";
import { WeekView } from "@/components/training/WeekView";
import { localISO } from "@/lib/date";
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
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="text-[26px] font-semibold tracking-tight text-fg">{creating || !plan ? "New training plan" : plans.length > 1 ? "Training" : plan.title}</h1>
        {!creating && plan && (
          <>
            {plans.length > 1 && (
              <select aria-label="Plan" value={plan.id} onChange={(e) => router.push(`/planner/training?plan=${e.target.value}`)} className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm">
                {plans.map((p) => <option key={p.id} value={p.id}>{p.title}{p.status === "DONE" ? " (finished)" : ""}</option>)}
              </select>
            )}
            <button type="button" onClick={() => setCreating(true)} className="text-sm text-muted underline underline-offset-4 hover:text-fg">New plan</button>
            <nav aria-label="View" className="flex gap-4 text-sm ml-auto">
              {VIEWS.map((v) => (
                <Link key={v.id} href={address({ view: v.id })} aria-current={v.id === view ? "page" : undefined} className={`py-1 border-b-2 ${v.id === view ? "border-fg text-fg font-medium" : "border-transparent text-muted hover:text-fg"}`}>{v.label}</Link>
              ))}
            </nav>
          </>
        )}
      </div>
      {training.error && <ErrorBanner message={training.error} onDismiss={() => training.setError("")} />}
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
          <WeekStrip plan={plan} week={week} onPick={(w) => go({ week: w })} />
          <WeekView training={training} plan={plan} week={week} onWeek={(w) => go({ week: w })} open={session?.id ?? null} onOpen={(id) => go(id ? { session: id } : { week })} />
        </>
      )}
    </div>
  );
}
