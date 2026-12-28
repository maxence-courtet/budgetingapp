"use client";

import { localISO } from "@/lib/date";
import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Plus, Pencil, Trash2 } from "lucide-react";
import {
  getFxRate,
  getMarketPrice,
  getTrades,
  getAccounts,
  createTrade,
  updateTrade,
  deleteTrade,
} from "@/lib/api";
import { fmt, fmtIn } from "@/lib/format";
import { CURRENCIES } from "@/lib/currencies";
import { usePreferences } from "@/components/PreferencesProvider";
import { LoadingState } from "@/components/ui/LoadingState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDelete } from "@/components/ui/ConfirmDelete";
import { PageHeader } from "@/components/ui/PageHeader";

// ─── Types ──────────────────────────────────────────────────────────────────

interface Account {
  id: string;
  name: string;
  type: string;
}

interface Trade {
  id: string;
  ticker: string;
  assetType: string;
  tradeType: string;
  quantity: number;
  pricePerUnit: number;
  fees: number;
  tax: number;
  /** Currency of price and fees; null = the user's currency. */
  currency: string | null;
  /** 1 unit of `currency` in the user's currency on the trade date. */
  fxRate: number | null;
  date: string;
  notes?: string;
  account: { id: string; name: string };
}

// ─── Constants ───────────────────────────────────────────────────────────────

const ASSET_TYPES = ["STOCK", "ETF", "CRYPTO", "OTHER"] as const;

/** What can be recorded. `units`: about units of an investment. `sign`: what it does to the account's cash. */
const KINDS: Record<string, { label: string; units?: boolean; ticker?: boolean; tax?: boolean; sign: 1 | -1 | 0; note?: string }> = {
  BUY: { label: "Buy", units: true, ticker: true, sign: -1 },
  SELL: { label: "Sell", units: true, ticker: true, sign: 1 },
  DIVIDEND: { label: "Dividend", ticker: true, tax: true, sign: 1 },
  REWARD: { label: "Reward in units", units: true, ticker: true, sign: 0, note: "Staking, yield or bonus paid in coins or shares. It counts as income at that day’s price." },
  INCOME: { label: "Other income", tax: true, sign: 1, note: "Interest, for example. Say what it is under Notes." },
  FEE: { label: "Account fee", sign: -1, note: "Custody, for example. A trade’s own fees go on the trade." },
  DEPOSIT: { label: "Deposit", sign: 1, note: "Money from outside Hive. If it came from one of your accounts here, record a transfer instead." },
  WITHDRAWAL: { label: "Withdrawal", sign: -1, note: "Money that left Hive. If it went to one of your accounts here, record a transfer instead." },
};
const kindOf = (type: string) => KINDS[type] ?? KINDS.BUY;

/** A fresh form; the date is today in the user's timezone, computed when the form is reset. */
const blankForm = () => ({
  ticker: "",
  assetType: "STOCK",
  tradeType: "BUY",
  accountId: "",
  date: localISO(),
  quantity: "",
  pricePerUnit: "",
  fees: "",
  tax: "",
  /** "" = the user's own currency. */
  currency: "",
  fxRate: "",
  notes: "",
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** What moved: a buy's cost with its fees, what a sell or a dividend brought in after fees and tax, or the amount. */
function totalOf(tradeType: string, quantity: number, price: number, fees: number, tax: number) {
  const gross = quantity * price;
  return tradeType === "BUY" ? gross + fees : gross - fees - tax;
}
const entries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;
const number = (s: string) => parseFloat(s || "0") || 0;
/** An entry about cash is one unit of its amount. */
const formTotal = (f: TradeForm) => {
  const k = kindOf(f.tradeType);
  if (!f.pricePerUnit || (k.units && !f.quantity)) return null;
  return totalOf(f.tradeType, k.units ? number(f.quantity) : 1, number(f.pricePerUnit), k.units ? number(f.fees) : 0, k.tax ? number(f.tax) : 0);
};
/** The fields of an entry for the API; those its kind doesn't have are left at nothing. */
function entryFields(f: TradeForm) {
  const k = kindOf(f.tradeType);
  return {
    tradeType: f.tradeType,
    ticker: k.ticker ? f.ticker.trim().toUpperCase() : "",
    assetType: k.ticker ? f.assetType : "OTHER",
    quantity: k.units ? number(f.quantity) : 1,
    pricePerUnit: number(f.pricePerUnit),
    fees: k.units ? number(f.fees) : 0,
    tax: k.tax ? number(f.tax) : 0,
  };
}

type TradeForm = ReturnType<typeof blankForm>;

const inputCls =
  "w-full border border-line-strong rounded-xl px-3 py-2 text-sm bg-surface text-fg focus:outline-none focus:ring-2 focus:ring-accent";
const labelCls = "block text-sm font-medium text-muted mb-1";

function formValid(f: TradeForm) {
  const k = kindOf(f.tradeType);
  return Boolean((!k.ticker || f.ticker.trim()) && (!k.units || f.quantity) && f.pricePerUnit && (!f.currency || parseFloat(f.fxRate) > 0));
}

/** Currency fields for the API: the user's own currency is sent as is, a foreign one with its rate. */
function moneyFields(f: TradeForm, base: string) {
  return f.currency && f.currency !== base
    ? { currency: f.currency, fxRate: parseFloat(f.fxRate) }
    : { currency: base, fxRate: null };
}

/** The fields of a trade, shared by the new-trade card and the edit card. One column on phones. */
function TradeFields({
  idPrefix,
  form,
  setForm,
  accounts,
  showAccountTip,
}: {
  idPrefix: string;
  form: TradeForm;
  setForm: (fn: (f: TradeForm) => TradeForm) => void;
  accounts: Account[];
  showAccountTip: boolean;
}) {
  const set = (key: keyof TradeForm) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const { currency: base } = usePreferences();
  const tradeCurrency = form.currency || base;
  const foreign = tradeCurrency !== base;
  const [fxNote, setFxNote] = useState("");
  // An existing trade opens with its saved rate; only a change of currency or date looks it up again.
  const keepSavedRate = useRef(Boolean(form.fxRate));

  // Look up the exchange rate for the trade date whenever the currency or the date changes.
  useEffect(() => {
    if (!foreign || !form.date) return;
    if (keepSavedRate.current) {
      keepSavedRate.current = false;
      return;
    }
    let cancelled = false;
    setFxNote("Looking up the rate…");
    getFxRate(tradeCurrency, form.date)
      .then((r: { rate: number }) => {
        if (cancelled) return;
        setForm((f) => ({ ...f, fxRate: String(Number(r.rate.toFixed(6))) }));
        setFxNote(`Rate on ${form.date}. Change it to match your broker's.`);
      })
      .catch(() => !cancelled && setFxNote("No rate found automatically: enter your broker's rate."));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeCurrency, form.date, foreign]);

  // A ticker's own currency (e.g. USD for AAPL) becomes the trade's currency, unless one was picked.
  function guessCurrency() {
    const ticker = form.ticker.trim();
    if (!ticker || form.currency) return;
    getMarketPrice(ticker)
      .then((q: { currency?: string }) => {
        const c = q.currency === "GBp" || q.currency === "GBX" ? "GBP" : q.currency?.toUpperCase();
        if (c && /^[A-Z]{3}$/.test(c)) setForm((f) => (f.currency ? f : { ...f, currency: c === base ? "" : c }));
      })
      .catch(() => undefined);
  }
  const total = formTotal(form);
  const kind = kindOf(form.tradeType);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      <div>
        <label htmlFor={`${idPrefix}-tradeType`} className={labelCls}>Kind</label>
        <select id={`${idPrefix}-tradeType`} value={form.tradeType} onChange={set("tradeType")} className={inputCls}>
          {Object.entries(KINDS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        {kind.note && <p className="mt-1 text-xs text-muted">{kind.note}</p>}
      </div>

      {kind.ticker && (
        <div>
          <label htmlFor={`${idPrefix}-ticker`} className={labelCls}>Ticker</label>
          <input
            id={`${idPrefix}-ticker`}
            type="text"
            autoCapitalize="characters"
            value={form.ticker}
            onChange={(e) => setForm((f) => ({ ...f, ticker: e.target.value.toUpperCase() }))}
            onBlur={guessCurrency}
            className={inputCls}
            placeholder="e.g. AAPL"
          />
        </div>
      )}

      {kind.ticker && (
        <div>
          <label htmlFor={`${idPrefix}-assetType`} className={labelCls}>Asset type</label>
          <select id={`${idPrefix}-assetType`} value={form.assetType} onChange={set("assetType")} className={inputCls}>
            {ASSET_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
      )}

      {kind.units && (
        <div>
          <label htmlFor={`${idPrefix}-quantity`} className={labelCls}>Quantity</label>
          <input
            id={`${idPrefix}-quantity`}
            type="number"
            inputMode="decimal"
            min="0"
            step="0.000001"
            value={form.quantity}
            onChange={set("quantity")}
            className={inputCls}
            placeholder="0"
          />
        </div>
      )}

      <div>
        <label htmlFor={`${idPrefix}-price`} className={labelCls}>{kind.units ? "Price per unit" : kind.tax ? "Amount before tax" : "Amount"}</label>
        <input
          id={`${idPrefix}-price`}
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={form.pricePerUnit}
          onChange={set("pricePerUnit")}
          className={inputCls}
          placeholder="0.00"
        />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-currency`} className={labelCls}>Currency</label>
        <select
          id={`${idPrefix}-currency`}
          value={tradeCurrency}
          onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value === base ? "" : e.target.value, fxRate: "" }))}
          className={inputCls}
        >
          {(CURRENCIES.some((c) => c.code === tradeCurrency) ? CURRENCIES : [{ code: tradeCurrency, name: "" }, ...CURRENCIES]).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code}
              {c.code === base ? " (yours)" : ""}
            </option>
          ))}
        </select>
      </div>

      {foreign && (
        <div>
          <label htmlFor={`${idPrefix}-fx`} className={labelCls}>
            1 {tradeCurrency} in {base}
          </label>
          <input
            id={`${idPrefix}-fx`}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={form.fxRate}
            onChange={set("fxRate")}
            className={inputCls}
            placeholder="Exchange rate"
          />
          {fxNote && <p className="mt-1 text-xs text-muted">{fxNote}</p>}
        </div>
      )}

      {kind.tax && (
        <div>
          <label htmlFor={`${idPrefix}-tax`} className={labelCls}>
            Tax withheld <span className="text-faint font-normal">(optional)</span>
          </label>
          <input
            id={`${idPrefix}-tax`}
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={form.tax}
            onChange={set("tax")}
            className={inputCls}
            placeholder="0.00"
          />
        </div>
      )}

      {kind.units && (
        <div>
          <label htmlFor={`${idPrefix}-fees`} className={labelCls}>
            Fees <span className="text-faint font-normal">(optional)</span>
          </label>
          <input
            id={`${idPrefix}-fees`}
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={form.fees}
            onChange={set("fees")}
            className={inputCls}
            placeholder="0.00"
          />
        </div>
      )}

      <div>
        <label htmlFor={`${idPrefix}-date`} className={labelCls}>Date</label>
        <input id={`${idPrefix}-date`} type="date" value={form.date} onChange={set("date")} className={inputCls} />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-accountId`} className={labelCls}>Account</label>
        <select id={`${idPrefix}-accountId`} value={form.accountId} onChange={set("accountId")} className={inputCls}>
          <option value="">Choose an account</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        {showAccountTip && (
          <p className="mt-1 text-xs text-muted">
            Trades go in an investment account. Set an account&apos;s type to Investment on the{" "}
            <Link href="/accounts" className="text-accent-text underline">Accounts page</Link>, or create one on the{" "}
            <Link href="/investments" className="text-accent-text underline">Investments page</Link>.
          </p>
        )}
      </div>

      <div>
        <label htmlFor={`${idPrefix}-notes`} className={labelCls}>
          Notes <span className="text-faint font-normal">(optional)</span>
        </label>
        <input
          id={`${idPrefix}-notes`}
          type="text"
          value={form.notes}
          onChange={set("notes")}
          className={inputCls}
          placeholder="Optional notes"
        />
      </div>

      <p className="sm:col-span-2 lg:col-span-3 text-sm text-muted" aria-live="polite">
        {kind.sign > 0 ? "Added to the account's cash" : kind.sign < 0 ? "Taken from the account's cash" : "Counted as income"}{" "}
        <span className="font-mono font-semibold text-fg">{total == null || isNaN(total) ? "—" : fmtIn(total, tradeCurrency)}</span>
        {foreign && total != null && !isNaN(total) && parseFloat(form.fxRate) > 0 && (
          <span className="font-mono text-fg-2"> = {fmt(total * parseFloat(form.fxRate))}</span>
        )}
      </p>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function TradesPage() {
  const { currency: baseCurrency } = usePreferences();
  const [trades, setTrades] = useState<Trade[]>([]);
  const [filterTicker, setFilterTicker] = useState("");
  const [filterAccount, setFilterAccount] = useState("");
  const [filterType, setFilterType] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(blankForm());

  // Inline edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState(blankForm());

  // Delete confirmation
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // ── Data loading ──────────────────────────────────────────────────────────

  const loadData = useCallback(async () => {
    setError("");
    try {
      const [tradesData, accountsData] = await Promise.all([
        getTrades(),
        getAccounts(),
      ]);
      setTrades(Array.isArray(tradesData) ? tradesData : []);
      setAccounts(Array.isArray(accountsData) ? accountsData : []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Trades go in investment accounts only.
  const investmentOnly = accounts.filter((a) => String(a.type).toLowerCase() === "investment");
  const investmentAccounts = investmentOnly;

  // Opened from an account on the Investments page (?account=…): start a trade in that account.
  // With a single investment account, preselect it.
  useEffect(() => {
    if (!investmentOnly.length) return;
    const wanted = new URLSearchParams(window.location.search).get("account");
    const pick = investmentOnly.find((a) => a.id === wanted)?.id ?? (investmentOnly.length === 1 ? investmentOnly[0].id : "");
    if (wanted) setShowCreate(true);
    if (pick) setForm((f) => (f.accountId ? f : { ...f, accountId: pick }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts]);

  // ── Create ────────────────────────────────────────────────────────────────

  const resetCreateForm = () => {
    setForm(blankForm());
    setShowCreate(false);
  };

  const handleCreate = async () => {
    if (!formValid(form)) return;
    setSaving(true);
    setError("");
    try {
      await createTrade({
        ...entryFields(form),
        accountId: form.accountId || undefined,
        date: form.date,
        ...moneyFields(form, baseCurrency),
        notes: form.notes.trim() || undefined,
      });
      resetCreateForm();
      await loadData();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Edit ──────────────────────────────────────────────────────────────────

  const startEdit = (trade: Trade) => {
    setEditingId(trade.id);
    setEditForm({
      ticker: trade.ticker,
      assetType: trade.assetType,
      tradeType: trade.tradeType,
      accountId: trade.account?.id ?? "",
      date: trade.date?.slice(0, 10) ?? "",
      quantity: String(trade.quantity),
      pricePerUnit: String(trade.pricePerUnit),
      fees: String(trade.fees ?? 0),
      tax: String(trade.tax ?? 0),
      currency: trade.currency && trade.currency !== baseCurrency ? trade.currency : "",
      fxRate: trade.fxRate != null ? String(trade.fxRate) : "",
      notes: trade.notes ?? "",
    });
    setShowCreate(false);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm(blankForm());
  };

  const handleUpdate = async () => {
    if (!editingId || !formValid(editForm)) return;
    setSaving(true);
    setError("");
    try {
      await updateTrade(editingId, {
        ...entryFields(editForm),
        accountId: editForm.accountId || undefined,
        date: editForm.date,
        ...moneyFields(editForm, baseCurrency),
        notes: editForm.notes.trim() || null, // null clears the note
      });
      cancelEdit();
      await loadData();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Delete ────────────────────────────────────────────────────────────────

  const handleDelete = async (id: string) => {
    setError("");
    try {
      await deleteTrade(id);
      setDeleteConfirm(null);
      await loadData();
    } catch (e: any) {
      setDeleteConfirm(null);
      setError(e.message);
    }
  };

  const visibleTrades = trades.filter(
    (t) =>
      (!filterType || t.tradeType === filterType) &&
      (!filterTicker.trim() || t.ticker.includes(filterTicker.trim().toUpperCase())) &&
      (!filterAccount || t.account?.id === filterAccount)
  );

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) return <LoadingState message="Loading trades…" />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Trades"
        back={{ href: "/investments", label: "Investments" }}
        action={
          !showCreate && !editingId ? (
            <button
              onClick={() => {
                resetCreateForm();
                setShowCreate(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-accent text-accent-ink rounded-xl hover:bg-accent-hover transition-colors"
            >
              <Plus size={16} aria-hidden="true" />
              New entry
            </button>
          ) : null
        }
      />

      {error && (
        <ErrorBanner message={error} onDismiss={() => setError("")} />
      )}

      {showCreate && (
        <section aria-labelledby="new-trade-h" className="bg-surface border border-line rounded-2xl p-4 sm:p-6">
          <h2 id="new-trade-h" className="text-base font-semibold text-fg mb-4">New entry</h2>
          <TradeFields
            idPrefix="create"
            form={form}
            setForm={setForm}
            accounts={investmentAccounts}
            showAccountTip={investmentOnly.length === 0}
          />
          <div className="flex gap-2 mt-5">
            <button
              onClick={handleCreate}
              disabled={saving || !formValid(form)}
              className="flex-1 sm:flex-none px-4 py-2 text-sm font-medium bg-accent text-accent-ink rounded-xl hover:bg-accent-hover disabled:opacity-50 transition-colors"
            >
              {saving ? "Saving…" : "Save entry"}
            </button>
            <button
              onClick={resetCreateForm}
              className="flex-1 sm:flex-none px-4 py-2 text-sm font-medium border border-line-strong text-fg-2 rounded-xl hover:bg-surface-2 transition-colors"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {trades.length === 0 ? (
        !showCreate && (
          <EmptyState
            message="No trades, deposits or dividends recorded yet."
            cta={{
              label: "Add your first entry",
              onClick: () => {
                resetCreateForm();
                setShowCreate(true);
              },
            }}
          />
        )
      ) : (
        <section aria-label="Trade log" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex-1 min-w-[8rem] sm:flex-none">
              <span className="sr-only">Filter by ticker</span>
              <input
                type="search"
                value={filterTicker}
                onChange={(e) => setFilterTicker(e.target.value)}
                placeholder="Ticker"
                className="block w-full sm:w-40 border border-line-strong rounded-xl px-3 py-2 text-sm bg-surface text-fg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="flex-1 min-w-[8rem] sm:flex-none">
              <span className="sr-only">Filter by account</span>
              <select
                value={filterAccount}
                onChange={(e) => setFilterAccount(e.target.value)}
                className="block w-full sm:w-52 border border-line-strong rounded-xl px-3 py-2 text-sm bg-surface text-fg focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="">All accounts</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
            {new Set(trades.map((t) => t.tradeType)).size > 1 && (
              <label className="flex-1 min-w-[8rem] sm:flex-none">
                <span className="sr-only">Filter by kind</span>
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="block w-full sm:w-44 border border-line-strong rounded-xl px-3 py-2 text-sm bg-surface text-fg focus:outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value="">All kinds</option>
                  {Object.entries(KINDS).filter(([k]) => trades.some((t) => t.tradeType === k)).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </label>
            )}
            <span className="w-full sm:w-auto sm:ml-auto text-xs text-muted">
              {visibleTrades.length === trades.length
                ? entries(trades.length)
                : `${visibleTrades.length} of ${entries(trades.length)}`}
            </span>
          </div>

          <div className="bg-surface border border-line rounded-2xl overflow-hidden">
            {visibleTrades.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted">Nothing matches these filters.</p>
            ) : (
              <ul role="list" className="divide-y divide-line">
                {visibleTrades.map((trade) => {
                  const date = new Date(trade.date);
                  const kind = kindOf(trade.tradeType);
                  const what = trade.ticker || trade.notes || kind.label;
                  const total = totalOf(trade.tradeType, trade.quantity, trade.pricePerUnit, trade.fees ?? 0, trade.tax ?? 0);

                  if (editingId === trade.id) {
                    return (
                      <li key={trade.id} className="p-4 sm:p-5 bg-surface-2/50">
                        <h3 className="text-sm font-semibold text-fg mb-4">Edit {what}</h3>
                        <TradeFields
                          idPrefix={`edit-${trade.id}`}
                          form={editForm}
                          setForm={setEditForm}
                          accounts={investmentAccounts}
                          showAccountTip={false}
                        />
                        <div className="flex flex-wrap items-center gap-2 mt-5">
                          <button
                            onClick={handleUpdate}
                            disabled={saving || !formValid(editForm)}
                            className="px-4 py-2 text-sm font-medium bg-accent text-accent-ink rounded-xl hover:bg-accent-hover disabled:opacity-50 transition-colors"
                          >
                            {saving ? "Saving…" : "Save"}
                          </button>
                          <button
                            onClick={cancelEdit}
                            className="px-4 py-2 text-sm font-medium border border-line-strong text-fg-2 rounded-xl hover:bg-surface-2 transition-colors"
                          >
                            Cancel
                          </button>
                          <div className="ml-auto">
                            {deleteConfirm === trade.id ? (
                              <ConfirmDelete
                                label="Delete this entry?"
                                onConfirm={() => handleDelete(trade.id)}
                                onCancel={() => setDeleteConfirm(null)}
                              />
                            ) : (
                              <button
                                onClick={() => setDeleteConfirm(trade.id)}
                                aria-label={`Delete ${what}`}
                                className="flex items-center gap-1.5 h-9 px-3 text-sm font-medium text-neg rounded-xl hover:bg-surface-2 transition-colors"
                              >
                                <Trash2 size={15} aria-hidden="true" />
                                <span className="hidden sm:inline">Delete</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  }

                  return (
                    <li key={trade.id}>
                      <button
                        type="button"
                        onClick={() => startEdit(trade)}
                        aria-label={`Edit ${kind.label.toLowerCase()}${what === kind.label ? "" : `, ${what},`} on ${trade.date?.slice(0, 10)}`}
                        className="w-full flex items-center gap-3 px-3 sm:px-4 py-3 text-left hover:bg-surface-2 transition-colors"
                      >
                        <span className="w-11 shrink-0 text-center leading-none">
                          <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-muted">
                            {date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}
                          </span>
                          <span className="block mt-1 text-[17px] font-semibold text-fg">
                            {date.toLocaleDateString("en-US", { day: "numeric", timeZone: "UTC" })}
                          </span>
                          <span className="block mt-0.5 font-mono text-[10px] text-faint">{date.getUTCFullYear()}</span>
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2">
                            <span
                              className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-medium ${
                                trade.tradeType === "BUY" ? "bg-green-100 text-green-700" : trade.tradeType === "SELL" ? "bg-red-100 text-red-700" : "bg-surface-2 text-fg-2"
                              }`}
                            >
                              {kind.label}
                            </span>
                            <span className="text-[15px] font-semibold text-fg truncate">{what === kind.label ? "" : what}</span>
                            <span className="hidden sm:inline text-xs text-faint">{trade.ticker && trade.assetType}</span>
                          </span>
                          <span className="block mt-0.5 text-xs text-muted truncate">
                            {kind.units ? <>{trade.quantity.toLocaleString("en-US", { maximumFractionDigits: 6 })} × </> : null}{fmtIn(trade.pricePerUnit, trade.currency)}
                            {trade.tax ? <span> − {fmtIn(trade.tax, trade.currency)} tax</span> : null}
                            {trade.fees ? <span className="hidden sm:inline"> + {fmtIn(trade.fees, trade.currency)} fees</span> : null}
                            {trade.currency && trade.currency !== baseCurrency && trade.fxRate ? (
                              <span className="hidden sm:inline"> · 1 {trade.currency} = {fmt(trade.fxRate)}</span>
                            ) : null}
                            {trade.account?.name ? ` · ${trade.account.name}` : ""}
                            {trade.notes && trade.notes !== what ? <span className="hidden sm:inline"> · {trade.notes}</span> : null}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 font-mono text-[15px] font-semibold ${kind.sign > 0 ? "text-pos" : "text-fg"}`}
                          title={kind.sign > 0 ? "Added to cash" : kind.sign < 0 ? "Taken from cash" : "Value that day"}
                        >
                          {kind.sign > 0 ? "+" : kind.sign < 0 ? "−" : ""}
                          {fmt(total * (trade.fxRate ?? 1))}
                        </span>
                        <Pencil size={14} className="hidden sm:block shrink-0 text-faint" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
