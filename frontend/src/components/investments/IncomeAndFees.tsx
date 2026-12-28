"use client";

import { useState } from "react";
import { Section } from "@/components/planner/Section";
import { byYear, cell, exact, inAccount, longDay, PartProps, sum } from "@/lib/investments";
import { Table, YearBars } from "./charts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

  return (
    <div className="space-y-10">
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <Section title="Income per year" side={`${exact(sum(income, (r) => r.net))} in total, after tax`}>
          {income.length ? <YearBars {...byYear(income, (r) => r.kind, (r) => r.net)} label="Income per year" /> : <p className="pt-3 text-sm text-muted">No income yet. Dividends recorded as income into an investment account show here.</p>}
        </Section>
        <Section title="Fees per year" side={`${exact(sum(fees, (f) => f.amount))} in total`}>
          {fees.length ? <YearBars {...byYear(fees, (f) => f.kind, (f) => f.amount)} label="Fees per year" /> : <p className="pt-3 text-sm text-muted">No fees yet. A trade’s fees and the fees you add to an account show here.</p>}
        </Section>
      </div>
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
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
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
        {(kinds.length > 0 || flows.length > 0) && (
          <div className="space-y-10">
            {kinds.length > 0 && (
              <Section title="Fees by kind">
                <Table head={["", "Charges", data.currency]}>{kinds.map((k) => <tr key={k.name}><th scope="row">{k.name}</th><td>{k.count}</td><td>{cell(k.amount)}</td></tr>)}</Table>
              </Section>
            )}
            {flows.length > 0 && (
              <Section title="Money put in per year" side={`${exact(sum(flows, (f) => f.amount))} in total`}>
                <YearBars {...byYear(flows, () => "Put in", (f) => f.amount)} label="Money put in per year" />
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
