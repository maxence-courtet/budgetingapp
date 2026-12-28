"use client";

import { ReactNode, useState } from "react";
import { Section } from "@/components/planner/Section";
import { plural } from "@/lib/date";
import { fmtIn, getDisplayCurrency } from "@/lib/format";
import { accountName, amount, cell, cellChange, exact, Check, Holding, inAccount, longDay, PartProps, whole } from "@/lib/investments";
import { Table } from "./charts";

/** "today 16:42", or the day when it is older. */
function when(at: string | null) {
  if (!at) return null;
  const d = new Date(at);
  const clock = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `today ${clock}` : `${longDay(at.slice(0, 10))} ${clock}`;
}
const latest = (rows: (string | null)[]) => rows.reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null);
const rateText = (r: number) => r.toFixed(4);
const price = (h: Holding) => (h.price === null ? "None" : h.price < 1 ? `${h.currency ?? getDisplayCurrency()} ${h.price.toPrecision(3)}` : fmtIn(h.price, h.currency));

export function Sources({ data, account }: PartProps) {
  const held = inAccount(data.holdings, account).filter((h) => h.quantity > 0);
  const accounts = data.accounts.filter((a) => account === "all" || a.id === account);
  const live = held.filter((h) => h.priceSource === "live");
  const old = held.filter((h) => h.priceSource === "statement");
  const none = held.filter((h) => h.priceSource === "none");
  const providers = (["Yahoo Finance", "CoinGecko"] as const).map((name) => ({ name, rows: live.filter((h) => h.provider === name), missing: old.filter((h) => h.provider === name) }));
  const rates = data.rates.filter((r) => held.some((h) => h.currency === r.currency));
  const cash = data.views[account].cash;
  // Some small coins are no longer traded: their last price can be years old.
  const stale = live.filter((h) => h.priceAt && Date.parse(data.today) - Date.parse(h.priceAt) > 7 * 864e5);
  const statementDay = (h: Holding) => data.accounts.find((a) => a.id === h.accountId)?.statementDate ?? null;
  const oldDays = [...new Set(old.map(statementDay).filter((d): d is string => !!d))];

  return (
    <div className="space-y-10">
      <Section title="How your total is worked out">
        <Sum
          parts={[
            {
              name: "Units",
              value: plural(held.length, "holding"),
              from: accounts.map((a) => (
                <Source key={a.id} name={a.name}>{starts(a) ? `Statement of ${longDay(a.statementDate!)}, ${a.since.trades ? plural(a.since.trades, "trade") : "no trades"} since` : `${plural(a.since.trades, "trade")} in Hive`}</Source>
              )),
            },
            {
              sign: "×",
              name: "Price",
              value: old.length || none.length ? `${live.length} of ${held.length} live` : "All live",
              from: [
                ...providers.filter((p) => p.rows.length).map((p) => <Source key={p.name} name={p.name}>{p.name === "CoinGecko" ? plural(p.rows.length, "coin") : plural(p.rows.length, "holding")}{latest(p.rows.map((h) => h.priceAt)) && `, ${when(latest(p.rows.map((h) => h.priceAt)))}`}</Source>),
                ...(old.length ? [<Source key="old" name="Statement">{plural(old.length, "holding")}{oldDays.length === 1 && `, ${longDay(oldDays[0])}`}</Source>] : []),
                ...(none.length ? [<Source key="none" name="No price found">{none.length > 5 ? plural(none.length, "holding") : none.map((h) => h.name).join(", ")}</Source>] : []),
              ],
            },
            {
              sign: "×",
              name: "Exchange rate",
              value: rates.length ? `Into ${data.currency}` : "Not needed",
              from: rates.map((r) => <Source key={r.currency} name={`1 ${r.currency} = ${rateText(r.rate)} ${data.currency}`}>{r.at ? `Yahoo Finance, ${when(r.at)}` : "Statement"}</Source>),
            },
            {
              sign: "+",
              name: "Cash",
              value: whole(cash),
              from: accounts.map((a) => <Source key={a.id} name={a.name}>{starts(a) ? "Statement, then trades, deposits, income and fees" : "Your deposits, trades, income and fees in Hive"}</Source>),
            },
            { sign: "=", name: "Total", value: whole(data.views[account].value), from: [] },
          ]}
        />
        {providers.filter((p) => p.missing.length).map((p) => (
          <p key={p.name} className="mt-4 text-sm text-fg-2">{p.name} gave no price for {plural(p.missing.length, "holding")}, so {p.missing.length === 1 ? "it counts" : "they count"} at the statement’s price. Try “Refresh prices” in a few minutes.</p>
        ))}
        {stale.length > 0 && (
          <p className="mt-4 text-sm text-fg-2">
            {stale.length === 1 ? "One price is" : `${stale.length} prices are`} more than a week old: {stale.slice(0, 8).map((h) => `${h.name} (${longDay(h.priceAt!.slice(0, 10))}, ${exact(h.value)})`).join(", ")}{stale.length > 8 && ` and ${stale.length - 8} more`}.
          </p>
        )}
      </Section>

      {held.length > 0 && <OneHolding held={held} data={data} account={account} />}

      {accounts.map((a) => a.check && <Comparison key={a.id} name={accounts.length > 1 || account !== "all" ? a.name : "Your entries"} check={a.check} />)}

      <Section title="What updates, and when">
        <Table head={["", <Left key="from">Comes from</Left>, <Left key="when">Updates</Left>]}>
          {groups(accounts.filter(starts).map((a) => a.name)).map((g) => g.rows.map(([what, from], i) => (
            <tr key={what} className="align-top">
              <th scope="row" className="min-w-36">{what}</th>
              <td className="left !whitespace-normal min-w-36 text-fg-2">{from}</td>
              <td className={`left !whitespace-normal min-w-36 ${i ? "text-muted" : "text-fg font-medium"}`}>{g.when}</td>
            </tr>
          )))}
        </Table>
      </Section>
    </div>
  );
}

/** The account counts from its statement, with later entries on top. */
const starts = (a: PartProps["data"]["accounts"][number]) => a.statementDate !== null && !a.check;

/** Entries up to the statement's day next to the statement. */
function Comparison({ name, check }: { name: string; check: Check }) {
  return (
    <Section title={`${name} against its statement`} side={longDay(check.date)}>
      <Table head={["", "Your entries", "Statement", "Difference"]}>
        <tr>
          <th scope="row">Holdings with the same units</th>
          <td>{check.holdings - check.units.length} of {check.holdings}</td><td /><td />
        </tr>
        {check.units.slice(0, 20).map((u) => (
          <tr key={u.name}><th scope="row">{u.name}, units</th><td>{amount(u.entries)}</td><td>{amount(u.statement)}</td><td>{u.entries > u.statement ? "+" : "−"}{amount(Math.abs(u.entries - u.statement))}</td></tr>
        ))}
        {check.money.map((m) => (
          <tr key={m.name}><th scope="row">{m.name}</th><td>{cell(m.entries)}</td><td>{cell(m.statement)}</td><td className="text-fg font-medium">{Math.abs(m.entries - m.statement) < 0.05 ? "None" : cellChange(m.entries - m.statement)}</td></tr>
        ))}
      </Table>
    </Section>
  );
}

/** `fromStatement`: names of the accounts that start from a statement. */
const groups = (fromStatement: string[]): { when: string; rows: [what: string, from: string][] }[] => {
  const also = fromStatement.length ? `, after the statement for ${fromStatement.join(" and ")}` : "";
  return [
  {
    when: "By itself, when you open the page",
    rows: [
      ["Share and fund prices", "Yahoo Finance, at most every 15 minutes"],
      ["Coin prices", "CoinGecko, at most every 15 minutes"],
      ["Exchange rates", "Yahoo Finance, at most every hour"],
      ["Value chart", "The history in the statement, then one point for each day you open the page"],
    ],
  },
  {
    when: "When you add something",
    rows: [
      ["Units and cost", `Your trades and rewards${also}`],
      ["Cash and money put in", `Your deposits, transfers, trades, income and fees${also}`],
      ["Dividends, yield and fees", `What you record${also}`],
    ],
  },
  {
    when: "Only with a new statement",
    rows: [
      ["Companies in a fund, its country and yearly cost", "The statement"],
      ["Year-end tax values", "The statement"],
      ["Index fund comparison", "The statement"],
    ],
  },
  ];
};

const Left = ({ children }: { children: ReactNode }) => <span className="block text-left">{children}</span>;

/** The same sum for one holding, with the source of each number. */
function OneHolding({ held, data, account }: PartProps & { held: Holding[] }) {
  const key = (h: Holding) => `${h.accountId}:${h.symbol}`;
  const [picked, setPicked] = useState("");
  const h = held.find((x) => key(x) === picked) ?? held[0];
  const day = data.accounts.find((a) => a.id === h.accountId)?.statementDate ?? null;
  const change = h.quantity - (h.statementQuantity ?? 0);
  const changed = Math.abs(change) > 1e-9;
  const foreign = h.currency !== null && h.currency !== data.currency;
  const atCost = h.priceSource === "none" && h.value > 0;
  return (
    <Section
      title="One holding, step by step"
      side={
        <select aria-label="Holding" value={key(h)} onChange={(e) => setPicked(e.target.value)} className="h-8 max-w-48 rounded-lg border border-line-strong bg-surface px-2 text-sm text-fg">
          {held.map((x) => <option key={key(x)} value={key(x)}>{x.name}{account === "all" && held.some((y) => y !== x && y.name === x.name) ? ` (${accountName(data, x.accountId)})` : ""}</option>)}
        </select>
      }
    >
      <Sum
        parts={[
          {
            name: "Units",
            value: amount(h.quantity),
            from: h.statementQuantity === null || !day
              ? [<Source key="t" name="Your trades">{amount(h.quantity)}</Source>]
              : [
                  <Source key="s" name={`Statement of ${longDay(day)}`}>{amount(h.statementQuantity)}</Source>,
                  <Source key="t" name="Trades since">{changed ? `${change > 0 ? "+" : "−"}${amount(Math.abs(change))}` : "None"}</Source>,
                ],
          },
          {
            sign: "×",
            name: "Price",
            value: price(h),
            from: [
              h.priceSource === "live" ? <Source key="p" name={h.provider}>{[h.symbol !== h.name && h.symbol, when(h.priceAt)].filter(Boolean).join(", ")}</Source>
                : h.priceSource === "statement" && day ? <Source key="p" name="Statement">{longDay(day)}, {h.provider} gave no price</Source>
                : <Source key="p" name="No price found">{atCost ? "Counted at what you paid" : "Counted as zero"}</Source>,
            ],
          },
          ...(foreign && h.rate !== null ? [{
            sign: "×",
            name: "Exchange rate",
            value: rateText(h.rate),
            from: [<Source key="r" name={`${h.currency} to ${data.currency}`}>{h.priceSource === "live" ? `Yahoo Finance${when(data.rates.find((r) => r.currency === h.currency)?.at ?? null) ? `, ${when(data.rates.find((r) => r.currency === h.currency)!.at)}` : ""}` : "Statement"}</Source>],
          }] : []),
          {
            sign: "=",
            name: "Value",
            value: exact(h.value),
            from: [<Source key="c" name="Of which gain or loss">{exact(h.unrealised)}, on a cost of {exact(h.cost)}</Source>],
          },
        ]}
      />
    </Section>
  );
}

const Source = ({ name, children }: { name: string; children: ReactNode }) => (
  <li>
    <span className="block text-fg-2">{name}</span>
    <span className="block text-muted">{children}</span>
  </li>
);

/** A sum written out: each part with its sign, and under it where it comes from. Stacks on small screens. */
function Sum({ parts }: { parts: { sign?: string; name: string; value: string; from: ReactNode[] }[] }) {
  return (
    <ol role="list" className="pt-4 flex flex-col lg:flex-row gap-y-3 lg:gap-x-2">
      {parts.map((p) => (
        <li key={p.name} className="lg:flex-1 min-w-0 flex lg:block gap-3">
          <span className="w-5 shrink-0 lg:hidden text-center text-lg text-muted" aria-hidden="true">{p.sign}</span>
          <div className={`flex-1 min-w-0 h-full rounded-lg border p-3 ${p.sign === "=" ? "border-fg" : "border-line-strong"}`}>
            <p className="text-xs text-muted">{p.sign && <span className="hidden lg:inline font-semibold text-fg mr-1.5">{p.sign}</span>}{p.name}</p>
            <p className="mt-0.5 text-lg font-semibold tracking-tight text-fg break-words">{p.value}</p>
            {p.from.length > 0 && <ul role="list" className="mt-2 pt-2 border-t border-line space-y-1.5 text-xs">{p.from}</ul>}
          </div>
        </li>
      ))}
    </ol>
  );
}
