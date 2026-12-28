// Two made-up investment accounts for the demo: a broker (shares and funds) and a crypto app, each with a statement.
// Nothing here is anybody's data. The tickers don't exist, so no live price replaces the made-up ones; prices follow a fixed pseudo-random walk, so every run gives the same figures.
const DAY = 86_400_000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function random(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const FUNDS = [
  { symbol: "SAMPLE-WORLD", name: "Sample World Fund", assetType: "ETF", group: "World funds", country: "World", yearlyCost: 0.06, start: 92, drift: 0.0024, swing: 0.022, every: 4, amount: 700, contents: { NVIDIA: 4.5, Apple: 4.1, Microsoft: 3.6, Amazon: 2.3, Alphabet: 2.2 } },
  { symbol: "SAMPLE-SWISS", name: "Sample Swiss Fund", assetType: "ETF", group: "Swiss funds", country: "Switzerland", exposure: "CHF", yearlyCost: 0.5, start: 43, drift: 0.0013, swing: 0.02, every: 8, amount: 600, contents: { Roche: 12, "Nestlé": 11.5, Novartis: 11, UBS: 6 } },
  { symbol: "SAMPLE-SHARE", name: "Sample Company", assetType: "STOCK", group: "Single stocks", country: "United States", start: 168, drift: 0.002, swing: 0.035, every: 26, amount: 900 },
];
const COINS = [
  { symbol: "SAMPLECOIN-A", name: "Sample Coin A", assetType: "CRYPTO", group: "Bitcoin", start: 27000, drift: 0.006, swing: 0.06, every: 6, amount: 220 },
  { symbol: "SAMPLECOIN-B", name: "Sample Coin B", assetType: "CRYPTO", group: "Ethereum", start: 1800, drift: 0.002, swing: 0.07, every: 9, amount: 180 },
  { symbol: "SAMPLECOIN-C", name: "Sample Coin C", assetType: "CRYPTO", group: "Other crypto", start: 1, drift: -0.012, swing: 0.1, every: 30, amount: 90 },
];

/** An account that buys on a fixed rhythm for three years, up to `asOf`. */
function account(list, { asOf, seed, feeRate, payout }) {
  const rnd = random(seed);
  const end = Date.parse(asOf);
  const weeks = 156;
  const held = list.map((x) => ({ ...x, price: x.start, quantity: 0, cost: 0, income: 0 }));
  const trades = [], flows = [], fees = [], income = [], history = [], fund = [], yearEnd = [];
  let cash = 0, putIn = 0, index = 100, units = 0;
  for (let w = 0; w <= weeks; w++) {
    const date = iso(end - (weeks - w) * 7 * DAY);
    index *= 1 + 0.0022 + (rnd() - 0.5) * 0.04;
    if (w % 4 === 0) {
      const amount = list === FUNDS ? 900 : 200;
      flows.push([date, amount]);
      cash += amount;
      putIn += amount;
      units += amount / index;
    }
    for (const h of held) {
      h.price *= 1 + h.drift + (rnd() - 0.5) * 2 * h.swing;
      if (w % h.every === 1 && cash > h.amount) {
        const quantity = round(h.amount / h.price, h.assetType === "CRYPTO" ? 6 : 0) || 1;
        const fee = round(quantity * h.price * feeRate + (list === FUNDS ? 5 : 0));
        const price = round(h.price, 4);
        cash -= quantity * price + fee;
        h.quantity += quantity;
        h.cost += quantity * price + fee;
        trades.push({ ticker: h.symbol, assetType: h.assetType, tradeType: "BUY", quantity, pricePerUnit: price, fees: fee, date });
        fees.push({ date, kind: "Trading fee", amount: fee });
      }
      if (h.quantity && w % 13 === 6 && h.symbol !== "SAMPLECOIN-C") {
        const gross = round(h.quantity * h.price * payout);
        const tax = list === FUNDS ? round(gross * 0.15) : 0;
        cash += gross - tax;
        h.income += gross - tax;
        income.push({ date, kind: list === FUNDS ? "Dividend" : "Yield", symbol: h.symbol, gross, tax, net: round(gross - tax) });
      }
    }
    if (list === FUNDS && w % 13 === 12) {
      cash -= 12;
      fees.push({ date, kind: "Custody fee", amount: 12 });
    }
    const value = round(cash + held.reduce((s, h) => s + h.quantity * h.price, 0));
    history.push([date, value, putIn]);
    fund.push([date, round(units * index)]);
    if (iso(Date.parse(date) + 7 * DAY).slice(0, 4) !== date.slice(0, 4)) {
      yearEnd.push({ year: +date.slice(0, 4), total: value, cash: round(cash), rows: held.filter((h) => h.quantity).map((h) => [h.name, round(h.quantity, 6), round(h.quantity * h.price)]) });
    }
  }
  return {
    trades,
    statement: {
      asOf,
      cash: [{ currency: "USD", amount: round(cash), rate: 1 }],
      positions: held.map(({ start, drift, swing, every, amount, price, ...h }) => ({ ...h, quantity: round(h.quantity, 6), cost: round(h.cost), income: round(h.income), realised: 0, price: round(price, 4), currency: "USD", rate: 1 })),
      flows, fees, income, yearEnd, history,
      compare: [{ name: "S&P 500 fund", points: fund }],
    },
  };
}

export function sampleInvestments(asOf = iso(Date.now() - 5 * DAY)) {
  return [
    { name: "Broker", ...account(FUNDS, { asOf, seed: 11, feeRate: 0.001, payout: 0.004 }) },
    { name: "Crypto app", ...account(COINS, { asOf, seed: 29, feeRate: 0.01, payout: 0.003 }) },
  ];
}
