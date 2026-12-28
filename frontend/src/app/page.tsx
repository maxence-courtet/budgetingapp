"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getAccounts, getGoals, getInvestments, getNetWorthHistory } from "@/lib/api";
import { localISO, plural } from "@/lib/date";
import { addDays } from "@/lib/habitStats";
import { goalPace, GoalLike } from "@/lib/goals";
import { Dashboard, tone, whole, wholeChange } from "@/lib/investments";
import { isOver, loadMonthMoney, MonthMoney } from "@/lib/money";
import { showDay, Task } from "@/lib/planner";
import type { Account } from "@/lib/types";
import { AccountsCard } from "@/components/AccountsCard";
import { GoalList } from "@/components/GoalList";
import { HabitsCard } from "@/components/HabitsCard";
import { usePlanner } from "@/components/planner/usePlanner";
import { openTask } from "@/components/planner/NewTask";
import { usePreferences } from "@/components/PreferencesProvider";
import { TRANSACTIONS_CHANGED } from "@/components/QuickAddTransaction";
import { Card, CardNote, ROW_BUTTON } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Figure, Figures } from "@/components/ui/Figures";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";

/** Home answers "what needs me?" with the planner on, and "how do I stand?" without it. */
export default function HomePage() {
  const { loaded, modules } = usePreferences();
  if (!loaded) return <LoadingState message="Loading Home…" />;
  return modules.includes("planner") ? <Attention /> : <Standing />;
}

const Title = () => <PageHeader title="Home" note={showDay(localISO(), { weekday: "long", day: "numeric", month: "long" })} />;

/** This month's money, following every transaction added. null = not loaded or not started. */
function useMonthMoney(onError: (message: string) => void) {
  const [money, setMoney] = useState<MonthMoney | null>(null);
  useEffect(() => {
    const load = () => loadMonthMoney().then((m) => setMoney(m.current)).catch((e) => onError(`Your spending didn’t load. ${e.message}`));
    load();
    window.addEventListener(TRANSACTIONS_CHANGED, load);
    return () => window.removeEventListener(TRANSACTIONS_CHANGED, load);
  }, [onError]);
  return money;
}

/** The investments figure. It waits for prices, so the page shows without it first. */
function useInvestmentsFigure(): Figure[] {
  const on = usePreferences().modules.includes("investments");
  const [data, setData] = useState<Dashboard | null | "failed">(null);
  useEffect(() => {
    if (on) getInvestments().then(setData).catch(() => setData("failed"));
  }, [on]);
  if (!on) return [];
  const figure = { name: "Investments", href: "/investments" };
  if (!data) return [{ ...figure, value: "…" }];
  if (data === "failed") return [{ ...figure, value: "–", note: "Prices didn’t load" }];
  const v = data.views.all;
  return [{ ...figure, value: whole(v.value), ...(v.dayChange === null ? { note: v.putIn > 0 ? `${wholeChange(v.gain)} since you started` : "", tone: tone(v.gain) } : { note: `${wholeChange(v.dayChange)} last trading day`, tone: tone(v.dayChange) }) }];
}

function goalsFigure(goals: GoalLike[]): Figure[] {
  if (!goals.length) return [];
  const late = goals.filter((g) => goalPace(g).late).length;
  return [{ name: "Goals on track", href: "/goals", value: `${goals.length - late} of ${goals.length}`, note: late ? `${late} behind` : "All of them" }];
}

function Attention() {
  const planner = usePlanner();
  const { tasks, goals, loading, failed, retry, error, setError, move } = planner;
  const money = useMonthMoney(setError);
  const investments = useInvestmentsFigure();
  const today = localISO();

  if (loading) return <LoadingState message="Loading Home…" />;
  if (failed) return <LoadFailed what="Home" onRetry={retry} />;

  const open = tasks.filter((t) => !t.completedAt);
  const late = open.filter((t) => t.date && t.date < today).sort((a, b) => a.date!.localeCompare(b.date!));
  const urgent = open.filter((t) => t.urgent && !t.date);
  const over = money?.categories.filter(isOver) ?? [];
  const needs = late.length + urgent.length + over.length;
  const left = open.filter((t) => t.date === today).length;
  const done = tasks.filter((t) => t.completedAt && localISO(new Date(t.completedAt)) === today).length;

  return (
    <div>
      <Title />
      {error && <div className="mb-5"><ErrorBanner message={error} onDismiss={() => setError("")} /></div>}
      <Figures
        items={[
          { name: "Needs attention", value: needs ? plural(needs, "thing") : "Nothing", note: late.length ? `${late.length} ${late.length === 1 ? "is" : "are"} late` : "Nothing is late", tone: late.length ? "text-loss" : undefined },
          { name: "Tasks today", href: "/planner/today", value: `${left} left`, note: `${done} done` },
          ...goalsFigure(goals),
          ...investments,
        ]}
      />
      <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
        <Card title="To sort out">
          {needs ? (
            <ul role="list" className="divide-y divide-line">
              {late.map((t) => <Need key={t.id} task={t} why={`Late since ${t.date === addDays(today, -1) ? "yesterday" : showDay(t.date!)}`} late action="Do it today" onAct={() => move(t, today)} />)}
              {urgent.map((t) => <Need key={t.id} task={t} why="Urgent, but it has no day" action="Plan today" onAct={() => move(t, today)} />)}
              {over.map((c) => (
                <li key={c.id} className="flex items-center gap-3 min-h-[68px] py-2 pl-5 pr-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-[550] text-fg">{c.name} over budget</p>
                    <p className="text-sm text-muted">{whole(c.spent)} of {whole(c.budget!)}</p>
                  </div>
                  <Link href="/money" className={`${ROW_BUTTON} inline-flex items-center`}>See spending</Link>
                </li>
              ))}
            </ul>
          ) : (
            <CardNote title="Nothing needs you">Late and urgent tasks will show here.</CardNote>
          )}
        </Card>
        <Card title="Goals" side="The line is your plan"><GoalList goals={goals} /></Card>
      </div>
    </div>
  );
}

function Need({ task, why, late = false, action, onAct }: { task: Task; why: string; late?: boolean; action: string; onAct: () => void }) {
  return (
    <li className="flex items-center gap-3 min-h-[68px] py-2 pl-5 pr-3">
      <button type="button" onClick={() => openTask(task)} className="flex-1 min-w-0 text-left">
        <span className="block text-[15px] font-[550] text-fg hover:underline underline-offset-4">{task.title}</span>
        <span className={`block text-sm ${late ? "text-loss" : "text-muted"}`}>{why}</span>
      </button>
      <button type="button" onClick={onAct} aria-label={`${action}: ${task.title}`} className={ROW_BUTTON}>{action}</button>
    </li>
  );
}

function Standing() {
  const { modules } = usePreferences();
  const [error, setError] = useState("");
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [goals, setGoals] = useState<(GoalLike & { id: string; title: string })[]>([]);
  const [netWorth, setNetWorth] = useState<{ total: number; investments: number } | null>(null);
  const money = useMonthMoney(setError);
  const investments = useInvestmentsFigure();
  const showGoals = modules.includes("goals");

  const load = useCallback(() => {
    Promise.all([getAccounts(), showGoals ? getGoals({ status: "ACTIVE" }) : [], getNetWorthHistory(2).catch(() => [])])
      .then(([list, active, history]) => {
        setAccounts(list);
        setGoals(active);
        setNetWorth(history[history.length - 1] ?? null);
      })
      .catch((e) => {
        setAccounts((a) => a ?? []);
        setError(e.message);
      });
  }, [showGoals]);
  useEffect(() => {
    load();
    window.addEventListener(TRANSACTIONS_CHANGED, load);
    return () => window.removeEventListener(TRANSACTIONS_CHANGED, load);
  }, [load]);

  if (!accounts) return <LoadingState message="Loading Home…" />;
  const left = money?.budget != null ? money.budget - money.spent : null;

  return (
    <div>
      <Title />
      {error && <div className="mb-5"><ErrorBanner message={error} onDismiss={() => setError("")} /></div>}
      <Figures
        items={[
          { name: "Net worth", value: whole(netWorth?.total ?? accounts.reduce((s, a) => s + (a.balance ?? 0), 0)), note: `Across ${plural(accounts.length, "account")}` },
          {
            name: "Spent this month", href: "/money", value: whole(money?.spent ?? 0),
            ...(left === null ? {} : { note: left < 0 ? `${whole(-left)} over budget` : `${whole(left)} left`, tone: left < 0 ? "text-loss" : undefined }),
          },
          ...goalsFigure(goals),
          ...investments,
        ]}
      />
      <div className="grid gap-4 items-start lg:grid-cols-2">
        <AccountsCard accounts={accounts} />
        {showGoals && <Card title="Goals" side="The line is your plan"><GoalList goals={goals} /></Card>}
        {modules.includes("habits") && <div className="lg:col-span-2"><HabitsCard today={localISO()} onError={setError} /></div>}
      </div>
    </div>
  );
}
