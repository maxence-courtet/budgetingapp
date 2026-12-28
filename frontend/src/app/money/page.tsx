"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getAccounts, getTransactions } from "@/lib/api";
import { MONTH_NAMES } from "@/lib/constants";
import { localISO } from "@/lib/date";
import { whole } from "@/lib/investments";
import { isOver, loadMonthMoney, MonthMoney } from "@/lib/money";
import type { Account, Month, Transaction } from "@/lib/types";
import { AccountsCard } from "@/components/AccountsCard";
import { shortMoney } from "@/components/investments/charts";
import { NetWorthChart } from "@/components/NetWorthChart";
import { openQuickAdd, TRANSACTIONS_CHANGED } from "@/components/QuickAddTransaction";
import { TransactionList } from "@/components/TransactionList";
import { Card, CardNote, ROW_BUTTON } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Figures } from "@/components/ui/Figures";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProgressBar } from "@/components/ui/ProgressBar";

const LINK = "underline underline-offset-4 hover:text-fg";
const SHOWN = 12;

/** One month's money: what went out, what is left of its budget, and where it went. This month, or one picked in the graph. */
export default function MoneyPage() {
  const [picked, setPicked] = useState<string | null>(null);
  const [data, setData] = useState<{ months: Month[]; current: MonthMoney | null } | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [latest, setLatest] = useState<Transaction[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    Promise.all([loadMonthMoney(picked), getAccounts(), getTransactions({ limit: "6", sort: "date:desc", until: localISO() })])
      .then(([money, list, recent]) => {
        setError("");
        setData(money);
        setAccounts(list);
        setLatest(Array.isArray(recent) ? recent : recent.data ?? []);
      })
      .catch((e) => setError(e.message));
  }, [picked]);
  useEffect(() => {
    load();
    window.addEventListener(TRANSACTIONS_CHANGED, load);
    return () => window.removeEventListener(TRANSACTIONS_CHANGED, load);
  }, [load]);

  if (!data) return error ? <LoadFailed what="Your money" onRetry={load} /> : <LoadingState message="Loading your money…" />;

  const now = new Date();
  const { months, current } = data;
  const name = current ? `${MONTH_NAMES[current.month.month - 1]} ${current.month.year}` : `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}`;
  // "Usually": the average of the finished months before the one shown.
  const at = current ? months.indexOf(months.find((m) => m.id === current.month.id)!) : months.length;
  const before = months.slice(Math.max(0, at - SHOWN), at).filter((m) => (m.spending ?? 0) > 0);
  const usual = before.length > 1 ? before.reduce((s, m) => s + (m.spending ?? 0), 0) / before.length : null;
  const left = current?.budget != null ? current.budget - current.spent : null;
  const kept = current && current.income > 0 ? Math.round(((current.income - current.spent) / current.income) * 100) : null;

  return (
    <div className="space-y-4">
      <PageHeader title="Money" note={name} />
      {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}
      {current ? (
        <Figures
          items={[
            { name: "Spent", value: whole(current.spent), note: usual === null ? "Paid so far" : `Usually ${whole(usual)}` },
            left === null
              ? { name: "Budget left", value: "–", note: "No budget" }
              : { name: "Budget left", value: whole(Math.max(0, left)), note: left < 0 ? `${whole(-left)} over` : `of ${whole(current.budget!)}`, tone: left < 0 ? "text-loss" : undefined },
            { name: "Income", value: whole(current.income), note: kept === null ? "" : kept >= 0 ? `${kept}% not spent` : "Less than you spent" },
            { name: "Put aside", value: whole(current.putAside), note: "to other accounts" },
          ]}
        />
      ) : (
        <Figures items={[{ name: "Spent", value: whole(0), note: "Nothing recorded this month yet" }]} />
      )}

      {months.length > 1 && <Spending months={months} shown={current?.month.id ?? null} onPick={setPicked} />}

      <Card title="Where it went" side={current && <Link href={`/months/${current.month.id}`} className={LINK}>All of {MONTH_NAMES[current.month.month - 1]}</Link>}>
        {current?.categories.length ? <Categories money={current} /> : (
          <CardNote>
            Nothing spent yet. <button type="button" onClick={() => openQuickAdd()} className={LINK}>Add a transaction</button>
          </CardNote>
        )}
      </Card>

      <div className="grid gap-4 items-start lg:grid-cols-2">
        <AccountsCard accounts={accounts} />
        <Card title="Latest transactions" side={<Link href="/months" className={LINK}>All months</Link>}>
          {latest.length ? <TransactionList transactions={latest} onSelect={(tx) => openQuickAdd(tx)} /> : <CardNote>No transactions yet.</CardNote>}
        </Card>
      </div>
      <NetWorthChart />
    </div>
  );
}

/** A bar for each of the last twelve months; picking one shows that month on the whole page. */
function Spending({ months, shown, onPick }: { months: Month[]; shown: string | null; onPick: (id: string) => void }) {
  const list = months.slice(-SHOWN);
  const most = Math.max(1, ...list.map((m) => m.spending ?? 0));
  return (
    <Card title="Spending each month">
      <div className="grid gap-1 sm:gap-2 px-5 pt-5 pb-3" style={{ gridTemplateColumns: `repeat(${Math.max(6, list.length)}, minmax(0, 1fr))` }}>
        {list.map((m) => {
          const on = m.id === shown;
          const spent = m.spending ?? 0;
          return (
            <button key={m.id} type="button" onClick={() => onPick(m.id)} aria-pressed={on} aria-label={`${MONTH_NAMES[m.month - 1]} ${m.year}: ${whole(spent)}`} title={`${MONTH_NAMES[m.month - 1]} ${m.year}: ${whole(spent)}`} className={`group min-w-0 text-center text-[13px] ${on ? "font-semibold text-fg" : "text-muted hover:text-fg"}`}>
              <span className="flex flex-col justify-end gap-1 h-40 border-b border-line-strong">
                <span className="hidden sm:block">{shortMoney(spent)}</span>
                <span className={`planner-grow rounded-t-[4px] ${on ? "bg-[var(--chart-1)]" : "bg-[color-mix(in_oklab,var(--chart-1)_26%,var(--surface))] group-hover:bg-[color-mix(in_oklab,var(--chart-1)_40%,var(--surface))]"}`} style={{ height: `${(spent / most) * 84}%` }} />
              </span>
              <span className="block pt-1.5">{MONTH_NAMES[m.month - 1].slice(0, 3)}</span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function Categories({ money }: { money: MonthMoney }) {
  const router = useRouter();
  const budgeted = money.budget !== null;
  const most = Math.max(1, ...money.categories.map((c) => c.spent));
  const columns = budgeted ? "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_6.5rem_6.5rem]" : "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_6.5rem]";
  return (
    <>
      <div aria-hidden="true" className={`hidden sm:grid ${columns} gap-4 px-5 py-2.5 border-b border-line text-[13px] text-muted`}>
        <span>Category</span><span />
        <span className="text-right">Spent</span>
        {budgeted && <span className="text-right">Budget</span>}
      </div>
      <ul role="list" className="divide-y divide-line">
        {money.categories.map((c) => {
          const over = isOver(c);
          return (
            <li key={c.id} className={`grid ${columns} items-center gap-x-4 gap-y-1.5 min-h-12 px-5 py-2 text-[15px]`}>
              <span className="min-w-0 truncate font-[550] text-fg">{c.name}</span>
              <span className="order-last sm:order-none col-span-2 sm:col-span-1">
                <ProgressBar value={c.budget !== null ? (c.budget ? c.spent / c.budget : 1) : budgeted ? 0 : c.spent / most} late={over} />
              </span>
              <span className={`text-right ${over ? "font-semibold text-loss" : "font-[550] text-fg"}`}>
                {whole(c.spent)}
                {c.budget !== null && <span className="sm:hidden font-normal text-muted"> of {whole(c.budget)}</span>}
              </span>
              {budgeted && <span className="hidden sm:block text-right text-muted">{c.budget === null ? "None" : whole(c.budget)}</span>}
            </li>
          );
        })}
      </ul>
      {!budgeted && (
        <div className="flex items-center justify-between gap-4 pl-5 pr-3 py-2 border-t border-line text-sm text-muted">
          A budget shows what is left in each category.
          <button type="button" onClick={() => router.push("/budgets")} className={ROW_BUTTON}>Set one up</button>
        </div>
      )}
    </>
  );
}
