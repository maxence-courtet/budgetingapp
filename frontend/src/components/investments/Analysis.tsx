"use client";

import { useState } from "react";
import { Section } from "@/components/planner/Section";
import { accountColour, accountName, cell, Dashboard, inAccount, longDay, PartProps, percent, percentChange, sum, tone, whole, wholeChange } from "@/lib/investments";
import { BarList, Reading, Table, TimeChart } from "./charts";

export function Analysis({ data, account }: PartProps) {
  return (
    <div className="space-y-10">
      <Returns data={data} />
      <Falls data={data} account={account} />
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <Section title="Companies you own" side="All accounts">
          {data.exposure.companies.length ? (
            <>
              <BarList rows={data.exposure.companies.map((c) => ({ name: c.name, value: c.value, detail: c.via.map((v) => `${v.name}: ${whole(v.value)}`).join("\n") }))} />
              {data.exposure.otherInFunds > 0 && <p className="mt-2 text-xs text-muted">Shares you hold directly plus the largest positions of your funds. Another {whole(data.exposure.otherInFunds)} sits in the funds’ smaller positions.</p>}
            </>
          ) : <p className="pt-3 text-sm text-muted">No shares yet.</p>}
        </Section>
        <div className="space-y-10">
          <Section title="By country" side="All accounts"><Shares rows={data.exposure.countries} total={data.views.all.value} /></Section>
          <Section title="By currency" side="All accounts"><Shares rows={data.exposure.currencies} total={data.views.all.value} /></Section>
        </div>
      </div>
      <WhatIf data={data} />
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <Costs data={data} account={account} />
        <CurrencyEffect data={data} account={account} />
      </div>
    </div>
  );
}

function Shares({ rows, total }: { rows: { name: string; value: number }[]; total: number }) {
  if (!rows.length) return <p className="pt-3 text-sm text-muted">Nothing to split yet.</p>;
  return <BarList rows={rows.map((r) => ({ name: r.name, value: r.value, colour: r.name === "Cash" ? "var(--faint)" : undefined, text: `${whole(r.value)} · ${percent(total ? r.value / total : 0, 0)}` }))} />;
}

function Returns({ data }: { data: Dashboard }) {
  const ids = data.accounts.length > 1 ? [...data.accounts.map((a) => a.id), "all"] : ["all"];
  const row = (name: string, note: string, f: (id: string) => number | null, coloured = true) => (
    <tr>
      <th scope="row"><span className="block">{name}</span><span className="block text-xs text-muted">{note}</span></th>
      {ids.map((id) => <td key={id} className={coloured ? tone(f(id)) : ""}>{(coloured ? percentChange : percent)(f(id))}</td>)}
    </tr>
  );
  return (
    <Section title="Returns and risk">
      <Table head={["", ...ids.map((id) => (id === "all" ? "Total" : accountName(data, id)))]}>
        {row("Your return per year", "Counts the date of every deposit", (id) => data.views[id].moneyWeighted)}
        {row("The investments’ return per year", "Leaves deposits out, like a fund’s published return", (id) => data.views[id].timeWeighted)}
        {row("Below the peak now", "Deposits left out", (id) => data.views[id].fallNow)}
        {row("Deepest fall", "Since the start, deposits left out", (id) => data.views[id].worstFall)}
        {row("Typical yearly swing", "Volatility over the last two years", (id) => data.views[id].risk?.volatility ?? null, false)}
        {row("Worst week", "Over the last two years", (id) => data.views[id].risk?.worstWeek ?? null)}
      </Table>
    </Section>
  );
}

function Falls({ data, account }: PartProps) {
  const h = data.views[account].history;
  if (h.dates.length < 2) return null;
  return (
    <Section title="Fall from the peak">
      <div className="pt-4">
        <TimeChart
          dates={h.dates}
          lines={[{ name: "Fall", colour: accountColour(data, account), values: h.fall }]}
          zeroTop
          axis={(n) => percent(n, 0)}
          label={`Fall from the previous peak, ${percent(Math.min(...h.fall))} at the deepest`}
          readout={(i) => (
            <div className="flex gap-7">
              <Reading name="On">{longDay(h.dates[i])}</Reading>
              <Reading name="Below the peak">{percent(h.fall[i])}</Reading>
            </div>
          )}
        />
      </div>
    </Section>
  );
}

/** Sliders: what a move of prices or currencies would do to today's value. */
function WhatIf({ data }: { data: Dashboard }) {
  const [move, setMove] = useState<Record<string, number>>({ crypto: -50, home: -20, abroad: -20 });
  const at = (k: string) => (move[k] ?? 0) / 100;
  const base = data.currency;
  const by = Object.fromEntries(data.exposure.currencies.map((c) => [c.name, c.value]));
  const crypto = by.Crypto ?? 0;
  const home = Math.max(0, (by[base] ?? 0) - data.exposure.ownCash);
  const foreign = Object.entries(by).filter(([k]) => k !== "Crypto" && k !== base);
  const dollars = base !== "USD";
  const parts = [
    { name: "Crypto", now: crypto, change: crypto * ((1 + at("crypto")) * (1 + (dollars ? at("USD") : 0)) - 1) },
    { name: `Shares in ${base}`, now: home, change: home * at("home") },
    { name: "Shares in other currencies", now: sum(foreign, ([, v]) => v), change: sum(foreign, ([k, v]) => v * ((1 + at("abroad")) * (1 + at(k)) - 1)) },
  ].filter((p) => p.now > 0);
  const change = sum(parts, (p) => p.change);
  const total = data.views.all.value;
  if (!parts.length) return null;
  const sliders: [string, string, number][] = [
    ...(crypto > 0 ? [["crypto", "Crypto prices", 90] as [string, string, number]] : []),
    ...(home > 0 ? [["home", `Shares in ${base}`, 50] as [string, string, number]] : []),
    ...(foreign.length ? [["abroad", "Shares in other currencies", 50] as [string, string, number]] : []),
    ...[...new Set([...foreign.map(([k]) => k), ...(crypto > 0 && dollars ? ["USD"] : [])])].map((k): [string, string, number] => [k, `${k} against ${base}`, 30]),
  ];
  return (
    <Section title="What if" side="All accounts">
      <div className="pt-4 grid gap-x-12 gap-y-6 lg:grid-cols-2">
        <div className="space-y-4">
          {sliders.map(([k, name, limit]) => (
            <label key={k} className="grid grid-cols-[minmax(0,12rem)_1fr_3.5rem] items-center gap-3 text-sm">
              <span>{name}</span>
              <input type="range" min={-limit} max={limit} step={5} value={move[k] ?? 0} onChange={(e) => setMove((m) => ({ ...m, [k]: +e.target.value }))} className="w-full accent-[var(--fg)]" />
              <output className="text-right font-medium">{percentChange(at(k), 0)}</output>
            </label>
          ))}
        </div>
        <div>
          <p className="text-xs text-muted">Total after</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">{whole(total + change)} <span className={`text-base ${tone(change)}`}>{wholeChange(change)} ({percentChange(total ? change / total : null)})</span></p>
          <Table head={["", "Now", "Change"]} className="mt-2">
            {parts.map((p) => <tr key={p.name}><th scope="row">{p.name}</th><td>{whole(p.now)}</td><td className={tone(p.change)}>{wholeChange(p.change)}</td></tr>)}
          </Table>
          {crypto > 0 && dollars && <p className="mt-2 text-xs text-muted">Crypto is priced in dollars, so a move of USD hits it too.</p>}
        </div>
      </div>
    </Section>
  );
}

const SIZES: [number, number, string][] = [[0, 500, "Under 500"], [500, 1000, "500 to 1,000"], [1000, 1500, "1,000 to 1,500"], [1500, Infinity, "Over 1,500"]];

function Costs({ data, account }: PartProps) {
  const value = data.views[account].value;
  const year = inAccount(data.fees, account).filter((f) => f.date > data.yearAgo);
  const kinds = [...new Set(year.map((f) => f.kind))].map((k) => ({ name: k, value: sum(year.filter((f) => f.kind === k), (f) => f.amount) }));
  const funds = sum(inAccount(data.fundCosts, account), (f) => f.amount);
  const rows = [...(funds ? [{ name: "Inside the funds", value: funds }] : []), ...kinds].sort((a, b) => b.value - a.value);
  const total = sum(rows, (r) => r.value);
  const orders = inAccount(data.orders, account);
  const sizes = SIZES.map(([a, b, name]) => ({ name, own: orders.filter((o) => o.amount >= a && o.amount < b) })).filter((s) => s.own.length);
  return (
    <div className="space-y-10">
      <Section title="What it costs per year" side={value > 0 ? `${percent(total / value, 2)} of the value` : undefined}>
        {rows.length ? (
          <Table head={["", data.currency, "Of the value"]}>
            {rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td>{cell(r.value)}</td><td>{value > 0 ? percent(r.value / value, 2) : "–"}</td></tr>)}
            <tr className="font-medium"><th scope="row" className="!font-medium">Total</th><td>{cell(total)}</td><td>{value > 0 ? percent(total / value, 2) : "–"}</td></tr>
          </Table>
        ) : <p className="pt-3 text-sm text-muted">No fees in the last 12 months.</p>}
        {funds > 0 && <p className="mt-2 text-xs text-muted">Fees of the 12 months to {longDay(data.lastDay)}. What funds charge is already in their price and never shows on a statement.</p>}
      </Section>
      {sizes.length > 0 && (
        <Section title="Trading cost by order size">
          <Table head={[data.currency, "Orders", "Average cost", "Of the order"]}>
            {sizes.map((s) => <tr key={s.name}><th scope="row">{s.name}</th><td>{s.own.length}</td><td>{(sum(s.own, (o) => o.fees) / s.own.length).toFixed(2)}</td><td>{percent(sum(s.own, (o) => o.fees / o.amount) / s.own.length, 2)}</td></tr>)}
          </Table>
        </Section>
      )}
    </div>
  );
}

function CurrencyEffect({ data, account }: PartProps) {
  const rows = inAccount(data.currencyEffect, account);
  if (!rows.length) return null;
  const row = (name: string, note: string, price: number, fx: number) => (
    <tr key={name} className={note ? "" : "font-medium"}><th scope="row">{name} <span className="text-xs text-muted">{note}</span></th><td className={tone(price)}>{wholeChange(price)}</td><td className={tone(fx)}>{wholeChange(fx)}</td><td className={tone(price + fx)}>{wholeChange(price + fx)}</td></tr>
  );
  return (
    <Section title="Price move or currency move">
      <Table head={["", "Price", "Currency", "Unrealised"]}>
        {rows.map((r) => row(r.name, r.currency, r.price, r.fx))}
        {row("Total", "", sum(rows, (r) => r.price), sum(rows, (r) => r.fx))}
      </Table>
      <p className="mt-2 text-xs text-muted">Holdings priced in another currency than {data.currency}, since you bought them.</p>
    </Section>
  );
}
