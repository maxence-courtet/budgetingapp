
interface QuoteResult {
  price: number;
  currency: string;
  name: string;
  change: number;
  changePercent: number;
  marketCap?: number;
  /** When the price was set on the market, if the source says so. */
  at: string | null;
}

interface CacheEntry {
  data: QuoteResult;
  fetchedAt: number;
}

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const cache = new Map<string, CacheEntry>();

/** From seconds since 1970. */
const moment = (seconds: unknown) => (typeof seconds === "number" && seconds > 0 ? new Date(seconds * 1000).toISOString() : null);

export async function getQuote(ticker: string): Promise<QuoteResult> {
  const upperTicker = ticker.toUpperCase();
  const cached = cache.get(upperTicker);

  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const data = await fetchChartQuote(upperTicker);

  cache.set(upperTicker, { data, fetchedAt: Date.now() });
  return data;
}

/**
 * Price from Yahoo's public chart endpoint. The yahoo-finance2 v2 quote() call needs a
 * cookie/crumb handshake that Yahoo now answers with "Too Many Requests"; this endpoint doesn't.
 */
async function fetchChartQuote(ticker: string): Promise<QuoteResult> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=1d&interval=1d`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (LifeHub)" } });
  if (!res.ok) throw new Error(`Yahoo returned ${res.status} for ${ticker}`);
  const body = (await res.json()) as {
    chart?: { result?: { meta?: Record<string, any> }[]; error?: { description?: string } | null };
  };
  const meta = body.chart?.result?.[0]?.meta;
  if (!meta?.regularMarketPrice) {
    throw new Error(body.chart?.error?.description ?? `No price available for ${ticker}`);
  }
  const price: number = meta.regularMarketPrice;
  const previous: number | undefined = meta.chartPreviousClose ?? meta.previousClose;
  const change = previous ? price - previous : 0;
  return {
    price,
    currency: meta.currency ?? "USD",
    name: meta.longName ?? meta.shortName ?? ticker,
    change,
    changePercent: previous ? (change / previous) * 100 : 0,
    at: moment(meta.regularMarketTime),
  };
}

export async function getQuotes(tickers: string[]): Promise<Map<string, QuoteResult>> {
  const results = new Map<string, QuoteResult>();
  await Promise.all(
    tickers.map(async (ticker) => {
      try {
        results.set(ticker.toUpperCase(), await getQuote(ticker));
      } catch {
        // skip failed tickers silently — portfolio still renders without price
      }
    })
  );
  return results;
}

export function clearCache(tickers?: string[]) {
  if (!tickers) return cache.clear();
  tickers.forEach((t) => cache.delete(t.toUpperCase()));
}

/** Coins are priced by their CoinGecko id, written "coingecko:bitcoin": symbols of small coins are not unique. */
const COINGECKO = "coingecko:";
const coinCache = new Map<string, CacheEntry>();

export const isCoinId = (id: string) => id.startsWith(COINGECKO);

/** Prices of coins in `currency`, fetched in one request (cached like quotes). Coins without a price are left out. */
export async function getCoinQuotes(priceIds: string[], currency: string): Promise<Map<string, QuoteResult>> {
  const out = new Map<string, QuoteResult>();
  const missing: string[] = [];
  for (const id of new Set(priceIds)) {
    const hit = coinCache.get(`${id}:${currency}`);
    if (hit && Date.now() - hit.fetchedAt < CACHE_TTL_MS) out.set(id, hit.data);
    else missing.push(id);
  }
  if (!missing.length) return out;
  try {
    const cur = currency.toLowerCase();
    const ids = missing.map((id) => id.slice(COINGECKO.length)).join(",");
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=${cur}&include_24hr_change=true&include_last_updated_at=true`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) throw new Error(`CoinGecko returned ${res.status}`);
    const body = (await res.json()) as Record<string, Record<string, number | null>>;
    for (const id of missing) {
      const row = body[id.slice(COINGECKO.length)];
      const price = row?.[cur];
      if (typeof price !== "number") continue;
      const changePercent = row[`${cur}_24h_change`] ?? 0;
      const data = { price, currency, name: "", change: price - price / (1 + changePercent / 100), changePercent, at: moment(row.last_updated_at) };
      coinCache.set(`${id}:${currency}`, { data, fetchedAt: Date.now() });
      out.set(id, data);
    }
  } catch (err) {
    // The page falls back to the statement's prices.
    console.warn("Coin prices unavailable:", (err as Error).message);
  }
  return out;
}

export function clearCoinCache() {
  coinCache.clear();
}
