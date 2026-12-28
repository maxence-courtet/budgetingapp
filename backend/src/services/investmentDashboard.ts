import type { Transaction } from "@prisma/client";
import prisma from "./prisma";
import { endOfTodayUtc, todayUtc } from "./validate";
import { fxCheckedAt } from "./fx";
import { clearCache, clearCoinCache, isCoinId } from "./marketPrice";
import { getStatements, positionsOf, PricedPosition, pricePositions, statementCash, statementEnd, tradeCash, tradeCashByAccount, unitsOf } from "./portfolio";
import type { Statement } from "./statement";

export interface InvestmentSettings {
  /** Target mix in percent by group, adding up to 100; null = none set. */
  targets: Record<string, number> | null;
  /** Warn when a group is this many points off its target. */
  drift: number;
  /** Warn when an account is this many percent below its peak. */
  fall: number;
}
export const DEFAULT_SETTINGS: InvestmentSettings = { targets: null, drift: 5, fall: 20 };

const DAY_MS = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const time = (d: string) => Date.parse(d);
const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);
const HELD = 1e-9;

export function refreshPrices() {
  clearCache();
  clearCoinCache();
}

type Flow = [date: string, amount: number];

/** Yearly return that counts the date of every deposit (XIRR). Null when it can't be worked out. */
export function moneyWeighted(flows: Flow[], end: string, value: number): number | null {
  if (!flows.length) return null;
  const rows: Flow[] = [...flows.map(([d, a]): Flow => [d, -a]), [end, value]];
  const start = Math.min(...rows.map(([d]) => time(d)));
  if (time(end) - start < 30 * DAY_MS) return null; // a yearly rate over a few days means nothing
  const at = (r: number) => sum(rows, ([d, a]) => a * Math.pow(1 + r, -(time(d) - start) / DAY_MS / 365));
  let low = -0.95;
  let high = 5;
  if (at(low) * at(high) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (at(mid) > 0) low = mid;
    else high = mid;
  }
  return low;
}

/** Index of the investments themselves: growth without the effect of deposits. A flow counts half in its period. */
export function growthIndex(dates: string[], values: number[], flows: Flow[]): number[] {
  const sorted = [...flows].sort((a, b) => a[0].localeCompare(b[0]));
  const out: number[] = [];
  let level = 1;
  let f = 0;
  dates.forEach((d, n) => {
    let moved = 0;
    while (f < sorted.length && sorted[f][0] <= d) moved += sorted[f++][1];
    if (n) {
      const base = values[n - 1] + moved / 2;
      if (base > 0) level *= Math.max(0, 1 + (values[n] - values[n - 1] - moved) / base);
    }
    out.push(level);
  });
  return out;
}

function fallsFromPeak(index: number[]): number[] {
  let peak = 0;
  return index.map((x) => ((peak = Math.max(peak, x)) ? x / peak - 1 : 0));
}

/** Yearly swing and worst week over the last two years, from the growth index at each week's end. */
function risk(dates: string[], index: number[]) {
  const weekly = new Map<number, number>();
  dates.forEach((d, i) => weekly.set(Math.floor((time(d) / DAY_MS + 3) / 7), index[i])); // weeks end on Sunday
  const levels = [...weekly.values()].slice(-105);
  const returns = levels.slice(1).map((x, i) => (levels[i] ? x / levels[i] - 1 : 0));
  if (returns.length < 12) return null;
  const mean = sum(returns, (r) => r) / returns.length;
  const sd = Math.sqrt(sum(returns, (r) => (r - mean) ** 2) / (returns.length - 1));
  return { weeks: returns.length, volatility: sd * Math.sqrt(52), worstWeek: Math.min(...returns) };
}

/** Accounts, positions and money movements of the user, valued now. Shared by the portfolio and the dashboard. */
async function load(userId: string, live: boolean) {
  const [user, accounts, trades, statements, cashEffect] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { currency: true, investmentSettings: true } }),
    prisma.account.findMany({
      where: { userId, OR: [{ type: "investment" }, { investmentTrades: { some: {} } }] },
      orderBy: { name: "asc" },
    }),
    prisma.investmentTrade.findMany({ where: { userId, date: { lte: endOfTodayUtc() } }, orderBy: { date: "asc" } }),
    getStatements(userId),
    tradeCashByAccount(userId),
  ]);
  const ids = accounts.map((a) => a.id);
  const [positions, txns] = await Promise.all([
    pricePositions(positionsOf(trades, statements), user.currency, live),
    prisma.transaction.findMany({
      where: { userId, status: "PAID", date: { lte: endOfTodayUtc() }, OR: [{ fromAccountId: { in: ids } }, { toAccountId: { in: ids } }] },
      orderBy: { date: "asc" },
    }),
  ]);
  const byAccount = accounts.map((a) => {
    const own = positions.filter((p) => p.accountId === a.id);
    const cash =
      sum(txns.filter((t) => t.toAccountId === a.id), (t) => t.amount) -
      sum(txns.filter((t) => t.fromAccountId === a.id), (t) => t.amount) +
      (cashEffect.get(a.id) ?? 0);
    const holdingsValue = sum(own, (p) => p.value);
    return { ...a, cash, holdingsValue, total: cash + holdingsValue, positions: own, statement: statements.get(a.id) ?? null };
  });
  return { user, trades, txns, positions, accounts: byAccount };
}

/** Holdings added up over accounts, plus each account: what `GET /portfolio` and the assistant tool return. */
export async function portfolio(userId: string) {
  const { user, positions, accounts } = await load(userId, true);
  const groups = new Map<string, PricedPosition[]>();
  for (const p of positions.filter((p) => p.quantity > HELD)) groups.set(p.symbol, [...(groups.get(p.symbol) ?? []), p]);

  const holdings = [...groups.values()].map((rows) => {
    const p = rows[0];
    const quantity = sum(rows, (r) => r.quantity);
    const cost = sum(rows, (r) => r.cost);
    const value = sum(rows, (r) => r.value);
    const priced = rows.every((r) => r.priceSource !== "none");
    const live = rows.every((r) => r.priceSource === "live");
    const gainLoss = priced ? value - cost : null;
    return {
      ticker: p.symbol,
      assetType: p.assetType,
      name: p.name ?? p.symbol,
      quantity,
      avgCostBasis: quantity > 0 ? cost / quantity : 0,
      costBasisTotal: cost,
      currentValue: value,
      gainLoss,
      gainLossPct: gainLoss !== null && cost > 0 ? (gainLoss / cost) * 100 : null,
      currentPrice: p.price,
      currency: p.priceCurrency,
      fxRate: p.fx,
      priceAvailable: priced,
      priceSource: live ? "live" : priced ? "statement" : "none",
      dayChange: live ? sum(rows, (r) => r.dayChange ?? 0) : null,
      dayChangePercent: live ? p.dayChangePercent : null,
    };
  });
  const priced = holdings.filter((h) => h.priceAvailable);
  const gain = sum(priced, (h) => h.gainLoss ?? 0);
  const cost = sum(priced, (h) => h.costBasisTotal);
  return {
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      cash: a.cash,
      holdingsValue: a.holdingsValue,
      total: a.total,
      statementDate: a.statement ? iso(a.statement.asOf) : null,
      holdings: a.positions
        .filter((p) => p.quantity > HELD)
        .map((p) => ({ ticker: p.symbol, assetType: p.assetType, quantity: p.quantity, costBasisTotal: p.cost, currentValue: p.value })),
    })),
    holdings,
    summary: {
      totalValue: sum(holdings, (h) => h.currentValue),
      totalCostBasis: sum(holdings, (h) => h.costBasisTotal),
      totalGainLoss: gain,
      totalGainLossPct: cost > 0 ? (gain / cost) * 100 : 0,
      holdingsCount: holdings.length,
      unpricedCount: holdings.length - priced.length,
      currencies: [...new Set(holdings.map((h) => h.currency).filter((c): c is string => !!c && c !== user.currency))],
      baseCurrency: user.currency,
      lastUpdated: priced.length ? new Date().toISOString() : null,
    },
  };
}

type Account = Awaited<ReturnType<typeof load>>["accounts"][number];

/** Money that moved after the statement (or ever, without one), read from the account's transactions and trades. */
function since(a: Account, txns: Transaction[], trades: Awaited<ReturnType<typeof load>>["trades"]) {
  const after = a.statement && !a.statement.data.check ? statementEnd(a.statement).getTime() : -Infinity;
  const own = txns.filter((t) => t.date.getTime() > after && (t.toAccountId === a.id) !== (t.fromAccountId === a.id));
  const flows: Flow[] = [];
  const income: { date: string; kind: string; symbol: string | null; gross: number; tax: number; net: number; currency: string | null }[] = [];
  const fees: { date: string; kind: string; amount: number }[] = [];
  for (const t of own) {
    const date = iso(t.date);
    if (t.type === "SPENDING") fees.push({ date, kind: t.description || "Account fee", amount: t.amount });
    else if (t.type === "INCOME") income.push({ date, kind: t.description || "Income", symbol: null, gross: t.amount, tax: 0, net: t.amount, currency: null });
    else flows.push([date, t.toAccountId === a.id ? t.amount : -t.amount]);
  }
  let bought = 0;
  for (const t of trades) {
    if (t.accountId !== a.id || t.date.getTime() <= after) continue;
    const date = iso(t.date);
    const rate = t.fxRate ?? 1;
    const worth = t.quantity * t.pricePerUnit * rate;
    if (t.tradeType === "DEPOSIT") flows.push([date, worth]);
    else if (t.tradeType === "WITHDRAWAL") flows.push([date, -worth]);
    else if (t.tradeType === "FEE") fees.push({ date, kind: t.notes || "Account fee", amount: worth });
    else if (t.tradeType === "DIVIDEND" || t.tradeType === "INCOME" || t.tradeType === "REWARD") {
      const kind = t.tradeType === "DIVIDEND" ? "Dividend" : t.notes || (t.tradeType === "REWARD" ? "Rewards" : "Other income");
      income.push({ date, kind, symbol: t.ticker || null, gross: worth, tax: t.tax * rate, net: worth - t.tax * rate, currency: t.currency });
    } else bought++;
    if (t.fees > 0) {
      const parts = Object.entries((t.feeParts as Record<string, number> | null) ?? { "Trading fee": t.fees });
      for (const [kind, amount] of parts) fees.push({ date, kind, amount: amount * rate });
    }
  }
  flows.sort((x, y) => x[0].localeCompare(y[0]));
  return { flows, income, fees, trades: bought };
}

/** The account's entries up to its statement's day next to what that statement says. */
function compareWithStatement(a: Account, txns: Transaction[], trades: Awaited<ReturnType<typeof load>>["trades"]) {
  const s = a.statement;
  if (!s?.data.check) return null;
  const end = statementEnd(s);
  const own = trades.filter((t) => t.accountId === a.id && t.date <= end);
  const moved = txns.filter((t) => t.date <= end);
  const at = since(a, moved, own);
  const positions = positionsOf(own, new Map([[a.id, s]])).filter((p) => p.quantity > HELD);
  const told = s.data.positions.filter((p) => p.quantity > HELD);
  const units = [...new Set([...positions.map((p) => p.symbol), ...told.map((p) => p.symbol)])].map((symbol) => {
    const p = positions.find((x) => x.symbol === symbol);
    const q = told.find((x) => x.symbol === symbol);
    return { name: q?.name ?? p?.name ?? symbol, entries: p?.quantity ?? 0, statement: q?.quantity ?? 0 };
  });
  const cash =
    sum(own, tradeCash) + sum(moved, (t) => (t.toAccountId === a.id ? t.amount : 0) - (t.fromAccountId === a.id ? t.amount : 0));
  return {
    date: iso(s.asOf),
    /** Holdings whose units differ, out of all. */
    holdings: units.length,
    units: units.filter((u) => Math.abs(u.entries - u.statement) > Math.max(1e-6, u.statement * 1e-6)),
    money: [
      { name: "Cost of what you hold", entries: sum(positions, (p) => p.cost), statement: sum(told, (p) => p.cost) },
      { name: "Money put in", entries: sum(at.flows, ([, x]) => x), statement: sum(s.data.flows, ([, x]) => x) },
      { name: "Income", entries: sum(at.income, (r) => r.net), statement: sum(s.data.income, (r) => r.net) },
      { name: "Fees", entries: sum(at.fees, (f) => f.amount), statement: sum(s.data.fees, (f) => f.amount) },
      { name: "Cash", entries: cash, statement: statementCash(s) },
    ],
  };
}

const SHARES = "Single stocks";
const defaultGroup = (type: string) => (type === "ETF" ? "Funds" : type === "CRYPTO" ? "Crypto" : type === "STOCK" ? SHARES : "Other");

/** Money, returns and history of one account, or of several added up. */
function overview(parts: { dates: string[]; values: number[]; putIn: number[]; flows: Flow[]; cash: number; dayChange: number | null; compare: Statement["data"]["compare"] }[], total: number) {
  const dates = [...new Set(parts.flatMap((p) => p.dates))].sort();
  const carry = (own: string[], rows: number[]) => {
    let i = -1;
    return dates.map((d) => {
      while (i + 1 < own.length && own[i + 1] <= d) i++;
      return i < 0 ? 0 : rows[i];
    });
  };
  const add = (rows: number[][]) => dates.map((_, i) => sum(rows, (r) => r[i]));
  const byPart = parts.map((p) => carry(p.dates, p.values));
  const value = add(byPart);
  const putIn = add(parts.map((p) => carry(p.dates, p.putIn)));
  const flows = parts.flatMap((p) => p.flows).sort((a, b) => a[0].localeCompare(b[0]));
  const paid = sum(flows, ([, a]) => a);

  const first = Math.max(0, value.findIndex((v) => v > 0));
  const d = dates.slice(first);
  const v = value.slice(first);
  const end = d[d.length - 1];
  // The first point already holds the deposits made by then.
  const index = growthIndex(d, v, flows.filter(([date]) => date > d[0]));
  const falls = fallsFromPeak(index);
  const years = d.length ? (time(end) - time(d[0])) / DAY_MS / 365 : 0;

  // An index-fund line is only shown when every part that had money has it, and only as far as it reaches.
  const names = parts.length ? parts.map((p) => p.compare.map((c) => c.name)).reduce((a, b) => a.filter((n) => b.includes(n))) : [];
  const compare = names.map((name) => {
    const lines = parts.map((p) => p.compare.find((c) => c.name === name)!.points);
    const reach = lines.map((l) => l[l.length - 1]?.[0] ?? "").sort()[0];
    const all = add(lines.map((l) => carry(l.map((x) => x[0]), l.map((x) => x[1]))));
    return { name, values: all.slice(first).map((x, i) => (d[i] <= reach ? x : null)) };
  });

  const cash = sum(parts, (p) => p.cash);
  const dayRows = parts.map((p) => p.dayChange).filter((x): x is number => x !== null);
  const dayChange = dayRows.length ? sum(dayRows, (x) => x) : null;
  return {
    value: total,
    cash,
    putIn: paid,
    gain: total - paid,
    gainPct: paid > 0 ? (total - paid) / paid : null,
    dayChange,
    dayChangePct: dayChange !== null && total - dayChange > 0 ? dayChange / (total - dayChange) : null,
    moneyWeighted: end ? moneyWeighted(flows, end, total) : null,
    timeWeighted: years >= 1 / 12 ? Math.pow(index[index.length - 1], 1 / years) - 1 : null,
    worstFall: falls.length ? Math.min(...falls) : 0,
    fallNow: falls[falls.length - 1] ?? 0,
    risk: risk(d, index),
    history: { dates: d, value: v, putIn: putIn.slice(first), fall: falls, compare },
  };
}

export async function dashboard(userId: string, { live = true } = {}) {
  const { user, trades, txns, positions, accounts } = await load(userId, live);
  const settings: InvestmentSettings = { ...DEFAULT_SETTINGS, ...((user.investmentSettings as object | null) ?? {}) };
  const today = iso(todayUtc());
  const recorded = await prisma.investmentValue.findMany({ where: { userId }, orderBy: { date: "asc" } });

  const parts = accounts.map((a) => {
    const s = a.statement;
    const after = since(a, txns, trades);
    const start = s?.data.check ? null : s;
    const flows = [...(start?.data.flows ?? []), ...after.flows];
    const paid = sum(flows, ([, x]) => x);
    const held = a.positions.filter((p) => p.quantity > HELD);
    const rows = recorded.filter((r) => r.accountId === a.id && iso(r.date) < today);
    const dates = rows.map((r) => iso(r.date));
    const values = rows.map((r) => r.value);
    const putIn = rows.map((r) => r.putIn);
    if (live && (held.length || a.cash || flows.length)) {
      dates.push(today);
      values.push(a.total);
      putIn.push(paid);
    }
    const day = held.filter((p) => p.dayChange !== null);
    return {
      account: a,
      since: { trades: after.trades, transfers: after.flows.length, income: after.income.length, fees: after.fees.length },
      dates, values, putIn, flows, paid,
      cash: a.cash,
      income: [...(start?.data.income ?? []).map((r) => ({ ...r, symbol: r.symbol ?? null, currency: r.currency ?? null })), ...after.income],
      fees: [...(start?.data.fees ?? []), ...after.fees],
      compare: s?.data.compare ?? [],
      check: compareWithStatement(a, txns, trades),
      dayChange: day.length ? sum(day, (p) => p.dayChange ?? 0) : null,
      livePart: a.holdingsValue > 0 ? sum(held.filter((p) => p.priceSource === "live"), (p) => p.value) / a.holdingsValue : 1,
    };
  });

  // Keep today's value for the chart, once nearly all of it is priced live.
  if (live) {
    const date = new Date(today);
    await Promise.all(
      parts
        .filter((p) => p.dates.includes(today) && p.livePart > 0.95)
        .map(({ account, paid }) => {
          const row = { value: account.total, putIn: paid };
          return prisma.investmentValue.upsert({
            where: { accountId_date: { accountId: account.id, date } },
            create: { ...row, date, accountId: account.id, userId },
            update: row,
          });
        })
    );
  }

  const total = sum(accounts, (a) => a.total);
  // The day the figures run to: today, or the statements' day when nothing has been added since.
  const lastDay = parts.reduce((d, p) => {
    const own = [p.account.statement ? iso(p.account.statement.asOf) : today, ...p.fees.map((f) => f.date), ...p.income.map((r) => r.date)];
    return own.reduce((a, b) => (b > a ? b : a), d);
  }, "");
  const yearAgo = lastDay ? iso(new Date(time(lastDay) - 365.25 * DAY_MS)) : "";

  const held = positions.filter((p) => p.quantity > HELD);
  const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  const cashRows = accounts.flatMap((a) => {
    // Foreign cash is only known on the statement's day; what moved since counts in the user's currency.
    const foreign = (a.statement && !a.statement.data.check ? a.statement.data.cash : []).filter((c) => c.currency !== user.currency).map((c) => [c.currency, c.amount * c.rate] as const);
    return [...foreign, [user.currency, a.cash - sum([...foreign], (c) => c[1])] as const];
  });

  const groups = new Map<string, number>();
  const currencies = new Map<string, number>();
  const countries = new Map<string, number>();
  const companies = new Map<string, { value: number; via: Map<string, number> }>();
  let otherInFunds = 0;
  const company = (name: string, value: number, via: string) => {
    const c = companies.get(name) ?? { value: 0, via: new Map() };
    c.value += value;
    add(c.via, via, value);
    companies.set(name, c);
  };
  for (const p of held) {
    if (!p.value) continue;
    const s = p.statement;
    add(groups, s?.group ?? defaultGroup(p.assetType), p.value);
    add(currencies, p.assetType === "CRYPTO" ? "Crypto" : s?.exposure ?? p.priceCurrency ?? user.currency, p.value);
    add(countries, p.assetType === "CRYPTO" ? "Crypto" : s?.country ?? "Unknown", p.value);
    if (s?.contents) {
      let known = 0;
      for (const [name, weight] of Object.entries(s.contents)) {
        company(name, (p.value * weight) / 100, p.name ?? p.symbol);
        known += weight;
      }
      otherInFunds += (p.value * (100 - known)) / 100;
    } else if (p.assetType === "ETF") otherInFunds += p.value;
    else if (p.assetType === "STOCK") company(p.name ?? p.symbol, p.value, "Held directly");
  }
  const cash = sum(accounts, (a) => a.cash);
  if (cash) add(groups, "Cash", cash);
  if (cash) add(countries, "Cash", cash);
  for (const [c, v] of cashRows) if (v) add(currencies, c, v);
  const ranked = (m: Map<string, number>) => [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

  // Unrealised result split into the price's own move and the currency's.
  const currencyEffect = held.flatMap((p) => {
    const local = p.statement?.costLocal;
    if (!local || !p.priceCurrency || p.priceCurrency === user.currency || p.price == null || p.fx == null || p.assetType === "CRYPTO") return [];
    // Units bought since the statement have no known local cost: the split covers positions unchanged since.
    if (p.quantity !== p.statement!.quantity) return [];
    const paidRate = p.cost / local;
    const now = p.quantity * p.price;
    return [{ accountId: p.accountId, name: p.name ?? p.symbol, currency: p.priceCurrency, price: (now - local) * paidRate, fx: now * (p.fx - paidRate) }];
  });

  const holdings = positions.map((p) => {
    const isHeld = p.quantity > HELD;
    const unrealised = isHeld && (p.priceSource !== "none" || p.statement) ? p.value - p.cost : 0;
    return {
      accountId: p.accountId,
      symbol: p.symbol,
      name: p.name ?? p.symbol,
      assetType: p.assetType,
      isin: p.statement?.isin ?? null,
      quantity: isHeld ? p.quantity : 0,
      price: p.price,
      currency: p.priceCurrency,
      priceSource: p.priceSource,
      /** Who is asked for its live price, and when the price it answered with was set. */
      provider: isCoinId(p.priceId) ? "CoinGecko" : "Yahoo Finance",
      priceAt: p.priceAt,
      rate: p.fx,
      statementQuantity: p.statement && !accounts.find((a) => a.id === p.accountId)?.statement?.data.check ? p.statement.quantity : null,
      dayPct: p.dayChangePercent,
      value: p.value,
      cost: p.cost,
      unrealised,
      realised: p.realised,
      income: p.income,
      total: unrealised + p.realised + p.income,
    };
  }).sort((a, b) => b.value - a.value || b.total - a.total);

  // What each holding paid per unit over the last 12 months, applied to what is held today.
  const quantityOn = (accountId: string, symbol: string, date: string) =>
    sum(trades.filter((t) => t.accountId === accountId && t.ticker === symbol && iso(t.date) <= date), unitsOf);
  const expected = new Map<string, { accountId: string; name: string; paid: number; gross: number; tax: number; months: Set<number> }>();
  for (const p of parts) {
    for (const r of p.income.filter((r) => r.date > yearAgo)) {
      const h = r.symbol ? p.account.positions.find((x) => x.symbol === r.symbol) : null;
      if (r.symbol && (!h || h.quantity <= HELD)) continue;
      const then = h ? quantityOn(p.account.id, h.symbol, r.date) : 0;
      const scale = h && then > 0 ? h.quantity / then : 1;
      const name = h?.name ?? r.symbol ?? r.kind;
      const row = expected.get(`${p.account.id}:${name}`) ?? { accountId: p.account.id, name, paid: 0, gross: 0, tax: 0, months: new Set<number>() };
      row.paid += r.net;
      row.gross += r.gross * scale;
      row.tax += r.tax * scale;
      row.months.add(Number(r.date.slice(5, 7)));
      expected.set(`${p.account.id}:${name}`, row);
    }
  }

  const fundCosts = held
    .filter((p) => p.statement?.yearlyCost != null)
    .map((p) => ({ accountId: p.accountId, name: p.name ?? p.symbol, percent: p.statement!.yearlyCost!, amount: (p.value * p.statement!.yearlyCost!) / 100 }));

  const all = overview(parts, total);
  const views: Record<string, ReturnType<typeof overview>> = { all };
  for (const p of parts) views[p.account.id] = overview([p], p.account.total);

  const alerts: { kind: "warn" | "info"; text: string }[] = [];
  if (settings.targets) {
    for (const [name, target] of Object.entries(settings.targets)) {
      const now = total > 0 ? ((groups.get(name) ?? 0) / total) * 100 : 0;
      const off = now - target;
      if (Math.abs(off) > settings.drift) alerts.push({ kind: "warn", text: `${name} is ${Math.abs(off).toFixed(1)} points ${off > 0 ? "above" : "below"} its ${target}% target.` });
    }
  }
  for (const p of parts) {
    const fall = -views[p.account.id].fallNow * 100;
    if (fall > settings.fall) alerts.push({ kind: "warn", text: `${p.account.name} is ${fall.toFixed(1)}% below its peak, deposits left out.` });
  }
  for (const p of parts) for (const note of p.account.statement?.data.notes ?? []) alerts.push({ kind: "warn", text: `${p.account.name}: ${note}` });
  const noPrice = held.filter((p) => p.priceSource === "none");
  if (noPrice.length) {
    const zero = noPrice.filter((p) => p.statement);
    const atCost = noPrice.filter((p) => !p.statement);
    if (zero.length) alerts.push({ kind: "info", text: `No price for ${zero.map((p) => p.symbol).join(", ")}: counted as zero.` });
    if (atCost.length) alerts.push({ kind: "info", text: `No price for ${atCost.map((p) => p.symbol).join(", ")}: counted at what you paid.` });
  }
  for (const p of parts) {
    const s = p.account.statement;
    const age = s ? Math.floor((time(today) - s.asOf.getTime()) / DAY_MS) : 0;
    if (s && !s.data.check && age > 40) alerts.push({ kind: "warn", text: `The ${p.account.name} statement is ${age} days old. Trades and income since then are only counted if you add them.` });
  }

  return {
    currency: user.currency,
    today,
    lastDay,
    yearAgo,
    prices: {
      live: held.filter((p) => p.priceSource === "live").length,
      statement: held.filter((p) => p.priceSource === "statement").length,
      none: noPrice.length,
    },
    /** Exchange rates the values use, and when they were fetched (null: the statement's own rate). */
    rates: [...new Map(held.filter((p) => p.fx != null && p.priceCurrency && p.priceCurrency !== user.currency).map((p) => [p.priceCurrency!, p])).values()].map((p) => ({
      currency: p.priceCurrency!,
      rate: p.fx!,
      at: p.priceSource === "live" ? fxCheckedAt(p.priceCurrency!, user.currency) : null,
    })),
    accounts: parts.map(({ account: a, since, check }) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      cash: a.cash,
      holdingsValue: a.holdingsValue,
      total: a.total,
      statementDate: a.statement ? iso(a.statement.asOf) : null,
      /** What was added in Hive after the statement (or ever, without one). */
      since,
      /** For an account worked out from its entries: how they compare with its statement. */
      check,
      holdings: a.positions.filter((p) => p.quantity > HELD).map((p) => ({ ticker: p.symbol, quantity: p.quantity, currentValue: p.value })),
    })),
    views,
    holdings,
    groups: ranked(groups),
    exposure: {
      currencies: ranked(currencies),
      /** The part of `currencies` that is cash in the user's own currency, which no market move touches. */
      ownCash: sum(cashRows.filter(([c]) => c === user.currency), ([, v]) => v),
      countries: ranked(countries),
      companies: [...companies].map(([name, c]) => ({ name, value: c.value, via: ranked(c.via) })).sort((a, b) => b.value - a.value).slice(0, 15),
      otherInFunds,
    },
    currencyEffect,
    income: parts.flatMap((p) => p.income.map((r) => ({ ...r, accountId: p.account.id, name: r.symbol ? (p.account.positions.find((x) => x.symbol === r.symbol)?.name ?? r.symbol) : r.kind }))),
    fees: parts.flatMap((p) => p.fees.map((f) => ({ ...f, accountId: p.account.id }))),
    flows: parts.flatMap((p) => p.flows.map(([date, amount]) => ({ accountId: p.account.id, date, amount }))),
    fundCosts,
    orders: trades.filter((t) => t.tradeType === "BUY" || t.tradeType === "SELL").map((t) => ({ accountId: t.accountId, date: iso(t.date), amount: t.quantity * t.pricePerUnit * (t.fxRate ?? 1), fees: t.fees * (t.fxRate ?? 1) })),
    expected: [...expected.values()].map((r) => ({ ...r, months: [...r.months].sort((a, b) => a - b) })).sort((a, b) => b.gross - a.gross),
    yearEnd: parts.flatMap((p) => (p.account.statement?.data.yearEnd ?? []).map((y) => ({ ...y, accountId: p.account.id }))),
    settings,
    alerts,
  };
}
