import { fmt, fmtWhole } from "@/lib/format";
import { showDay } from "@/lib/planner";

/** What GET /investments/dashboard returns (backend/src/services/investmentDashboard.ts). Rates are fractions: 0.05 = 5%. */
export interface View {
  value: number;
  cash: number;
  putIn: number;
  gain: number;
  gainPct: number | null;
  dayChange: number | null;
  dayChangePct: number | null;
  moneyWeighted: number | null;
  timeWeighted: number | null;
  worstFall: number;
  fallNow: number;
  risk: { weeks: number; volatility: number; worstWeek: number } | null;
  history: { dates: string[]; value: number[]; putIn: number[]; fall: number[]; compare: { name: string; values: (number | null)[] }[] };
}

export interface Holding {
  accountId: string;
  symbol: string;
  name: string;
  assetType: string;
  isin: string | null;
  quantity: number;
  price: number | null;
  currency: string | null;
  priceSource: "live" | "statement" | "none";
  provider: "Yahoo Finance" | "CoinGecko";
  priceAt: string | null;
  rate: number | null;
  statementQuantity: number | null;
  dayPct: number | null;
  value: number;
  cost: number;
  unrealised: number;
  realised: number;
  income: number;
  total: number;
}

export interface Check {
  date: string;
  holdings: number;
  units: { name: string; entries: number; statement: number }[];
  money: { name: string; entries: number; statement: number }[];
}

export interface Named {
  name: string;
  value: number;
}

export interface InvestmentSettings {
  targets: Record<string, number> | null;
  drift: number;
  fall: number;
}

export interface Income {
  accountId: string;
  date: string;
  kind: string;
  name: string;
  symbol: string | null;
  gross: number;
  tax: number;
  net: number;
  currency: string | null;
}

export interface Dashboard {
  currency: string;
  today: string;
  /** Last day the income and fees run to, and the day a year before it. */
  lastDay: string;
  yearAgo: string;
  rates: { currency: string; rate: number; at: string | null }[];
  prices: { live: number; statement: number; none: number };
  accounts: {
    id: string;
    name: string;
    type: string;
    cash: number;
    holdingsValue: number;
    total: number;
    statementDate: string | null;
    /** Set when the account is worked out from its own entries: how they compare with its statement. */
    check: Check | null;
    since: { trades: number; transfers: number; income: number; fees: number };
    holdings: { ticker: string; quantity: number; currentValue: number }[];
  }[];
  /** By account id, and "all". */
  views: Record<string, View>;
  holdings: Holding[];
  groups: Named[];
  exposure: { currencies: Named[]; ownCash: number; countries: Named[]; companies: (Named & { via: Named[] })[]; otherInFunds: number };
  currencyEffect: { accountId: string; name: string; currency: string; price: number; fx: number }[];
  income: Income[];
  fees: { accountId: string; date: string; kind: string; amount: number }[];
  flows: { accountId: string; date: string; amount: number }[];
  fundCosts: { accountId: string; name: string; percent: number; amount: number }[];
  orders: { accountId: string; date: string; amount: number; fees: number }[];
  expected: { accountId: string; name: string; paid: number; gross: number; tax: number; months: number[] }[];
  yearEnd: { accountId: string; year: number; total: number; cash: number; rows: [name: string, quantity: number, value: number][] }[];
  settings: InvestmentSettings;
  alerts: { kind: "warn" | "info"; text: string }[];
}

/** What every part of the page gets: the figures and the account they are shown for ("all" or an account id). */
export interface PartProps {
  data: Dashboard;
  account: string;
}

export const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);
export const inAccount = <T extends { accountId: string }>(rows: T[], account: string) => (account === "all" ? rows : rows.filter((r) => r.accountId === account));

const sign = (n: number, plus: boolean) => (n < 0 ? "−" : plus && n > 0 ? "+" : "");
/** Whole amounts for tiles and charts, two decimals for tables. Losses always carry a minus sign. */
export const whole = (n: number) => sign(Math.round(n), false) + fmtWhole(n);
export const wholeChange = (n: number) => sign(Math.round(n), true) + fmtWhole(n);
export const exact = (n: number) => sign(Math.round(n * 100), false) + fmt(n);
const plain = (n: number) => Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const cell = (n: number) => sign(Math.round(n * 100), false) + plain(n);
export const cellChange = (n: number) => sign(Math.round(n * 100), true) + plain(n);
/** From a fraction. */
export const percent = (n: number | null, digits = 1) => (n === null ? "–" : `${sign(Math.round(n * 1000), false)}${Math.abs(n * 100).toFixed(digits)}%`);
export const percentChange = (n: number | null, digits = 1) => (n === null ? "–" : `${sign(Math.round(n * 1000), true)}${Math.abs(n * 100).toFixed(digits)}%`);
export const tone = (n: number | null) => (n === null || Math.abs(n) < 0.0005 ? "" : n > 0 ? "text-gain" : "text-loss");
export const amount = (q: number) => q.toLocaleString("en-US", q >= 1000 ? { maximumFractionDigits: 0 } : q >= 1 ? { maximumFractionDigits: 4 } : { maximumSignificantDigits: 4 });
export const longDay = (iso: string) => showDay(iso, { day: "numeric", month: "short", year: "numeric" });

/** Accounts keep one colour everywhere, by their place in the list. */
export const accountColour = (data: Dashboard, id: string) => `var(--chart-${[1, 3, 4, 7, 5, 6][Math.max(0, data.accounts.findIndex((a) => a.id === id)) % 6]})`;
export const accountName = (data: Dashboard, id: string) => data.accounts.find((a) => a.id === id)?.name ?? "";

/** Rows added up per year and kind; kinds past `max` become "Other". Largest kind first. */
export function byYear<T extends { date: string }>(rows: T[], kindOf: (r: T) => string, valueOf: (r: T) => number, max = 6) {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(kindOf(r), (totals.get(kindOf(r)) ?? 0) + valueOf(r));
  const ranked = [...totals].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const shown = ranked.length > max ? ranked.slice(0, max - 1) : ranked;
  const kinds = ranked.length > max ? [...shown, "Other"] : shown;
  const first = rows.reduce((y, r) => (r.date.slice(0, 4) < y ? r.date.slice(0, 4) : y), "9999");
  const last = rows.reduce((y, r) => (r.date.slice(0, 4) > y ? r.date.slice(0, 4) : y), "0000");
  const years: string[] = [];
  if (rows.length) for (let y = +first; y <= +last; y++) years.push(String(y));
  const values = years.map(() => kinds.map(() => 0));
  for (const r of rows) {
    const k = shown.indexOf(kindOf(r));
    values[years.indexOf(r.date.slice(0, 4))][k < 0 ? kinds.length - 1 : k] += valueOf(r);
  }
  return { years, kinds, values };
}
