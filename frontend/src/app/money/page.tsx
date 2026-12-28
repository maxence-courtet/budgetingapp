"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getAccounts, getMonth, updateTransactionStatus } from "@/lib/api";
import { MONTH_NAMES } from "@/lib/constants";
import { localISO } from "@/lib/date";
import { whole } from "@/lib/investments";
import { CategoryMoney, isOver, loadReview, MonthMoney, USUAL_MONTHS } from "@/lib/money";
import type { Account, Month, Transaction } from "@/lib/types";
import { AccountsCard } from "@/components/AccountsCard";
import { openQuickAdd, TRANSACTIONS_CHANGED } from "@/components/QuickAddTransaction";
import { TransactionList } from "@/components/TransactionList";
import { Card, CardNote, ROW_BUTTON } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProgressBar } from "@/components/ui/ProgressBar";

const LINK = "underline underline-offset-4 hover:text-fg";
const ARROW = "w-9 h-10 flex items-center justify-center rounded-lg text-muted hover:text-fg hover:bg-surface-2 disabled:opacity-30 disabled:hover:bg-transparent";
const nameOf = (m: Month) => `${MONTH_NAMES[m.month - 1]} ${m.year}`;

async function read(id: string | null) {
  const [money, accounts] = await Promise.all([loadReview(id), getAccounts() as Promise<Account[]>]);
  const month: Month | null = money.current && (await getMonth(money.current.month.id));
  const today = localISO();
  const open = (month?.transactions ?? []).filter((t) => (t.status === "PLANNED" || t.status === "PENDING") && t.date.slice(0, 10) <= today);
  return { ...money, accounts, open };
}

/** The monthly look back: is everything in, and which category needs less next month? */
export default function MoneyPage() {
  const [picked, setPicked] = useState<string | null>(null);
  const [data, setData] = useState<Awaited<ReturnType<typeof read>> | null>(null);
  const [error, setError] = useState("");

  const wanted = useRef<string | null>(null);
  const load = useCallback(
    () =>
      read(picked)
        // A slower answer for a month left behind must not replace the one on screen.
        .then((next) => {
          if (wanted.current !== picked) return;
          setError("");
          setData(next);
        })
        .catch((e) => setError(e.message)),
    [picked],
  );
  useEffect(() => {
    wanted.current = picked;
    load();
    window.addEventListener(TRANSACTIONS_CHANGED, load);
    return () => window.removeEventListener(TRANSACTIONS_CHANGED, load);
  }, [load, picked]);

  if (!data) return error ? <LoadFailed what="Your money" onRetry={load} /> : <LoadingState message="Loading your money…" />;

  const { months, current, open, accounts } = data;
  const at = current ? months.findIndex((m) => m.id === current.month.id) : -1;

  async function paid(t: Transaction) {
    try {
      await updateTransactionStatus(t.id, "PAID");
      await load();
    } catch (e) {
      setError(`It wasn’t marked as paid. ${(e as Error).message}`);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Money"
        action={
          <>
            {current && (
              <div role="group" aria-label="Month" className="flex items-center">
                <button type="button" aria-label="Month before" disabled={at <= 0} onClick={() => setPicked(months[at - 1].id)} className={ARROW}><ChevronLeft size={18} aria-hidden="true" /></button>
                <select aria-label="Month" value={current.month.id} onChange={(e) => setPicked(e.target.value)} className="h-10 px-2 rounded-lg bg-surface text-[15px] font-semibold text-fg text-center cursor-pointer">
                  {[...months].reverse().map((m) => <option key={m.id} value={m.id}>{nameOf(m)}</option>)}
                </select>
                <button type="button" aria-label="Month after" disabled={at >= months.length - 1} onClick={() => setPicked(months[at + 1].id)} className={ARROW}><ChevronRight size={18} aria-hidden="true" /></button>
              </div>
            )}
            <button type="button" onClick={() => openQuickAdd()} className={`${ROW_BUTTON} max-sm:hidden`}>Add transaction</button>
          </>
        }
      />
      {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}

      {open.length > 0 && (
        <Card title="Still to confirm" side="Planned, but not marked as paid">
          <TransactionList transactions={open} onSelect={(t) => openQuickAdd(t)} onStatusCycle={paid} />
        </Card>
      )}

      <Card title="Spending by category" side={current && <Link href={`/months/${current.month.id}`} className={LINK}>All transactions</Link>}>
        {current?.categories.length ? <Categories money={current} /> : (
          <CardNote>
            Nothing spent yet. <button type="button" onClick={() => openQuickAdd()} className={LINK}>Add a transaction</button>
          </CardNote>
        )}
      </Card>

      <AccountsCard accounts={accounts} />
    </div>
  );
}

const CELL = "hidden sm:block text-right";

/** Over budget first, then the largest. Without a budget, "usual" is what there is to compare with. */
function Categories({ money }: { money: MonthMoney }) {
  const budgeted = money.budget !== null;
  const usual = money.categories.some((c) => c.usual !== undefined);
  const rows = [...money.categories].sort((a, b) => Number(isOver(b)) - Number(isOver(a)));
  const most = Math.max(1, ...rows.map((c) => c.spent));
  const usualTotal = rows.reduce((s, c) => s + (c.usual ?? 0), 0);
  const grid = { gridTemplateColumns: `minmax(0,1.1fr) minmax(0,1fr) ${"6.5rem ".repeat(1 + (budgeted ? 2 : 0) + (usual ? 1 : 0))}` };
  const row = "flex flex-wrap sm:grid items-center gap-x-4 gap-y-1.5 px-5 py-2";
  const left = money.income - money.spent - money.putAside;
  const gap = (n: number) => (n < 0 ? `${whole(-n)} over` : whole(n));
  return (
    <>
      <div aria-hidden="true" style={grid} className="hidden sm:grid gap-x-4 px-5 py-2.5 border-b border-line text-[13px] text-muted">
        <span>Category</span><span />
        <span className="text-right">Spent</span>
        {budgeted && <><span className="text-right">Budget</span><span className="text-right">Left</span></>}
        {usual && <span className="text-right" title={`Average of up to ${USUAL_MONTHS} months before`}>Usual</span>}
      </div>
      <ul role="list" className="divide-y divide-line">
        {rows.map((c) => {
          const over = isOver(c);
          return (
            <li key={c.id} style={grid} className={`${row} min-h-12 text-[15px]`}>
              <span className="flex-1 min-w-0 truncate font-[550] text-fg">{c.name}</span>
              <span className="order-last sm:order-none basis-full">
                <ProgressBar value={c.budget !== null ? (c.budget ? c.spent / c.budget : 1) : budgeted ? 0 : c.spent / most} late={over} />
              </span>
              <span className={`text-right ${over ? "font-semibold text-loss" : "font-[550] text-fg"}`}>
                {whole(c.spent)}
                <Beside row={c} />
              </span>
              {budgeted && <span className={`${CELL} text-muted`}>{c.budget === null ? "None" : whole(c.budget)}</span>}
              {budgeted && <span className={`${CELL} ${over ? "font-semibold text-loss" : "text-fg"}`}>{c.budget === null ? "–" : gap(c.budget - c.spent)}</span>}
              {usual && <span className={`${CELL} text-muted`}>{whole(c.usual ?? 0)}</span>}
            </li>
          );
        })}
        <li style={grid} className={`${row} min-h-12 text-[15px] font-semibold text-fg`}>
          <span className="flex-1">Total</span><span className="hidden sm:block" />
          <span className="text-right">{whole(money.spent)}{budgeted && <span className="sm:hidden font-normal text-muted"> of {whole(money.budget!)}</span>}</span>
          {budgeted && <span className={CELL}>{whole(money.budget!)}</span>}
          {budgeted && <span className={`${CELL} ${money.budget! < money.spent ? "text-loss" : ""}`}>{gap(money.budget! - money.spent)}</span>}
          {usual && <span className={CELL}>{whole(usualTotal)}</span>}
        </li>
      </ul>
      {money.income > 0 && (
        <p className="px-5 py-3.5 border-t border-line text-[15px] text-muted">
          {left >= 0
            ? <><strong className="font-semibold text-fg">{whole(left)} not used yet</strong>, of {whole(money.income)} income{money.putAside > 0 && `, after moving ${whole(money.putAside)} to other accounts`}. You could save or invest it.</>
            : <><strong className="font-semibold text-loss">{whole(-left)} more went out than came in</strong>, with {whole(money.income)} income{money.putAside > 0 && ` and ${whole(money.putAside)} moved to other accounts`}.</>}
        </p>
      )}
      {!budgeted && (
        <div className="flex items-center justify-between gap-4 pl-5 pr-3 py-2 border-t border-line text-sm text-muted">
          With a budget, you see what is left in each category.
          <Link href="/budgets" className={`${ROW_BUTTON} inline-flex items-center`}>Set one up</Link>
        </div>
      )}
    </>
  );
}

/** On phones the columns fold into the amount. */
function Beside({ row: c }: { row: CategoryMoney }) {
  const text = c.budget !== null ? ` of ${whole(c.budget)}` : c.usual !== undefined ? `, usually ${whole(c.usual)}` : "";
  return text && <span className="sm:hidden font-normal text-muted">{text}</span>;
}
