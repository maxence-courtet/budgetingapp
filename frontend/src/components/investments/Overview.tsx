"use client";

import { useState } from "react";
import Link from "next/link";
import { InvestmentAccounts } from "@/components/InvestmentAccounts";
import { Section } from "@/components/planner/Section";
import { ROW_BUTTON } from "@/components/ui/Card";
import { plural } from "@/lib/date";
import { accountColour, accountName, Dashboard, inAccount, longDay, PartProps, percent, percentChange, splitDeposit, sum, tone, whole, wholeChange } from "@/lib/investments";
import { Line, Reading, Table, TimeChart } from "./charts";

const LINK = "underline underline-offset-4 hover:text-fg";

/** What is off, where the next deposit goes, and whether it pays off. */
export function Overview({ data, account, onChange }: PartProps & { onChange: () => void }) {
  const all = account === "all";
  return (
    <div className="space-y-4">
      {data.alerts.length > 0 && all && (
        <Section title="Worth checking">
          <ul role="list" className="divide-y divide-line text-[15px]">
            {data.alerts.map((a) => <li key={a.text} className={`py-3 ${a.kind === "warn" ? "text-fg" : "text-muted"}`}>{a.text}</li>)}
          </ul>
        </Section>
      )}
      {all ? <Mix data={data} /> : <Positions data={data} account={account} />}
      <History data={data} account={account} />
      <InvestmentAccounts accounts={all ? data.accounts : data.accounts.filter((a) => a.id === account)} onChange={onChange} />
    </div>
  );
}

/** Each part of the portfolio against its target, with the next deposit split over what is short. */
function Mix({ data }: { data: Dashboard }) {
  const [deposit, setDeposit] = useState("1000");
  const targets = data.settings.targets;
  const now = Object.fromEntries(data.groups.map((g) => [g.name, g.value]));
  const names = [...data.groups.map((g) => g.name), ...Object.keys(targets ?? {}).filter((k) => !(k in now) && targets![k] > 0)];
  const total = data.views.all.value;
  const target = (k: string) => targets?.[k] ?? 0;
  const buy = splitDeposit(names, now, target, Math.max(0, Number(deposit) || 0));
  if (!names.length) return null;
  return (
    <Section
      title={targets ? "Where the next deposit goes" : "Where your money is"}
      side={targets
        ? <label className="flex items-center gap-2">Deposit, {data.currency} <input type="number" min={0} step={100} value={deposit} onChange={(e) => setDeposit(e.target.value)} className="h-9 w-28 rounded-lg border border-line-strong bg-surface px-2 text-right text-sm text-fg" /></label>
        : <Link href="/investments?view=holdings" className={LINK}>All holdings</Link>}
    >
      <Table head={targets ? ["", "Value", "Now", "Target", "Against target", "Put here"] : ["", "Value", "Share"]} className="[&_table]:text-[15px]">
        {names.map((k, i) => {
          const value = now[k] ?? 0;
          const off = value - (total * target(k)) / 100;
          return (
            <tr key={k}>
              <th scope="row" className="!font-[550]">{k}</th>
              <td>{whole(value)}</td>
              <td>{percent(total ? value / total : 0)}</td>
              {targets && <td>{target(k)}%</td>}
              {targets && <td className={Math.abs(off) / total > data.settings.drift / 100 ? "text-loss" : "text-muted"}>{Math.abs(off) < total / 200 ? "On target" : `${whole(Math.abs(off))} ${off > 0 ? "over" : "under"}`}</td>}
              {targets && <td className="font-semibold text-fg">{buy[i] >= 0.5 ? whole(buy[i]) : "–"}</td>}
            </tr>
          );
        })}
        <tr className="font-semibold text-fg">
          <th scope="row" className="!font-semibold">Total</th>
          <td>{whole(total)}</td><td>{percent(1, 0)}</td>
          {targets && <><td /><td /><td>{whole(sum(buy, (x) => x))}</td></>}
        </tr>
      </Table>
      {!targets && (
        <div className="-mx-5 flex items-center justify-between gap-4 pl-5 pr-3 py-2 border-t border-line text-sm text-muted">
          Set the mix you want, and this table shows where your next deposit should go.
          <Link href="/investments?view=target" className={`${ROW_BUTTON} inline-flex items-center`}>Set target mix</Link>
        </div>
      )}
      <PriceNote data={data} />
    </Section>
  );
}

const TOP = 10;

/** One account's holdings, largest first. */
function Positions({ data, account }: PartProps) {
  const v = data.views[account];
  const held = inAccount(data.holdings, account).filter((h) => h.quantity > 0).sort((a, b) => b.value - a.value);
  const rest = held.slice(TOP);
  const share = (n: number) => percent(v.value > 0 ? n / v.value : null);
  return (
    <Section title={accountName(data, account)} side={<Link href={`/investments?view=holdings&account=${account}`} className={LINK}>All holdings</Link>}>
      {held.length || v.value ? (
        <Table head={["", "Value", "Share", "Gain or loss"]} className="[&_table]:text-[15px]">
          {held.slice(0, TOP).map((h) => (
            <tr key={h.symbol}><th scope="row" className="!font-[550]">{h.name}</th><td>{whole(h.value)}</td><td>{share(h.value)}</td><td className={tone(h.total)}>{wholeChange(h.total)}</td></tr>
          ))}
          {rest.length > 0 && <tr className="text-muted"><th scope="row">{plural(rest.length, "smaller holding")}</th><td>{whole(sum(rest, (h) => h.value))}</td><td>{share(sum(rest, (h) => h.value))}</td><td className={tone(sum(rest, (h) => h.total))}>{wholeChange(sum(rest, (h) => h.total))}</td></tr>}
          <tr><th scope="row">Cash</th><td>{whole(v.cash)}</td><td>{share(v.cash)}</td><td>–</td></tr>
          <tr className="font-semibold text-fg"><th scope="row" className="!font-semibold">Total</th><td>{whole(v.value)}</td><td>{percent(1, 0)}</td><td className={tone(v.gain)}>{wholeChange(v.gain)}</td></tr>
        </Table>
      ) : <p className="py-5 text-[15px] text-muted">No holdings yet. Add a trade below.</p>}
      <PriceNote data={data} />
    </Section>
  );
}

function PriceNote({ data }: { data: Dashboard }) {
  const text = priceNote(data);
  return text && <p className="mt-3 text-xs text-muted">{text} <Link href="/investments?view=sources" className={LINK}>See the sources</Link></p>;
}

/** Where the prices come from, and from when. */
function priceNote(data: Dashboard) {
  const { live, statement, none } = data.prices;
  if (!live && !statement && !none) return "";
  const dates = [...new Set(data.accounts.map((a) => a.statementDate).filter((d): d is string => !!d))].sort();
  const old = statement ? `${plural(statement, "holding")} at the price of ${dates.length === 1 ? longDay(dates[0]) : "their statement"}` : "";
  const now = live ? `${statement || none ? plural(live, "holding") : "All holdings"} at today’s price` : "";
  return [now, old].filter(Boolean).join(", ") + (none ? `, ${none} without a price` : "") + ".";
}

const RANGES = [
  { name: "1 year", days: 366 },
  { name: "3 years", days: 1097 },
  { name: "All", days: Infinity },
];

/** Value against money put in; with several accounts, one band each. Index funds can be laid over it. */
function History({ data, account }: PartProps) {
  const [range, setRange] = useState(2);
  const [against, setAgainst] = useState<string[]>([]);
  const h = data.views[account].history;
  if (h.dates.length < 2) return null;
  const last = Date.parse(h.dates[h.dates.length - 1]);
  const from = Math.max(0, Math.min(h.dates.length - 2, h.dates.findIndex((d) => last - Date.parse(d) <= RANGES[range].days * 864e5)));
  const dates = h.dates.slice(from);
  const split = account === "all" ? data.accounts.filter((a) => data.views[a.id].history.dates.length) : [];
  const carried = (id: string) => {
    const own = data.views[id].history;
    let i = -1;
    return h.dates.map((d) => {
      while (i + 1 < own.dates.length && own.dates[i + 1] <= d) i++;
      return i < 0 ? 0 : own.value[i];
    }).slice(from);
  };
  const areas: Line[] = split.length > 1
    ? split.map((a) => ({ name: a.name, colour: accountColour(data, a.id), values: carried(a.id) }))
    : [{ name: "Value", colour: accountColour(data, account), values: h.value.slice(from) }];
  const compare = h.compare.map((c, i) => ({ name: c.name, colour: `var(--chart-${[7, 5][i % 2]})`, values: c.values.slice(from) }));
  const lines: Line[] = [{ name: "Money put in", colour: "var(--fg-2)", values: h.putIn.slice(from), stepped: true }, ...compare.filter((c) => against.includes(c.name))];
  const values = h.value.slice(from);
  const putIn = h.putIn.slice(from);

  return (
    <Section
      title="Value against money put in"
      side={
        <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1">
          {compare.length > 0 && (
            <div role="group" aria-label="Compare with" className="flex gap-3">
              {compare.map((c) => (
                <label key={c.name} className="flex items-center gap-1.5 cursor-pointer hover:text-fg">
                  <input type="checkbox" className="accent-[var(--fg)]" checked={against.includes(c.name)} onChange={() => setAgainst((x) => (x.includes(c.name) ? x.filter((n) => n !== c.name) : [...x, c.name]))} />
                  {c.name}
                </label>
              ))}
            </div>
          )}
          <div role="group" aria-label="Period" className="flex gap-0.5 -mr-3">
            {RANGES.map((r, i) => (
              <button key={r.name} type="button" aria-pressed={i === range} onClick={() => setRange(i)} className={`h-9 px-3 rounded-lg ${i === range ? "bg-surface-2 font-semibold text-fg" : "hover:bg-surface-2 hover:text-fg"}`}>{r.name}</button>
            ))}
          </div>
        </div>
      }
    >
      <div className="pt-4">
        <TimeChart
          dates={dates}
          areas={areas}
          lines={lines}
          label={`Value from ${whole(values[0])} on ${longDay(dates[0])} to ${whole(values[values.length - 1])} on ${longDay(dates[dates.length - 1])}`}
          readout={(i) => {
            const gain = values[i] - putIn[i];
            return (
              <div className="flex flex-wrap gap-x-7 gap-y-3">
                <Reading name={dates[i] === data.today ? "Today" : "On"}>{longDay(dates[i])}</Reading>
                {areas.length > 1 && <Reading name="Total">{whole(values[i])}</Reading>}
                {areas.map((a) => <Reading key={a.name} name={a.name} colour={a.colour}>{whole(a.values[i] ?? 0)}</Reading>)}
                {lines.map((l) => <Reading key={l.name} name={l.name} colour={l.colour}>{l.values[i] === null ? "–" : whole(l.values[i]!)}</Reading>)}
                <Reading name="Gain or loss"><span className={tone(gain)}>{wholeChange(gain)}{putIn[i] > 0 && ` (${percentChange(gain / putIn[i])})`}</span></Reading>
              </div>
            );
          }}
        />
        {against.length > 0 && <p className="mt-2 text-xs text-muted">The index funds show the same deposits on the same days, up to {longDay(data.accounts.find((a) => a.statementDate)?.statementDate ?? data.lastDay)}, without fees.</p>}
      </div>
    </Section>
  );
}
