"use client";

import { useState } from "react";
import { Section } from "@/components/planner/Section";
import { plural } from "@/lib/date";
import { showNotice } from "@/lib/notice";
import { accountName, amount, cell, exact, inAccount, Income, PartProps, sum } from "@/lib/investments";
import { Table } from "./charts";

/** Holdings shown before the rest fold into one line. */
const TOP = 10;

export function Tax({ data, account }: PartProps) {
  const ends = inAccount(data.yearEnd, account);
  const income = inAccount(data.income, account);
  const years = [...new Set([...ends.map((y) => y.year), ...income.map((r) => +r.date.slice(0, 4))])].sort((a, b) => b - a);
  const [picked, setPicked] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const year = picked !== null && years.includes(picked) ? picked : ends.reduce((y, e) => Math.max(y, e.year), 0) || years[0];
  if (!years.length) return <p className="text-sm text-muted">Year-end values come with an account’s statement. None is loaded yet.</p>;

  const own = ends.filter((y) => y.year === year);
  const received = income.filter((r) => r.date.startsWith(String(year)));
  const home = (r: Income) => !r.currency || r.currency === data.currency;
  const groups = [...new Set(received.map((r) => r.name))].map((name) => {
    const rows = received.filter((r) => r.name === name);
    return { name, currency: rows[0].currency, gross: sum(rows, (r) => r.gross), tax: sum(rows, (r) => r.tax), net: sum(rows, (r) => r.net) };
  }).sort((a, b) => b.gross - a.gross);

  async function copy(y: (typeof own)[number]) {
    const lines = [["Holding", "Quantity", `Value ${data.currency}`], ...y.rows, ["Cash", "", y.cash], ["Total", "", y.total]].map((r) => r.join("\t"));
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showNotice({ text: `${accountName(data, y.accountId)} ${y.year} copied` });
    } catch {
      showNotice({ text: "The table wasn’t copied. Select it and copy it by hand." });
    }
  }

  return (
    <div className="space-y-10">
      <div>
        <div role="group" aria-label="Tax year" className="flex flex-wrap gap-2">
          {years.map((y) => (
            <button key={y} type="button" aria-pressed={y === year} onClick={() => setPicked(y)} className={`h-9 px-3.5 rounded-lg border text-sm ${y === year ? "border-fg text-fg font-medium" : "border-line-strong text-muted hover:text-fg"}`}>{y}</button>
          ))}
        </div>
        <dl className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5">
          <Figure name={`Wealth on 31 December ${year}`} value={own.length ? exact(sum(own, (y) => y.total)) : "Not in a statement yet"} />
          <Figure name="Income before tax" value={exact(sum(received, (r) => r.gross))} />
          <Figure name={`Tax withheld in ${data.currency}`} value={exact(sum(received.filter(home), (r) => r.tax))} />
          <Figure name="Tax withheld abroad" value={exact(sum(received.filter((r) => !home(r)), (r) => r.tax))} />
        </dl>
        <p className="mt-4 max-w-3xl text-xs text-muted">These use market prices on 31 December. A tax return may need the tax office’s own year-end values, which can differ slightly. This helps you fill it in and is not tax advice.</p>
      </div>
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        {own.map((y) => (
          <Section key={y.accountId} title={`${accountName(data, y.accountId)}, 31 December`} side={<button type="button" onClick={() => copy(y)} className="underline underline-offset-4 hover:text-fg">Copy table</button>}>
            <Table head={["Holding", "Quantity", `Value ${data.currency}`]}>
              {(all ? y.rows : y.rows.slice(0, TOP)).map(([name, quantity, value]) => <tr key={name}><th scope="row">{name}</th><td>{amount(quantity)}</td><td>{cell(value)}</td></tr>)}
              {!all && y.rows.length > TOP && <tr><th scope="row">{plural(y.rows.length - TOP, "smaller holding")}</th><td /><td>{cell(sum(y.rows.slice(TOP), (r) => r[2]))}</td></tr>}
              <tr><th scope="row">Cash</th><td /><td>{cell(y.cash)}</td></tr>
              <tr className="font-medium"><th scope="row" className="!font-medium">Total</th><td /><td>{cell(y.total)}</td></tr>
            </Table>
            {y.rows.length > TOP && <button type="button" onClick={() => setAll((x) => !x)} className="mt-3 text-sm text-muted underline underline-offset-4 hover:text-fg">{all ? `Show the largest ${TOP}` : `Show all ${y.rows.length} holdings`}</button>}
          </Section>
        ))}
      </div>
      {groups.length > 0 && (
        <Section title={`Income received in ${year}`} side={`Amounts in ${data.currency}`}>
          <Table head={["From", "Before tax", "Tax withheld", "Rate", "After tax"]}>
            {groups.map((g) => <tr key={g.name}><th scope="row">{g.name} <span className="text-xs text-muted">{g.tax && g.currency !== data.currency ? g.currency : ""}</span></th><td>{cell(g.gross)}</td><td>{g.tax ? cell(g.tax) : "–"}</td><td>{g.tax ? `${Math.round((g.tax / g.gross) * 100)}%` : "–"}</td><td className="font-medium">{cell(g.net)}</td></tr>)}
          </Table>
        </Section>
      )}
    </div>
  );
}

function Figure({ name, value }: { name: string; value: string }) {
  return <div><dt className="text-xs text-muted">{name}</dt><dd className="mt-1 text-lg font-semibold tracking-tight">{value}</dd></div>;
}
