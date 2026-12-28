"use client";

import { useState } from "react";
import { Section } from "@/components/planner/Section";
import { saveInvestmentSettings } from "@/lib/api";
import { Dashboard, InvestmentSettings, percent, sum, whole } from "@/lib/investments";
import { showNotice } from "@/lib/notice";
import { Table } from "./charts";

const FIELD = "h-9 rounded-lg border border-line-strong bg-surface px-2 text-right text-sm";

/** Today's mix in whole percents that add up to 100. */
function todaysMix(data: Dashboard): Record<string, number> {
  // An account overdrawn by its buys has negative cash; that is no target.
  const total = sum(data.groups, (g) => Math.max(0, g.value)) || 1;
  const exact = data.groups.map((g) => ({ name: g.name, value: (Math.max(0, g.value) / total) * 100 }));
  let left = 100 - sum(exact, (g) => Math.floor(g.value));
  const up = new Set([...exact].sort((a, b) => (b.value % 1) - (a.value % 1)).slice(0, left > 0 ? left : (left = 0)).map((g) => g.name));
  return Object.fromEntries(exact.map((g) => [g.name, Math.floor(g.value) + (up.has(g.name) ? 1 : 0)]));
}

export function TargetMix({ data, onSaved }: { data: Dashboard; onSaved: () => void }) {
  const saved = data.settings;
  const [targets, setTargets] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(saved.targets ?? todaysMix(data)).map(([k, v]) => [k, String(v)])));
  const [drift, setDrift] = useState(String(saved.drift));
  const [fall, setFall] = useState(String(saved.fall));
  const [deposit, setDeposit] = useState("1000");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const now = Object.fromEntries(data.groups.map((g) => [g.name, g.value]));
  const names = [...data.groups.map((g) => g.name), ...Object.keys(targets).filter((k) => !(k in now))];
  const total = sum(data.groups, (g) => g.value);
  const target = (k: string) => Number(targets[k]) || 0;
  const all = sum(names, target);
  const add = Math.max(0, Number(deposit) || 0);
  // The deposit goes to the lines furthest below their target; what is left over follows the targets.
  const short = names.map((k) => Math.max(0, ((total + add) * target(k)) / 100 - (now[k] ?? 0)));
  const missing = sum(short, (x) => x);
  const buy = short.map((x, i) => (missing > add ? (x / missing) * add : x + ((add - missing) * target(names[i])) / (all || 1)));

  async function save(settings: InvestmentSettings, text: string) {
    setSaving(true);
    setError("");
    try {
      await saveInvestmentSettings(settings);
      showNotice({ text });
      onSaved();
    } catch (e) {
      setError(`Your target mix wasn’t saved. ${e instanceof TypeError ? "Hive can’t be reached. Check your connection and try again." : (e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }
  const limits = { drift: Number(drift) || 5, fall: Number(fall) || 20 };

  if (!data.groups.length) return <p className="text-sm text-muted">Add your first trade, then set the mix you want here.</p>;
  return (
    <Section title="Target mix" side={saved.targets ? "Saved" : "Starts at today’s mix"}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4 text-sm">
        <label className="flex items-center gap-2">Next deposit, {data.currency} <input type="number" min={0} step={100} value={deposit} onChange={(e) => setDeposit(e.target.value)} className={`${FIELD} w-28`} /></label>
        <button type="button" onClick={() => setTargets(Object.fromEntries(Object.entries(todaysMix(data)).map(([k, v]) => [k, String(v)])))} className="text-muted underline underline-offset-4 hover:text-fg">Use today’s mix</button>
      </div>
      <Table head={["", "Value", "Now", "Target %", "Against target", "Put the deposit here", "To rebalance fully"]}>
        {names.map((k, i) => {
          const value = now[k] ?? 0;
          const off = value - (total * target(k)) / 100;
          const full = ((total + add) * target(k)) / 100 - value;
          return (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td>{whole(value)}</td>
              <td>{percent(total ? value / total : 0)}</td>
              <td><input type="number" min={0} max={100} step={1} aria-label={`Target for ${k} in percent`} value={targets[k] ?? "0"} onChange={(e) => setTargets((t) => ({ ...t, [k]: e.target.value }))} className={`${FIELD} w-20`} /></td>
              <td>{Math.abs(off) < total / 200 ? "On target" : `${whole(Math.abs(off))} ${off > 0 ? "over" : "under"}`}</td>
              <td className="font-medium">{buy[i] >= 0.5 ? whole(buy[i]) : "–"}</td>
              <td>{Math.abs(full) < 0.5 ? "–" : `${full > 0 ? "Buy" : "Sell"} ${whole(Math.abs(full))}`}</td>
            </tr>
          );
        })}
      </Table>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
        <span>Warn me on the overview when</span>
        <label className="flex items-center gap-2">a line is <input type="number" min={1} max={50} value={drift} onChange={(e) => setDrift(e.target.value)} className={`${FIELD} w-16`} /> points off its target</label>
        <label className="flex items-center gap-2">an account is <input type="number" min={5} max={95} step={5} value={fall} onChange={(e) => setFall(e.target.value)} className={`${FIELD} w-16`} /> % below its peak</label>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-loss">{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={saving || all !== 100}
          onClick={() => save({ targets: Object.fromEntries(names.map((k) => [k, target(k)])), ...limits }, "Target mix saved")}
          className="h-10 px-4 rounded-lg bg-fg text-canvas text-sm font-semibold hover:opacity-85 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save target mix"}
        </button>
        {saved.targets && <button type="button" disabled={saving} onClick={() => save({ targets: null, ...limits }, "Target mix removed")} className="text-sm text-muted underline underline-offset-4 hover:text-fg">Remove target mix</button>}
        <span role="status" className={`text-sm ${all === 100 ? "text-muted" : "text-loss"}`}>{all === 100 ? "Targets add up to 100%" : `Targets add up to ${Math.round(all * 10) / 10}%, ${all < 100 ? `${Math.round((100 - all) * 10) / 10} to add` : `${Math.round((all - 100) * 10) / 10} to take off`}`}</span>
      </div>
      <p className="mt-4 text-xs text-muted">Rebalancing fully means selling too, which can cost fees and tax. Hive only shows the sums; it never places an order.</p>
    </Section>
  );
}
