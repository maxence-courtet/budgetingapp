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
              <button type="button" onClick={() => load(true)} disabled={refreshing} className="flex items-center gap-1.5 h-9 px-3 text-sm font-medium text-muted rounded-xl hover:text-fg hover:bg-surface-2 disabled:opacity-50">
                <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} aria-hidden="true" /> {refreshing ? "Refreshing…" : "Refresh prices"}
              </button>
            )}
            <Link href="/investments/trades" className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-accent text-accent-ink rounded-xl hover:bg-accent-hover transition-colors">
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
          <div className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <nav aria-label="Investments" className="flex gap-5 text-sm overflow-x-auto [scrollbar-width:none]">
              {VIEWS.map((v) => (
                <Link key={v.id} href={address({ view: v.id })} scroll={false} aria-current={v.id === view ? "page" : undefined} className={`shrink-0 py-1 border-b-2 ${v.id === view ? "border-fg text-fg font-medium" : "border-transparent text-muted hover:text-fg"}`}>{v.label}</Link>
              ))}
            </nav>
            {data.accounts.length > 1 && view !== "target" && (
              <select aria-label="Account" value={account} onChange={(e) => router.replace(address({ account: e.target.value }), { scroll: false })} className="sm:ml-auto h-9 max-w-full rounded-lg border border-line-strong bg-surface px-2 text-sm">
                <option value="all">All accounts</option>
                {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}
          </div>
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
