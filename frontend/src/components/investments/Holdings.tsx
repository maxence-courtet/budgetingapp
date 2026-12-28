"use client";

import { useState } from "react";
import { fmtIn, getDisplayCurrency } from "@/lib/format";
import { plural } from "@/lib/date";
import { accountName, amount, cell, cellChange, exact, Holding, inAccount, PartProps, percent, percentChange, sum, tone } from "@/lib/investments";
import { Section } from "@/components/planner/Section";
import { Table } from "./charts";

const SMALL = 10;
const COLUMNS: { name: string; of: (h: Holding) => number | string }[] = [
  { name: "Holding", of: (h) => h.name },
  { name: "Quantity", of: (h) => h.quantity },
  { name: "Price", of: (h) => h.price ?? 0 },
  { name: "Day", of: (h) => h.dayPct ?? 0 },
  { name: "Value", of: (h) => h.value },
  { name: "Share", of: (h) => h.value },
  { name: "Cost", of: (h) => h.cost },
  { name: "Unrealised", of: (h) => h.unrealised },
  { name: "Realised", of: (h) => h.realised },
  { name: "Income", of: (h) => h.income },
  { name: "Total", of: (h) => h.total },
];

const price = (h: Holding) => (h.price === null ? "No price" : h.price < 1 ? `${h.currency ?? getDisplayCurrency()} ${h.price.toPrecision(3)}` : fmtIn(h.price, h.currency));

export function Holdings({ data, account }: PartProps) {
  const [find, setFind] = useState("");
  const [small, setSmall] = useState(false);
  const [sold, setSold] = useState(false);
  const [sort, setSort] = useState({ column: 4, down: true });
  const total = data.views[account].value;
  const own = inAccount(data.holdings, account);
  const isSold = (h: Holding) => h.quantity === 0;
  const isSmall = (h: Holding) => !isSold(h) && h.value < SMALL;
  const wanted = find.trim().toLowerCase();
  const rows = own
    .filter((h) => (wanted ? `${h.name} ${h.symbol} ${h.isin ?? ""}`.toLowerCase().includes(wanted) : (sold || !isSold(h)) && (small || !isSmall(h))))
    .sort((a, b) => {
      const [x, y] = [COLUMNS[sort.column].of(a), COLUMNS[sort.column].of(b)];
      const up = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
      return sort.down ? -up : up;
    });
  const smalls = own.filter(isSmall);
  const solds = own.filter(isSold);

  return (
    <Section title="Holdings" side={`Amounts in ${data.currency}`}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 py-3 text-sm">
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a holding" aria-label="Find a holding" className="h-9 w-56 rounded-lg border border-line-strong bg-surface px-3" />
        {smalls.length > 0 && <Check on={small} set={setSmall}>Under {SMALL} {data.currency} ({plural(smalls.length, "holding")}, {exact(sum(smalls, (h) => h.value))})</Check>}
        {solds.length > 0 && <Check on={sold} set={setSold}>Sold ({solds.length})</Check>}
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-sm text-muted">{wanted ? `Nothing found for “${find.trim()}”.` : "No holdings yet. Add a trade on the Trades page."}</p>
      ) : (
        <Table
          head={COLUMNS.map((c, i) => (
            <button
              key={c.name}
              type="button"
              onClick={() => setSort({ column: i, down: sort.column === i ? !sort.down : i !== 0 })}
              aria-label={`Sort by ${c.name.toLowerCase()}`}
              className={`hover:text-fg ${sort.column === i ? "text-fg underline underline-offset-4" : ""}`}
            >
              {c.name}
            </button>
          ))}
        >
          {rows.map((h) => (
            <tr key={h.accountId + h.symbol} className="hover:bg-surface-2">
              <th scope="row" className="min-w-44">
                <span className="font-medium">{h.name}</span>
                <span className="block text-xs text-muted">{[h.symbol !== h.name && h.symbol, account === "all" && data.accounts.length > 1 && accountName(data, h.accountId)].filter(Boolean).join(" · ")}</span>
              </th>
              <td>{h.quantity ? amount(h.quantity) : "Sold"}</td>
              <td>{h.quantity ? price(h) : "–"}{h.priceSource === "statement" && <span className="block text-xs text-muted">statement</span>}</td>
              <td className={tone(h.dayPct)}>{h.dayPct === null ? "–" : percentChange(h.dayPct / 100)}</td>
              <td className="font-medium text-fg">{cell(h.value)}</td>
              <td>{total > 0 ? percent(h.value / total) : "–"}</td>
              <td>{cell(h.cost)}</td>
              <td className={tone(h.unrealised)}>{cellChange(h.unrealised)}</td>
              <td className={tone(h.realised)}>{cellChange(h.realised)}</td>
              <td>{cell(h.income)}</td>
              <td className={`font-medium ${tone(h.total)}`}>{cellChange(h.total)}</td>
            </tr>
          ))}
          <tr className="font-medium text-fg">
            <th scope="row" className="!font-medium">{wanted ? "Found" : "Shown"}</th>
            <td /><td /><td />
            <td>{cell(sum(rows, (h) => h.value))}</td>
            <td>{total > 0 ? percent(sum(rows, (h) => h.value) / total) : "–"}</td>
            <td>{cell(sum(rows, (h) => h.cost))}</td>
            <td>{cellChange(sum(rows, (h) => h.unrealised))}</td>
            <td>{cellChange(sum(rows, (h) => h.realised))}</td>
            <td>{cell(sum(rows, (h) => h.income))}</td>
            <td>{cellChange(sum(rows, (h) => h.total))}</td>
          </tr>
        </Table>
      )}
      <p className="mt-3 text-xs text-muted">Cost is what you paid for what you still hold, fees included. Cash of {exact(data.views[account].cash)} is not in this list.</p>
    </Section>
  );
}

function Check({ on, set, children }: { on: boolean; set: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-fg-2 cursor-pointer">
      <input type="checkbox" className="accent-[var(--fg)]" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
