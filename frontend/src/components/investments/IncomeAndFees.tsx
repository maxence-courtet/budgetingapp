"use client";

import { useState } from "react";
import { Section } from "@/components/planner/Section";
import { cell, exact, inAccount, longDay, PartProps, sum } from "@/lib/investments";
import { Table } from "./charts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const inYear = <T extends { date: string }>(rows: T[], year: string, f: (r: T) => number) => sum(rows.filter((r) => r.date.startsWith(year)), f);

export function IncomeAndFees({ data, account }: PartProps) {
  const [all, setAll] = useState(false);
  const income = inAccount(data.income, account);
  const fees = inAccount(data.fees, account);
  const expected = inAccount(data.expected, account);
  const payments = [...income].sort((a, b) => b.date.localeCompare(a.date));
  const kinds = [...new Set(fees.map((f) => f.kind))]
    .map((k) => ({ name: k, count: fees.filter((f) => f.kind === k).length, amount: sum(fees.filter((f) => f.kind === k), (f) => f.amount) }))
    .sort((a, b) => b.amount - a.amount);
  const flows = inAccount(data.flows, account);
  const years = [...new Set([...income, ...fees, ...flows].map((r) => r.date.slice(0, 4)))].sort().reverse();

  return (
    <div className="space-y-4">
      {!expected.length && !payments.length && !kinds.length && <p className="text-[15px] text-muted">No income or fees yet. Dividends recorded as income into an investment account, and the fees of your trades, show here.</p>}
      {expected.length > 0 && (
        <Section title="Expected in the next 12 months" side={`About ${exact(sum(expected, (r) => r.gross - r.tax))} after tax`}>
          <Table head={["", "Last 12 months", "Usual months", "Before tax", "Tax withheld", "After tax"]}>
            {expected.map((r) => (
              <tr key={r.accountId + r.name}>
                <th scope="row">{r.name}</th><td>{cell(r.paid)}</td><td>{r.months.length > 8 ? "Monthly" : r.months.map((m) => MONTHS[m - 1]).join(", ")}</td>
                <td>{cell(r.gross)}</td><td>{r.tax ? cell(r.tax) : "–"}</td><td className="font-medium">{cell(r.gross - r.tax)}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-muted">What each holding paid per unit in the 12 months to {longDay(data.lastDay)}, for the units you hold today. Payouts change.</p>
        </Section>
      )}
      <div className="grid gap-4 items-start lg:grid-cols-2">
        {payments.length > 0 && (
          <Section title="Payments received" side={`Amounts in ${data.currency}`}>
            <Table head={["Date", <span key="from" className="block text-left">From</span>, "Before tax", "Tax", "After tax"]}>
              {(all ? payments : payments.slice(0, 12)).map((r, i) => (
                <tr key={i}><th scope="row" className="whitespace-nowrap">{longDay(r.date)}</th><td className="left !whitespace-normal">{r.name}</td><td>{cell(r.gross)}</td><td>{r.tax ? cell(r.tax) : "–"}</td><td className="font-medium">{cell(r.net)}</td></tr>
              ))}
            </Table>
            {payments.length > 12 && <button type="button" onClick={() => setAll((x) => !x)} className="mt-3 text-sm text-muted underline underline-offset-4 hover:text-fg">{all ? "Show the latest 12" : `Show all ${payments.length} payments`}</button>}
          </Section>
        )}
        {(kinds.length > 0 || years.length > 0) && (
          <div className="space-y-4">
            {kinds.length > 0 && (
              <Section title="Fees by kind">
                <Table head={["", "Charges", data.currency]}>{kinds.map((k) => <tr key={k.name}><th scope="row">{k.name}</th><td>{k.count}</td><td>{cell(k.amount)}</td></tr>)}</Table>
              </Section>
            )}
            {years.length > 0 && (
              <Section title="Year by year">
                <Table head={["", "Income after tax", "Fees", "Put in"]}>
                  {years.map((y) => <tr key={y}><th scope="row">{y}</th><td>{cell(inYear(income, y, (r) => r.net))}</td><td>{cell(inYear(fees, y, (f) => f.amount))}</td><td>{cell(inYear(flows, y, (f) => f.amount))}</td></tr>)}
                </Table>
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
