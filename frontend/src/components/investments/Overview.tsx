"use client";

import { useState } from "react";
import Link from "next/link";
import { InvestmentAccounts } from "@/components/InvestmentAccounts";
import { Section } from "@/components/planner/Section";
import { plural } from "@/lib/date";
import { accountColour, accountName, Dashboard, inAccount, longDay, PartProps, percent, percentChange, sum, tone, whole, wholeChange } from "@/lib/investments";
import { BarList, Line, Reading, Table, TimeChart } from "./charts";

export function Overview({ data, account, onChange }: PartProps & { onChange: () => void }) {
  const v = data.views[account];
  const all = account === "all";
  const held = inAccount(data.holdings, account).filter((h) => h.quantity > 0);
  const income = sum(inAccount(data.income, account), (r) => r.net);
  const fees = sum(inAccount(data.fees, account), (f) => f.amount);
  const largest = held.filter((h) => h.value > 0).slice(0, 10);

  return (
    <div className="space-y-10">
      <div>
        <p className="text-[40px] sm:text-5xl font-semibold tracking-tight leading-none text-fg">{whole(v.value)}</p>
        <p className="mt-3 text-base text-fg-2">
          {v.putIn > 0 ? <><span className={`font-medium ${tone(v.gain)}`}>{wholeChange(v.gain)} ({percentChange(v.gainPct)})</span> on {whole(v.putIn)} put in</> : "Record a transfer into the account to see your gain."}
        </p>
        <p className="mt-1 text-xs text-muted">{priceNote(data)} {data.holdings.length > 0 && <Link href="/investments?view=sources" className="underline underline-offset-4 hover:text-fg">See the sources</Link>}</p>
        <dl className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-6 gap-y-5 border-t border-line pt-5">
          <Figure name="Last trading day" value={v.dayChange === null ? "–" : wholeChange(v.dayChange)} note={percentChange(v.dayChangePct, 2)} className={tone(v.dayChange)} />
          <Figure name="Return per year" value={percentChange(v.moneyWeighted)} note="counting when you paid in" className={tone(v.moneyWeighted)} />
          <Figure name="Income received" value={whole(income)} note="after tax withheld" />
          <Figure name="Fees paid" value={whole(fees)} note={v.putIn > 0 ? `${percent(fees / v.putIn, 2)} of money put in` : ""} />
          <Figure name="Cash" value={whole(v.cash)} note={v.value > 0 ? `${percent(v.cash / v.value)} of the total` : ""} />
        </dl>
      </div>

      <History data={data} account={account} />

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        {all && (
          <Section title="Where the money sits">
            <BarList rows={data.groups.map((g) => ({ name: g.name, value: g.value, colour: g.name === "Cash" ? "var(--faint)" : undefined, text: `${whole(g.value)} · ${percent(g.value / v.value, 0)}` }))} />
          </Section>
        )}
        <Section title="Largest holdings" side={v.value > 0 && largest.length > 1 ? `${percent(sum(largest, (h) => h.value) / v.value, 0)} of the total` : undefined}>
          {largest.length ? (
            <>
              <BarList rows={largest.map((h) => ({ name: h.name, value: h.value, colour: accountColour(data, h.accountId), text: `${whole(h.value)} · ${percent(h.value / v.value, 0)}` }))} />
              {all && data.accounts.length > 1 && (
                <ul role="list" className="mt-2 flex flex-wrap gap-x-4 text-xs text-muted">
                  {data.accounts.filter((a) => a.holdingsValue > 0).map((a) => <li key={a.id} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: accountColour(data, a.id) }} />{a.name}</li>)}
                </ul>
              )}
            </>
          ) : <p className="pt-3 text-sm text-muted">No holdings yet. Add a trade under Accounts.</p>}
        </Section>
        {!all && <ResultPerHolding data={data} account={account} />}
      </div>

      {data.alerts.length > 0 && all && (
        <Section title="Worth checking">
          <ul role="list" className="divide-y divide-line text-sm">
            {data.alerts.map((a) => <li key={a.text} className={`py-2.5 ${a.kind === "warn" ? "text-fg" : "text-muted"}`}>{a.text}</li>)}
          </ul>
        </Section>
      )}

      {all && data.accounts.length > 1 && <SideBySide data={data} />}
      {all && <InvestmentAccounts accounts={data.accounts} onChange={onChange} />}
    </div>
  );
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

function Figure({ name, value, note, className = "" }: { name: string; value: string; note?: string; className?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{name}</dt>
      <dd className={`mt-1 text-xl font-semibold tracking-tight ${className || "text-fg"}`}>{value}</dd>
      {note && note !== "–" && <dd className="mt-0.5 text-xs text-muted">{note}</dd>}
    </div>
  );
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
        <div className="flex flex-wrap justify-end gap-x-5 gap-y-1">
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
          <div role="group" aria-label="Period" className="flex gap-3">
            {RANGES.map((r, i) => (
              <button key={r.name} type="button" aria-pressed={i === range} onClick={() => setRange(i)} className={i === range ? "text-fg font-medium underline underline-offset-4" : "hover:text-fg"}>{r.name}</button>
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

function ResultPerHolding({ data, account }: PartProps) {
  const rows = inAccount(data.holdings, account).filter((h) => Math.abs(h.total) >= 1).sort((a, b) => b.total - a.total);
  if (!rows.length) return null;
  const shown = rows.length > 16 ? [...rows.slice(0, 8), ...rows.slice(-8)] : rows;
  return (
    <Section title="Gain or loss per holding" side={shown.length < rows.length ? "8 best and 8 worst" : undefined}>
      <BarList
        format={wholeChange}
        rows={shown.map((h) => ({ name: h.name, value: h.total, colour: h.total < 0 ? "var(--loss)" : "var(--gain)", detail: `Held ${wholeChange(h.unrealised)}, sold ${wholeChange(h.realised)}, income ${whole(h.income)}` }))}
      />
    </Section>
  );
}

function SideBySide({ data }: { data: Dashboard }) {
  const ids = [...data.accounts.map((a) => a.id), "all"];
  const money = (f: (id: string) => number, change = false) => ids.map((id) => <td key={id} className={change ? tone(f(id)) : ""}>{(change ? wholeChange : whole)(f(id))}</td>);
  const income = (id: string) => sum(inAccount(data.income, id), (r) => r.net);
  const fees = (id: string) => sum(inAccount(data.fees, id), (r) => r.amount);
  return (
    <Section title="Accounts side by side">
      <Table head={["", ...ids.map((id) => (id === "all" ? "Total" : accountName(data, id)))]}>
        <tr><th scope="row">Value</th>{money((id) => data.views[id].value)}</tr>
        <tr><th scope="row">Money put in</th>{money((id) => data.views[id].putIn)}</tr>
        <tr><th scope="row">Gain or loss</th>{money((id) => data.views[id].gain, true)}</tr>
        <tr><th scope="row">Return on money put in</th>{ids.map((id) => <td key={id} className={tone(data.views[id].gainPct)}>{percentChange(data.views[id].gainPct)}</td>)}</tr>
        <tr><th scope="row">Income received</th>{money(income)}</tr>
        <tr><th scope="row">Fees paid</th>{money(fees)}</tr>
        <tr><th scope="row">Cash</th>{money((id) => data.views[id].cash)}</tr>
        <tr><th scope="row">Share of the total</th>{ids.map((id) => <td key={id}>{percent(data.views.all.value ? data.views[id].value / data.views.all.value : null)}</td>)}</tr>
      </Table>
    </Section>
  );
}
