"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ListOrdered, RefreshCw } from "lucide-react";
import { InvestmentAccounts } from "@/components/InvestmentAccounts";
import { Analysis } from "@/components/investments/Analysis";
import { Holdings } from "@/components/investments/Holdings";
import { IncomeAndFees } from "@/components/investments/IncomeAndFees";
import { Overview } from "@/components/investments/Overview";
import { Sources } from "@/components/investments/Sources";
import { TargetMix } from "@/components/investments/TargetMix";
import { Tax } from "@/components/investments/Tax";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { LoadingState } from "@/components/ui/LoadingState";
import { ROW_BUTTON } from "@/components/ui/Card";
import { Tabs } from "@/components/ui/Tabs";
import { PageHeader } from "@/components/ui/PageHeader";
import { getInvestments } from "@/lib/api";
import type { Dashboard } from "@/lib/investments";

const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "holdings", label: "Holdings" },
  { id: "analysis", label: "Analysis" },
  { id: "income", label: "Income and fees" },
  { id: "tax", label: "Tax" },
  { id: "target", label: "Target mix" },
  { id: "sources", label: "Sources" },
];

export default function InvestmentsPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading your investments…" />}>
      <Investments />
    </Suspense>
  );
}

/** The address holds the view and the account, so back and reload work. */
function Investments() {
  const params = useSearchParams();
  const router = useRouter();
  const [data, setData] = useState<Dashboard | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (refresh = false) => {
    setRefreshing(refresh);
    setError("");
    try {
      setData(await getInvestments(refresh));
      setFailed(false);
    } catch (e) {
      setFailed(true);
      setError(`Prices weren’t refreshed. ${(e as Error).message}`);
    } finally {
      setRefreshing(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!data) return failed ? <LoadFailed what="Your investments" onRetry={() => load()} /> : <LoadingState message="Loading your investments…" />;

  const view = VIEWS.some((v) => v.id === params.get("view")) ? params.get("view")! : "overview";
  const account = data.accounts.some((a) => a.id === params.get("account")) ? params.get("account")! : "all";
  const address = (to: { view?: string; account?: string }) => {
    const next = { view, account, ...to };
    const query = new URLSearchParams({ ...(next.view !== "overview" ? { view: next.view } : {}), ...(next.account !== "all" ? { account: next.account } : {}) }).toString();
    return `/investments${query ? `?${query}` : ""}`;
  };
  const started = data.holdings.length > 0 || data.views.all.value !== 0 || data.views.all.putIn !== 0;

  return (
    <div>
      <PageHeader
        title="Investments"
        action={
          <>
            {started && (
              <button type="button" onClick={() => load(true)} disabled={refreshing} className="flex items-center gap-1.5 h-10 px-3 text-sm font-medium text-muted rounded-xl hover:text-fg hover:bg-surface-2 disabled:opacity-50">
                <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} aria-hidden="true" /> {refreshing ? "Refreshing…" : "Refresh prices"}
              </button>
            )}
            <Link href="/investments/trades" className={`${ROW_BUTTON} flex items-center gap-1.5`}>
              <ListOrdered size={16} aria-hidden="true" /> Trades
            </Link>
          </>
        }
      />
      {error && <div className="mb-5"><ErrorBanner message={error} onDismiss={() => setError("")} /></div>}
      {!started ? (
        <InvestmentAccounts accounts={data.accounts} onChange={() => load()} />
      ) : (
        <>
          <Tabs label="Investments" items={VIEWS.map((v) => ({ href: address({ view: v.id }), label: v.label, current: v.id === view }))} />
          {data.accounts.length > 1 && view !== "target" && (
            <div role="group" aria-label="Account" className="mb-5 -ml-1 flex flex-wrap gap-0.5">
              {[{ id: "all", name: "All accounts" }, ...data.accounts].map((a) => (
                <button key={a.id} type="button" aria-pressed={a.id === account} onClick={() => router.replace(address({ account: a.id }), { scroll: false })} className={`h-9 px-3 rounded-lg text-sm ${a.id === account ? "bg-surface-2 font-semibold text-fg" : "text-muted hover:bg-surface-2 hover:text-fg"}`}>{a.name}</button>
              ))}
            </div>
          )}
          {view === "overview" && <Overview data={data} account={account} onChange={() => load()} />}
          {view === "holdings" && <Holdings data={data} account={account} />}
          {view === "analysis" && <Analysis data={data} account={account} />}
          {view === "income" && <IncomeAndFees data={data} account={account} />}
          {view === "tax" && <Tax key={account} data={data} account={account} />}
          {view === "sources" && <Sources key={account} data={data} account={account} />}
          {view === "target" && <TargetMix key={JSON.stringify(data.settings)} data={data} onSaved={() => load()} />}
        </>
      )}
    </div>
  );
}
