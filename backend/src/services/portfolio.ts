import { InvestmentTrade } from "@prisma/client";
import prisma from "./prisma";
import { endOfTodayUtc } from "./validate";
import { getCoinQuotes, getQuotes, isCoinId } from "./marketPrice";
import { fxRates, majorUnit } from "./fx";
import type { Statement, StatementPosition } from "./statement";

type CashTrade = Pick<InvestmentTrade, "tradeType" | "quantity" | "pricePerUnit" | "fees" | "fxRate">;

/**
 * What a trade does to the cash of its account: a buy spends price × quantity plus fees,
 * a sell brings in price × quantity minus fees. So moving money to a broker and buying with it
 * leaves net worth unchanged, and fees lower it.
 */
export function tradeCash(t: CashTrade): number {
  const gross = t.quantity * t.pricePerUnit;
  // In the user's currency, at the trade date's exchange rate.
  return (t.tradeType === "BUY" ? -(gross + t.fees) : gross - t.fees) * (t.fxRate ?? 1);
}

/** The end of a statement's last day: what is dated later comes on top of the statement. */
export const statementEnd = (s: { asOf: Date }) => new Date(s.asOf.getTime() + 86_400_000 - 1);

export async function getStatements(userId: string, accountId?: string): Promise<Map<string, Statement>> {
  const rows = await prisma.investmentStatement.findMany({ where: { userId, ...(accountId ? { accountId } : {}) } });
  return new Map(rows.map((r) => [r.accountId, r as unknown as Statement]));
}

export const statementCash = (s: Statement) => s.data.cash.reduce((sum, c) => sum + c.amount * c.rate, 0);

/**
 * What to add to an account's paid transactions to get its cash, by account id: the effect of its trades up to today.
 * An account with a statement starts from the statement's cash instead, so its earlier transactions and trades are
 * taken back out here.
 */
export async function tradeCashByAccount(userId: string, accountId?: string): Promise<Map<string, number>> {
  const [trades, statements] = await Promise.all([
    prisma.investmentTrade.findMany({
      where: { userId, date: { lte: endOfTodayUtc() }, ...(accountId ? { accountId } : {}) },
      select: { accountId: true, tradeType: true, quantity: true, pricePerUnit: true, fees: true, fxRate: true, date: true },
    }),
    getStatements(userId, accountId),
  ]);
  const out = new Map<string, number>();
  for (const t of trades) {
    const s = statements.get(t.accountId);
    if (s && t.date <= statementEnd(s)) continue;
    out.set(t.accountId, (out.get(t.accountId) ?? 0) + tradeCash(t));
  }
  for (const [id, s] of statements) {
    const upTo = { userId, status: "PAID", date: { lte: statementEnd(s) } };
    const [i, o] = await Promise.all([
      prisma.transaction.aggregate({ where: { ...upTo, toAccountId: id }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { ...upTo, fromAccountId: id }, _sum: { amount: true } }),
    ]);
    out.set(id, (out.get(id) ?? 0) + statementCash(s) - (i._sum.amount ?? 0) + (o._sum.amount ?? 0));
  }
  return out;
}

/** "BTC-USD" and "BTC" are the same coin. */
const sameAs = (t: { ticker: string; assetType: string }) => (t.assetType === "CRYPTO" ? t.ticker.replace(/-[A-Z]{3}$/, "") : t.ticker);

/**
 * Replays trades in date order and gives the first ticker that ever goes negative, if any.
 * Accounts with a statement start from what it says they hold; their trades up to its date are already in it.
 */
export function findOversell(
  trades: Pick<InvestmentTrade, "accountId" | "assetType" | "ticker" | "tradeType" | "quantity" | "date">[],
  statements: Map<string, Statement>,
): string | null {
  const held = new Map<string, number>();
  for (const s of statements.values()) for (const p of s.data.positions) held.set(p.symbol, (held.get(p.symbol) ?? 0) + p.quantity);
  const later = trades.filter((t) => {
    const s = statements.get(t.accountId);
    return !s || t.date > statementEnd(s);
  });
  for (const t of later.sort((a, b) => a.date.getTime() - b.date.getTime() || (a.tradeType === "BUY" ? -1 : 1))) {
    const symbol = held.has(sameAs(t)) ? sameAs(t) : t.ticker;
    const q = (held.get(symbol) ?? 0) + (t.tradeType === "BUY" ? t.quantity : -t.quantity);
    if (q < -1e-9) return t.ticker;
    held.set(symbol, q);
  }
  return null;
}

/** What an account holds of one investment, sold-out ones included. Money is in the user's currency. */
export interface Position {
  accountId: string;
  symbol: string;
  name: string | null;
  assetType: string;
  quantity: number;
  cost: number;
  realised: number;
  income: number;
  /** Currency it was bought in, null for the user's own. */
  currency: string | null;
  priceId: string;
  /** Its line in the account's statement, if it has one. */
  statement: StatementPosition | null;
}

/** Positions per account: the statement's, if there is one, with the trades made since. */
export function positionsOf(trades: InvestmentTrade[], statements: Map<string, Statement>): Position[] {
  const all = new Map<string, Position>();
  for (const [accountId, s] of statements) {
    for (const p of s.data.positions) {
      all.set(`${accountId}:${p.symbol}`, {
        accountId, symbol: p.symbol, name: p.name, assetType: p.assetType, quantity: p.quantity, cost: p.cost,
        realised: p.realised, income: p.income, currency: p.currency, priceId: p.priceId ?? p.symbol, statement: p,
      });
    }
  }
  const byDate = [...trades].sort((a, b) => a.date.getTime() - b.date.getTime() || (a.tradeType === "BUY" ? -1 : 1));
  for (const t of byDate) {
    const s = statements.get(t.accountId);
    if (s && t.date <= statementEnd(s)) continue;
    const short = `${t.accountId}:${sameAs(t)}`;
    const key = all.has(short) ? short : `${t.accountId}:${t.ticker}`;
    const p = all.get(key) ?? {
      accountId: t.accountId, symbol: t.ticker, name: null, assetType: t.assetType, quantity: 0, cost: 0,
      realised: 0, income: 0, currency: null, priceId: t.ticker, statement: null,
    };
    const rate = t.fxRate ?? 1;
    if (!p.statement) p.currency = t.currency ?? p.currency;
    if (t.tradeType === "BUY") {
      p.quantity += t.quantity;
      p.cost += (t.quantity * t.pricePerUnit + t.fees) * rate;
    } else {
      const share = p.quantity > 0 ? Math.min(t.quantity / p.quantity, 1) : 0;
      const soldCost = p.cost * share;
      p.realised += (t.quantity * t.pricePerUnit - t.fees) * rate - soldCost;
      p.cost -= soldCost;
      p.quantity = Math.max(p.quantity - t.quantity, 0);
    }
    all.set(key, p);
  }
  return [...all.values()];
}

export interface PricedPosition extends Position {
  price: number | null;
  priceCurrency: string | null;
  fx: number | null;
  value: number;
  /** live = priced now, statement = the statement's price, none = no price (value is what it cost, or 0 if the statement had none). */
  priceSource: "live" | "statement" | "none";
  /** When a live price was set on the market. */
  priceAt: string | null;
  dayChange: number | null;
  dayChangePercent: number | null;
}

const HELD = 1e-9;

/** Values positions in the user's currency (`base`). With `live` false, only the statements' own prices are used. */
export async function pricePositions(positions: Position[], base: string, live = true): Promise<PricedPosition[]> {
  const held = live ? positions.filter((p) => p.quantity > HELD) : [];
  const coins = held.filter((p) => isCoinId(p.priceId)).map((p) => p.priceId);
  const tickers = [...new Set(held.filter((p) => !isCoinId(p.priceId)).map((p) => p.priceId))];
  const [quotes, coinQuotes] = await Promise.all([getQuotes(tickers), getCoinQuotes(coins, base)]);
  const rates = await fxRates([...quotes.values()].map((q) => majorUnit(q.currency).currency).filter((c) => c !== base), base);
  rates.set(base, 1);

  return positions.map((p) => {
    const none = { ...p, price: null, priceCurrency: p.currency, fx: null, value: 0, priceSource: "none" as const, priceAt: null, dayChange: null, dayChangePercent: null };
    if (p.quantity <= HELD) return none;
    const q = isCoinId(p.priceId) ? coinQuotes.get(p.priceId) : quotes.get(p.priceId.toUpperCase());
    if (q?.price) {
      const { currency, factor } = majorUnit(q.currency);
      const fx = rates.get(currency);
      // A quote in another currency than the statement's is most likely another security with the same ticker.
      if (fx != null && (!p.statement || p.statement.currency === currency)) {
        return {
          ...p,
          name: p.name ?? (q.name || null),
          price: q.price * factor,
          priceCurrency: currency,
          fx,
          value: p.quantity * q.price * factor * fx,
          priceSource: "live" as const,
          priceAt: q.at,
          dayChange: q.change * factor * p.quantity * fx,
          dayChangePercent: q.changePercent,
        };
      }
    }
    if (p.statement) {
      const { price, currency, rate } = p.statement;
      return price == null ? none : { ...none, price, priceCurrency: currency, fx: rate, value: p.quantity * price * rate, priceSource: "statement" as const };
    }
    return { ...none, value: p.cost };
  });
}
