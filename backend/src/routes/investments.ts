import { Router } from "express";
import { authMiddleware } from "../middleware/auth";
import prisma from "../services/prisma";
import { Prisma } from "@prisma/client";
import { ENTRY_TYPES, findOversell, getStatements, UNIT_TYPES, unitsOf } from "../services/portfolio";
import { dashboard, DEFAULT_SETTINGS, InvestmentSettings, portfolio, refreshPrices } from "../services/investmentDashboard";
import { readStatement } from "../services/statement";
import { fxRate } from "../services/fx";
import { getQuote } from "../services/marketPrice";
import { BadRequest, date as parseDate, num, oneOf, text, endOfTodayUtc } from "../services/validate";

const ASSET_TYPES = ["STOCK", "ETF", "CRYPTO", "OTHER"] as const;

/** Fee parts are kept only when they add up to the fees. */
function readFeeParts(v: unknown, fees: number): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (v == null || typeof v !== "object" || Array.isArray(v)) return Prisma.DbNull;
  const rows = Object.entries(v).slice(0, 10).map(([k, x]) => [k.slice(0, 60), num(x, "feeParts", { min: 0 })!] as const);
  return Math.abs(rows.reduce((s, [, x]) => s + x, 0) - fees) < 0.02 ? Object.fromEntries(rows) : Prisma.DbNull;
}

/** Validate a trade's fields (all present after merging an update). */
function checkTrade(t: Record<string, unknown>) {
  const d = parseDate(t.date, "date")!;
  if (d > endOfTodayUtc()) throw new BadRequest("A trade can't be dated in the future");
  const tradeType = oneOf(t.tradeType, "tradeType", ENTRY_TYPES)!;
  const units = UNIT_TYPES.includes(tradeType);
  const own = units || tradeType === "DIVIDEND"; // about one investment
  const ticker = (text(t.ticker, "ticker", { max: 20, optional: !own }) ?? "").toUpperCase();
  const fees = units ? num(t.fees, "fees", { optional: true, min: 0 }) ?? 0 : 0;
  const pricePerUnit = num(t.pricePerUnit, units ? "pricePerUnit" : "amount", { positive: true })!;
  // Entries that only move cash are one unit of their amount.
  const quantity = units || (tradeType === "FEE" && ticker) ? num(t.quantity, "quantity", { positive: true })! : 1;
  const tax = tradeType === "DIVIDEND" || tradeType === "INCOME" ? num(t.tax, "tax", { optional: true, min: 0 }) ?? 0 : 0;
  if (tax > pricePerUnit * quantity) throw new BadRequest("The tax can't be more than the amount");
  return {
    ticker: own || tradeType === "FEE" ? ticker : "",
    assetType: ticker ? oneOf(t.assetType, "assetType", ASSET_TYPES)! : "OTHER",
    tradeType,
    quantity,
    pricePerUnit,
    fees,
    feeParts: readFeeParts(t.feeParts, fees),
    tax,
    date: d,
  };
}

const CURRENCY_CODE = /^[A-Z]{3}$/;

/**
 * The trade's currency and its exchange rate into the user's currency on the trade date.
 * In the user's own currency both are stored as null (rate 1). Without a rate given, it is looked up.
 */
async function tradeCurrency(userId: string, body: Record<string, unknown>, date: Date, current?: { currency: string | null; fxRate: number | null }) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { currency: true } });
  const raw = body.currency !== undefined ? body.currency : current?.currency ?? null;
  const currency = raw == null || raw === "" ? user.currency : String(raw).toUpperCase();
  if (!CURRENCY_CODE.test(currency)) throw new BadRequest("currency must be a 3-letter code like USD, EUR or CHF");
  if (currency === user.currency) return { currency: null, fxRate: null };

  const given = body.fxRate ?? (body.currency === undefined && body.date === undefined ? current?.fxRate : undefined);
  if (given != null && given !== "") return { currency, fxRate: num(given, "fxRate", { positive: true })! };
  try {
    return { currency, fxRate: await fxRate(currency, user.currency, date) };
  } catch {
    throw new BadRequest(`Couldn't find the ${currency} to ${user.currency} rate for that date; enter it yourself (fxRate)`);
  }
}

/** Reject a trade set that sells more of a ticker than was held at that point. */
async function assertNoOversell(userId: string, candidate: ReturnType<typeof checkTrade> & { accountId: string }, replacingId?: string) {
  if (!unitsOf(candidate) && !replacingId) return;
  const others = await prisma.investmentTrade.findMany({
    where: { userId, ticker: candidate.ticker, ...(replacingId ? { id: { not: replacingId } } : {}) },
  });
  if (findOversell([...others, candidate], await getStatements(userId))) {
    throw new BadRequest(`This would sell more ${candidate.ticker} than you held on that date`);
  }
}

const NOT_INVESTMENT = "Trades go in an investment account. Set the account's type to Investment first (Settings → Accounts).";
export const FEES_CATEGORY = "Investment fees";

const router = Router();
router.use(authMiddleware);

// List all trades
router.get("/trades", async (req, res) => {
  const userId = req.userId!;
  const { accountId, ticker, dateFrom, dateTo } = req.query;

  const trades = await prisma.investmentTrade.findMany({
    where: {
      userId,
      ...(accountId ? { accountId: String(accountId) } : {}),
      ...(ticker ? { ticker: { equals: String(ticker).toUpperCase() } } : {}),
      ...(dateFrom || dateTo
        ? {
            date: {
              ...(dateFrom ? { gte: parseDate(dateFrom, "dateFrom")! } : {}),
              ...(dateTo ? { lte: parseDate(dateTo, "dateTo")! } : {}),
            },
          }
        : {}),
    },
    include: { account: true },
    orderBy: { date: "desc" },
  });

  res.json(trades);
});

// Create trade
router.post("/trades", async (req, res) => {
  const userId = req.userId!;
  const { accountId, notes } = req.body;
  if (!accountId) return res.status(400).json({ error: "Pick the account this trade belongs to" });
  const fields = checkTrade(req.body);

  const account = await prisma.account.findFirst({ where: { id: accountId, userId } });
  if (!account) return res.status(404).json({ error: "Account not found" });
  if (account.type !== "investment") return res.status(400).json({ error: NOT_INVESTMENT });
  await assertNoOversell(userId, { ...fields, accountId: account.id });
  const money = await tradeCurrency(userId, req.body, fields.date);

  const trade = await prisma.investmentTrade.create({
    data: {
      userId,
      accountId,
      ...fields,
      ...money,
      notes: text(notes, "notes", { optional: true }),
    },
    include: { account: true },
  });

  res.status(201).json(trade);
});

// Update trade
router.put("/trades/:id", async (req, res) => {
  const userId = req.userId!;
  const { id } = req.params;

  const trade = await prisma.investmentTrade.findFirst({ where: { id, userId } });
  if (!trade) return res.status(404).json({ error: "Trade not found" });

  const body = req.body;
  const fields = checkTrade({
    ticker: body.ticker ?? trade.ticker,
    assetType: body.assetType ?? trade.assetType,
    tradeType: body.tradeType ?? trade.tradeType,
    quantity: body.quantity ?? trade.quantity,
    pricePerUnit: body.pricePerUnit ?? trade.pricePerUnit,
    fees: body.fees ?? trade.fees,
    feeParts: body.feeParts ?? trade.feeParts,
    tax: body.tax ?? trade.tax,
    date: body.date ?? trade.date.toISOString(),
  });
  const checked = { ...fields, accountId: body.accountId !== undefined ? String(body.accountId) : trade.accountId };
  await assertNoOversell(userId, checked, id);
  // An earlier buy can't be reduced below what later sells need either: re-check the old ticker too.
  if (fields.ticker !== trade.ticker) {
    const rest = await prisma.investmentTrade.findMany({ where: { userId, ticker: trade.ticker, id: { not: id } } });
    if (findOversell(rest, await getStatements(userId))) throw new BadRequest(`Later ${trade.ticker} sells would exceed what you hold`);
  }

  let accountId = trade.accountId;
  if (body.accountId !== undefined && body.accountId !== trade.accountId) {
    const account = await prisma.account.findFirst({ where: { id: body.accountId, userId } });
    if (!account) return res.status(404).json({ error: "Account not found" });
    if (account.type !== "investment") return res.status(400).json({ error: NOT_INVESTMENT });
    accountId = account.id;
  }

  const money = await tradeCurrency(userId, body, fields.date, trade);

  const updated = await prisma.investmentTrade.update({
    where: { id },
    data: {
      ...fields,
      ...money,
      accountId,
      // null or "" clears the note
      ...(body.notes !== undefined ? { notes: text(body.notes, "notes", { optional: true }) } : {}),
    },
    include: { account: true },
  });

  res.json(updated);
});

// Delete trade
router.delete("/trades/:id", async (req, res) => {
  const userId = req.userId!;
  const { id } = req.params;

  const trade = await prisma.investmentTrade.findFirst({ where: { id, userId } });
  if (!trade) return res.status(404).json({ error: "Trade not found" });

  if (unitsOf(trade) > 0) {
    const rest = await prisma.investmentTrade.findMany({ where: { userId, ticker: trade.ticker, id: { not: id } } });
    if (findOversell(rest, await getStatements(userId))) {
      return res.status(409).json({ error: `Delete the later ${trade.ticker} sells first: they depend on this entry` });
    }
  }
  await prisma.investmentTrade.delete({ where: { id } });
  res.status(204).send();
});

/**
 * Record a fee charged by the investment account itself (custody, management, account fees):
 * a paid spending from that account under the "Investment fees" category, in the month of its date.
 * Fees of a single trade belong on the trade instead.
 */
router.post("/fees", async (req, res) => {
  const userId = req.userId!;
  try {
    const { accountId } = req.body ?? {};
    const account = accountId ? await prisma.account.findFirst({ where: { id: String(accountId), userId } }) : null;
    if (!account) return res.status(404).json({ error: "Account not found" });
    if (account.type !== "investment") return res.status(400).json({ error: NOT_INVESTMENT });
    const amount = num(req.body.amount, "amount", { positive: true })!;
    const date = parseDate(req.body.date ?? new Date().toISOString().slice(0, 10), "date")!;
    const description = text(req.body.description, "description", { optional: true, max: 200 }) ?? "Account fee";

    const transaction = await prisma.$transaction(async (tx) => {
      const category =
        (await tx.category.findFirst({ where: { userId, name: { equals: FEES_CATEGORY, mode: "insensitive" } } })) ??
        (await tx.category.create({ data: { userId, name: FEES_CATEGORY } }));
      const year = date.getUTCFullYear();
      const month = date.getUTCMonth() + 1;
      const m =
        (await tx.month.findFirst({ where: { userId, year, month } })) ?? (await tx.month.create({ data: { userId, year, month } }));
      return tx.transaction.create({
        data: {
          userId,
          type: "SPENDING",
          status: "PAID",
          amount,
          date,
          description,
          fromAccountId: account.id,
          categoryId: category.id,
          monthId: m.id,
        },
      });
    });
    res.status(201).json(transaction);
  } catch (e) {
    if (e instanceof BadRequest) return res.status(400).json({ error: e.message });
    throw e;
  }
});

// Portfolio: holdings with live prices, and each investment account with its cash.
router.get("/portfolio", async (req, res) => {
  // ?refresh=1 skips the price cache.
  if (req.query.refresh) refreshPrices();
  res.json(await portfolio(req.userId!));
});

// Everything the Investments page shows. ?refresh=1 skips the price cache; ?prices=statement values the accounts at
// their statements' own prices, to compare with the broker's figures.
router.get("/dashboard", async (req, res) => {
  if (req.query.refresh) refreshPrices();
  res.json(await dashboard(req.userId!, { live: req.query.prices !== "statement" }));
});

// Target mix and alert limits.
router.put("/settings", async (req, res) => {
  const { targets, drift, fall } = req.body ?? {};
  const settings: InvestmentSettings = {
    targets: null,
    drift: num(drift, "drift", { optional: true, min: 1 }) ?? DEFAULT_SETTINGS.drift,
    fall: num(fall, "fall", { optional: true, min: 1 }) ?? DEFAULT_SETTINGS.fall,
  };
  if (targets != null) {
    if (typeof targets !== "object" || Array.isArray(targets)) throw new BadRequest("targets must be an object of percentages");
    const rows = Object.entries(targets).slice(0, 50).map(([k, v]) => [k.slice(0, 120), num(v, `Target for ${k}`, { min: 0 })!] as const);
    const total = rows.reduce((s, [, v]) => s + v, 0);
    if (Math.abs(total - 100) > 0.01) throw new BadRequest(`Targets add up to ${Math.round(total * 10) / 10}%; they need to reach 100%`);
    settings.targets = Object.fromEntries(rows);
  }
  await prisma.user.update({ where: { id: req.userId! }, data: { investmentSettings: settings as unknown as Prisma.InputJsonValue } });
  res.json(settings);
});

// Set (or replace) what an account's statement says; see services/statement.ts for the fields.
router.put("/statements/:accountId", async (req, res) => {
  const userId = req.userId!;
  const account = await prisma.account.findFirst({ where: { id: req.params.accountId, userId } });
  if (!account) return res.status(404).json({ error: "Account not found" });
  if (account.type !== "investment") return res.status(400).json({ error: NOT_INVESTMENT });
  const { asOf, data, history } = readStatement(req.body);
  const day = new Date(asOf);
  if (day > endOfTodayUtc()) throw new BadRequest("A statement can't be dated in the future");
  const row = { asOf: day, data: data as unknown as Prisma.InputJsonValue };
  await prisma.$transaction([
    prisma.investmentStatement.upsert({
      where: { accountId: account.id },
      create: { ...row, accountId: account.id, userId },
      update: row,
    }),
    // The statement knows its period best; days recorded after it stay.
    prisma.investmentValue.deleteMany({ where: { accountId: account.id, date: { lte: day } } }),
    prisma.investmentValue.createMany({
      data: history.map(([date, value, putIn]) => ({ date: new Date(date), value, putIn, accountId: account.id, userId })),
    }),
  ]);
  res.json({ accountId: account.id, asOf, positions: data.positions.length, history: history.length });
});

// Take a statement away: the account counts from its own transactions and trades again.
router.delete("/statements/:accountId", async (req, res) => {
  const where = { accountId: req.params.accountId, userId: req.userId! };
  const statement = await prisma.investmentStatement.findFirst({ where });
  if (!statement) return res.status(404).json({ error: "This account has no statement" });
  await prisma.$transaction([
    prisma.investmentValue.deleteMany({ where: { ...where, date: { lte: statement.asOf } } }),
    prisma.investmentStatement.delete({ where: { id: statement.id } }),
  ]);
  res.status(204).send();
});

// Exchange rate: value of 1 `from` in `to` (default: the user's currency), today or on ?date=YYYY-MM-DD
router.get("/fx", async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId }, select: { currency: true } });
  const from = String(req.query.from ?? "").toUpperCase();
  const to = String(req.query.to ?? user.currency).toUpperCase();
  if (!CURRENCY_CODE.test(from) || !CURRENCY_CODE.test(to)) return res.status(400).json({ error: "from and to must be 3-letter currency codes" });
  const date = req.query.date ? parseDate(req.query.date, "date")! : undefined;
  try {
    res.json({ from, to, date: date?.toISOString().slice(0, 10) ?? null, rate: await fxRate(from, to, date) });
  } catch (e: any) {
    res.status(502).json({ error: `No exchange rate for ${from} to ${to} right now` });
  }
});

// Single ticker price
router.get("/market-price/:ticker", async (req, res) => {
  try {
    const quote = await getQuote(req.params.ticker);
    res.json(quote);
  } catch (e: any) {
    res.status(400).json({ error: `Could not fetch price for ${req.params.ticker}: ${e.message}` });
  }
});

export default router;
