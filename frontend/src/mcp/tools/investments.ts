import { z } from "zod";
import { api } from "../client";

export const investmentTools = [
  {
    name: "get_portfolio",
    description:
      "Get current investment portfolio with live market prices, holdings, cost basis, and gain/loss per position, " +
      "plus each investment account with its cash, holdings value and total.",
    inputSchema: z.object({}),
    handler: async () => api("/investments/portfolio"),
  },
  {
    name: "log_trade",
    description:
      "Record what happened in an investment account (account type 'investment'): a trade, dividend, reward in units, other income, account fee, deposit or withdrawal. " +
      "A buy takes quantity × price + fees from that account's cash; a sell adds quantity × price − fees. " +
      "A DIVIDEND or INCOME adds pricePerUnit (the amount, quantity 1) minus tax; a REWARD adds units and counts as income. " +
      "Money from one of the user's own accounts in Hive should be logged as a TRANSFER instead; DEPOSIT and WITHDRAWAL are for money from or to outside Hive.",
    inputSchema: z.object({
      ticker: z.string().default("").describe("Stock/crypto ticker symbol, e.g. AAPL, BTC-USD; empty for income, fees, deposits and withdrawals"),
      assetType: z.enum(["STOCK", "ETF", "CRYPTO", "OTHER"]).default("OTHER"),
      tradeType: z.enum(["BUY", "SELL", "DIVIDEND", "REWARD", "INCOME", "FEE", "DEPOSIT", "WITHDRAWAL"]),
      accountId: z.string().describe("Investment account ID"),
      quantity: z.number().positive().default(1),
      pricePerUnit: z.number().positive().describe("Price of one unit, or the amount when no units move"),
      fees: z.number().default(0),
      tax: z.number().default(0).describe("Tax withheld from a dividend or other income"),
      currency: z.string().optional().describe("Currency of the price and fees, e.g. USD; default the user's currency"),
      fxRate: z
        .number()
        .positive()
        .optional()
        .describe("Value of 1 unit of `currency` in the user's currency on the trade date; looked up if omitted"),
      date: z.string().describe("ISO date YYYY-MM-DD"),
      notes: z.string().optional(),
    }),
    handler: async (data: any) => {
      return api("/investments/trades", { method: "POST", body: data });
    },
  },
  {
    name: "add_investment_fee",
    description:
      "Record a fee an investment account charges on its own (custody, management, account fee). It is taken from " +
      "that account's cash as paid spending under the 'Investment fees' category. Fees of a single trade go on the trade.",
    inputSchema: z.object({
      accountId: z.string().describe("Investment account ID"),
      amount: z.number().positive(),
      date: z.string().optional().describe("ISO date YYYY-MM-DD, default today"),
      description: z.string().optional().describe("e.g. 'Custody fee Q3'"),
    }),
    handler: async (data: any) => api("/investments/fees", { method: "POST", body: data }),
  },
  {
    name: "get_market_price",
    description: "Get the current market price for a ticker symbol.",
    inputSchema: z.object({
      ticker: z.string().describe("Ticker symbol, e.g. AAPL, MSFT, BTC-USD"),
    }),
    handler: async ({ ticker }: { ticker: string }) => {
      return api(`/investments/market-price/${encodeURIComponent(ticker)}`);
    },
  },
];
