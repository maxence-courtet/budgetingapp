import type { InvestmentStatement } from "@prisma/client";
import { BadRequest, num, text } from "./validate";

/** A position as the statement gives it. Money is in the user's currency unless it says otherwise. */
export interface StatementPosition {
  symbol: string;
  name: string;
  assetType: "STOCK" | "ETF" | "CRYPTO" | "OTHER";
  quantity: number;
  /** What the units still held cost, fees included. */
  cost: number;
  /** Cost in the position's own currency, to tell a price move from a currency move. */
  costLocal?: number;
  /** Gain or loss on what was sold. */
  realised: number;
  /** Dividends or yield received, after tax. */
  income: number;
  /** Price on the statement date in `currency`; null when nobody quotes it (it then counts as 0). */
  price: number | null;
  currency: string;
  /** Value of 1 `currency` in the user's currency on the statement date. */
  rate: number;
  /** Where live prices come from: a Yahoo ticker (default: the symbol) or "coingecko:<id>". */
  priceId?: string;
  isin?: string;
  /** Currency the investment really depends on, when it isn't the one it trades in. */
  exposure?: string;
  /** Line of the target mix it belongs to. */
  group?: string;
  country?: string;
  /** Yearly cost inside a fund, in percent. */
  yearlyCost?: number;
  /** Largest companies in a fund: name and percent. */
  contents?: Record<string, number>;
}

export interface StatementData {
  /** True: the account is worked out from its own entries, and this statement is only compared with them. */
  check?: boolean;
  cash: { currency: string; amount: number; rate: number }[];
  positions: StatementPosition[];
  /** Money put in (positive) and taken out (negative). */
  flows: [date: string, amount: number][];
  income: { date: string; kind: string; symbol?: string; gross: number; tax: number; net: number; currency?: string }[];
  fees: { date: string; kind: string; amount: number }[];
  yearEnd: { year: number; total: number; cash: number; rows: [name: string, quantity: number, value: number][] }[];
  /** The same money put into an index fund instead, by date. */
  compare: { name: string; points: [date: string, value: number][] }[];
  /** Things in the statement worth checking. */
  notes: string[];
}

export type Statement = Omit<InvestmentStatement, "data"> & { data: StatementData };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (v: unknown, field: string) => {
  if (typeof v !== "string" || !DAY.test(v) || Number.isNaN(Date.parse(v))) throw new BadRequest(`${field} must be a date like 2026-12-31`);
  return v;
};
const list = (v: unknown, field: string, max = 5000): any[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new BadRequest(`${field} must be a list`);
  if (v.length > max) throw new BadRequest(`${field} has more than ${max} entries`);
  return v;
};
const code = (v: unknown, field: string) => {
  const c = String(v ?? "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) throw new BadRequest(`${field} must be a 3-letter currency code`);
  return c;
};
const n = (v: unknown, field: string) => num(v, field)!;
const opt = (v: unknown, field: string) => num(v, field, { optional: true }) ?? undefined;
const word = (v: unknown, field: string) => text(v, field, { max: 120 })!;
const optWord = (v: unknown, field: string) => text(v, field, { max: 120, optional: true }) ?? undefined;

export interface StatementInput {
  asOf: string;
  data: StatementData;
  history: [date: string, value: number, putIn: number][];
}

/** Checks a statement sent to the API and keeps only the known fields. */
export function readStatement(body: any): StatementInput {
  const asOf = day(body?.asOf, "asOf");
  // Without this, a request with a misspelled field would empty the account.
  if (!Array.isArray(body.positions)) throw new BadRequest("positions is missing: send an empty list if nothing is held");
  const upTo = (d: string, field: string) => {
    if (day(d, field) > asOf) throw new BadRequest(`${field} can't be after the statement date`);
    return d;
  };
  const seen = new Set<string>();
  const positions = list(body.positions, "positions", 1000).map((p, i): StatementPosition => {
    const at = `positions[${i}]`;
    const symbol = word(p.symbol, `${at}.symbol`).toUpperCase();
    if (seen.has(symbol)) throw new BadRequest(`${symbol} is in the statement twice`);
    seen.add(symbol);
    const contents = p.contents && Object.fromEntries(Object.entries(p.contents).slice(0, 50).map(([k, v]) => [k.slice(0, 80), n(v, `${at}.contents`)]));
    return {
      symbol,
      name: word(p.name ?? symbol, `${at}.name`),
      assetType: ["STOCK", "ETF", "CRYPTO"].includes(p.assetType) ? p.assetType : "OTHER",
      quantity: num(p.quantity, `${at}.quantity`, { min: 0 })!,
      cost: n(p.cost, `${at}.cost`),
      costLocal: opt(p.costLocal, `${at}.costLocal`),
      realised: opt(p.realised, `${at}.realised`) ?? 0,
      income: opt(p.income, `${at}.income`) ?? 0,
      price: num(p.price, `${at}.price`, { optional: true, min: 0 }),
      currency: code(p.currency, `${at}.currency`),
      rate: num(p.rate ?? 1, `${at}.rate`, { positive: true })!,
      priceId: optWord(p.priceId, `${at}.priceId`),
      isin: optWord(p.isin, `${at}.isin`),
      exposure: optWord(p.exposure, `${at}.exposure`),
      group: optWord(p.group, `${at}.group`),
      country: optWord(p.country, `${at}.country`),
      yearlyCost: opt(p.yearlyCost, `${at}.yearlyCost`),
      contents: contents || undefined,
    };
  });
  const data: StatementData = {
    ...(body.check === true ? { check: true } : {}),
    positions,
    cash: list(body.cash, "cash", 50).map((c) => ({
      currency: code(c.currency, "cash.currency"),
      amount: n(c.amount, "cash.amount"),
      rate: num(c.rate ?? 1, "cash.rate", { positive: true })!,
    })),
    flows: list(body.flows, "flows").map(([d, a]) => [upTo(d, "flows.date"), n(a, "flows.amount")] as [string, number]),
    income: list(body.income, "income").map((r) => ({
      date: upTo(r.date, "income.date"),
      kind: word(r.kind, "income.kind"),
      symbol: optWord(r.symbol, "income.symbol")?.toUpperCase(),
      gross: n(r.gross, "income.gross"),
      tax: opt(r.tax, "income.tax") ?? 0,
      net: n(r.net, "income.net"),
      currency: r.currency ? code(r.currency, "income.currency") : undefined,
    })),
    fees: list(body.fees, "fees").map((r) => ({ date: upTo(r.date, "fees.date"), kind: word(r.kind, "fees.kind"), amount: n(r.amount, "fees.amount") })),
    yearEnd: list(body.yearEnd, "yearEnd", 100).map((y) => ({
      year: n(y.year, "yearEnd.year"),
      total: n(y.total, "yearEnd.total"),
      cash: opt(y.cash, "yearEnd.cash") ?? 0,
      rows: list(y.rows, "yearEnd.rows", 1000).map(([a, q, v]) => [word(a, "yearEnd.name"), n(q, "yearEnd.quantity"), n(v, "yearEnd.value")] as [string, number, number]),
    })),
    compare: list(body.compare, "compare", 5).map((c) => ({
      name: word(c.name, "compare.name"),
      points: list(c.points, "compare.points").map(([d, v]) => [upTo(d, "compare.date"), n(v, "compare.value")] as [string, number]),
    })),
    notes: list(body.notes, "notes", 50).map((t) => text(t, "notes", { max: 300 })!),
  };
  const history = list(body.history, "history").map(([d, v, p]) => [upTo(d, "history.date"), n(v, "history.value"), n(p, "history.putIn")] as [string, number, number]);
  for (let i = 1; i < history.length; i++) if (history[i][0] <= history[i - 1][0]) throw new BadRequest("history must be in date order, one value per day");
  return { asOf, data, history };
}
