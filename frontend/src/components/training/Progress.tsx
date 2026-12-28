"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Section } from "@/components/planner/Section";
import { usePreferences } from "@/components/PreferencesProvider";
import { getFitnessEntries } from "@/lib/api";
import { plural } from "@/lib/date";
import { showDay } from "@/lib/planner";
import { blocksOf, dateIn, isLogged, Plan, sessionCounts, showLogged, toCsv, volumes } from "@/lib/training";

const LINK = "underline underline-offset-4 hover:text-fg";
const round = (n: number) => Math.round(n * 10) / 10;

export function Progress({ plan }: { plan: Plan }) {
  const { modules } = usePreferences();
  const logged = plan.sessions.filter((s) => isLogged(s) || s.done).reverse();
  return (
    <div className="space-y-10">
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <Weekly plan={plan} />
        <Strength plan={plan} />
        {modules.includes("fitness") && <BodyWeight plan={plan} />}
      </div>
      <History plan={plan} sessions={logged} />
    </div>
  );
}

/** Planned beside logged, week by week, for anything that adds up. */
function Weekly({ plan }: { plan: Plan }) {
  const all = [...volumes(plan), sessionCounts(plan)];
  const [picked, setPicked] = useState(0);
  const v = all[Math.min(picked, all.length - 1)];
  const top = niceTop(Math.max(1, ...v.planned, ...v.logged));
  const total = round(v.logged.reduce((a, b) => a + b, 0));
  return (
    <Section title="Each week" side={<Pick label="What to show" options={all.map((x) => (x.unit ? `${x.name} (${x.unit})` : x.name))} value={picked} onPick={setPicked} />}>
      <p className="pt-3 text-xs text-muted">{total ? `${total} ${v.unit || "sessions"} done so far. ` : ""}Grey is planned, colour is done.</p>
      <Plot weeks={plan.weeks} low={0} high={top} label={`${v.name} planned and done each week`}>
        {({ x, y, step }) => v.planned.map((p, i) => {
          const wide = Math.min(26, step - 4);
          const text = `Week ${i + 1}: ${p} ${v.unit} planned, ${v.logged[i]} done`;
          return (
            <g key={i} tabIndex={0} aria-label={text} className="group outline-none">
              <title>{text}</title>
              <rect x={x(i) - step / 2} y={0} width={step} height={y(0)} fill="transparent" />
              <Bar x={x(i)} width={wide} top={y(p)} base={y(0)} fill="var(--line-strong)" className="group-hover:opacity-75 group-focus-visible:opacity-75" />
              <Bar x={x(i)} width={wide * 0.6} top={y(v.logged[i])} base={y(0)} fill="var(--accent)" />
            </g>
          );
        })}
      </Plot>
    </Section>
  );
}

function Bar({ x, width, top, base, fill, className }: { x: number; width: number; top: number; base: number; fill: string; className?: string }) {
  const h = base - top;
  if (h <= 0) return null;
  const r = Math.min(4, h, width / 2);
  return <path className={className} fill={fill} d={`M${x - width / 2},${base}v${-(h - r)}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}v${h - r}z`} />;
}

function Strength({ plan }: { plan: Plan }) {
  const lifts = plan.workouts.flatMap((w) => w.blocks.flatMap((b) => (b.type === "sets" ? [{ id: b.id, workout: w.id, name: b.name, logged: plan.sessions.some((s) => s.best[b.id]) }] : [])));
  const first = Math.max(0, lifts.findIndex((l) => l.logged));
  const [picked, setPicked] = useState<number | null>(null);
  const lift = lifts[picked ?? first];
  if (!lift) return null;
  const points = plan.sessions.filter((s) => s.date && s.best[lift.id]).map((s) => ({ at: position(plan, s.date!), value: s.best[lift.id], text: `${showDay(s.date!)}: ${s.best[lift.id]} kg` }));
  return (
    <Section title="Strength" side={<Pick label="Exercise" options={lifts.map((l) => l.name)} value={picked ?? first} onPick={setPicked} />}>
      <p className="pt-3 text-xs text-muted">Estimated one-rep maximum from your best set, in kg.</p>
      <Line plan={plan} points={points} label={`Estimated one-rep maximum for ${lift.name}`} empty={`Log ${lift.name} with a weight to see it here.`} />
    </Section>
  );
}

function BodyWeight({ plan }: { plan: Plan }) {
  const [entries, setEntries] = useState<{ date: string; value: number; unit: string }[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getFitnessEntries({ type: "WEIGHT" })
      .then((list) => setEntries(list.filter((e: { validatedAt: string | null }) => e.validatedAt).map((e: { date: string; value: number; unit: string }) => ({ ...e, date: e.date.slice(0, 10) }))))
      .catch(() => setFailed(true));
  }, []);
  const end = dateIn(plan, plan.weeks, 6);
  const points = (entries ?? []).filter((e) => e.date >= plan.startDate && e.date <= end).sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ at: position(plan, e.date), value: e.value, text: `${showDay(e.date)}: ${e.value} ${e.unit}` }));
  return (
    <Section title="Body weight" side={<Link href="/fitness" className={LINK}>Log weight</Link>}>
      <p className="pt-3 text-xs text-muted">What you log on the Fitness page during this plan.</p>
      <Line plan={plan} points={points} label="Body weight" empty={failed ? "Your weight didn’t load. Reload the page to try again." : entries ? "No weight logged during this plan yet." : "Loading your weight…"} />
    </Section>
  );
}

/** Weeks since the start, so a point sits on its own day. */
const position = (plan: Plan, date: string) => (Date.parse(date) - Date.parse(plan.startDate)) / 604_800_000 - 0.5;

function Line({ plan, points, label, empty }: { plan: Plan; points: { at: number; value: number; text: string }[]; label: string; empty: string }) {
  if (!points.length) return <p className="py-6 text-sm text-muted">{empty}</p>;
  const values = points.map((p) => p.value);
  const spread = Math.max(2, Math.max(...values) - Math.min(...values));
  const low = Math.max(0, Math.floor(Math.min(...values) - spread * 0.2));
  const high = Math.ceil((Math.max(...values) + spread * 0.2 - low) / 4) * 4 + low;
  return (
    <Plot weeks={plan.weeks} low={low} high={high} label={label}>
      {({ x, y }) => (
        <>
          <polyline points={points.map((p) => `${x(p.at)},${y(p.value)}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
          {points.map((p, i) => (
            <g key={i} tabIndex={0} aria-label={p.text} className="group outline-none">
              <title>{p.text}</title>
              <circle cx={x(p.at)} cy={y(p.value)} r={12} fill="transparent" />
              <circle cx={x(p.at)} cy={y(p.value)} r={5} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} className="group-hover:stroke-[var(--fg)] group-focus-visible:stroke-[var(--fg)]" />
              {i === points.length - 1 && <text x={x(p.at)} y={y(p.value) - 12} textAnchor="middle" fill="var(--fg)" fontSize={12} fontWeight={600}>{round(p.value)}</text>}
            </g>
          ))}
        </>
      )}
    </Plot>
  );
}

const niceTop = (n: number) => {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000].find((s) => s * 4 >= n) ?? Math.ceil(n / 4);
  return step * 4;
};

/** Weeks along the bottom and one scale on the left. Drawn at its real width, so text and lines keep their size. */
function Plot({ weeks, low, high, label, children }: { weeks: number; low: number; high: number; label: string; children: (at: { x: (week: number) => number; y: (value: number) => number; step: number }) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const left = 40;
  const bottom = 190;
  const step = (width - left) / weeks;
  const x = (week: number) => left + (week + 0.5) * step;
  const y = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - 14);
  const every = Math.ceil(24 / Math.max(1, step));
  return (
    <div ref={box} className="mt-3 h-[212px]">
      {width > 0 && (
        <svg role="group" aria-label={label} width={width} height={212} className="overflow-visible tabular-nums">
          {[0, 1, 2, 3, 4].map((i) => {
            const value = low + ((high - low) * i) / 4;
            return (
              <g key={i}>
                <line x1={left} x2={width} y1={y(value)} y2={y(value)} stroke={i ? "var(--line)" : "var(--line-strong)"} />
                <text x={left - 8} y={y(value) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">{round(value)}</text>
              </g>
            );
          })}
          {Array.from({ length: weeks }, (_, i) => i % every === 0 && <text key={i} x={x(i)} y={bottom + 18} textAnchor="middle" fontSize={12} fill="var(--muted)">{i + 1}</text>)}
          {children({ x, y, step })}
        </svg>
      )}
    </div>
  );
}

function Pick({ label, options, value, onPick }: { label: string; options: string[]; value: number; onPick: (i: number) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onPick(Number(e.target.value))} className="h-8 -my-1 max-w-60 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg">
      {options.map((o, i) => <option key={i} value={i}>{o}</option>)}
    </select>
  );
}

function History({ plan, sessions }: { plan: Plan; sessions: Plan["sessions"] }) {
  const [copied, setCopied] = useState("");
  const csv = useMemo(() => toCsv(plan), [plan]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(csv);
      setCopied("Copied. Paste it in a spreadsheet");
    } catch {
      setCopied("Your browser blocked copying");
    }
  }
  return (
    <Section title="Log" side={sessions.length ? <button type="button" onClick={copy} className={LINK}>{copied || "Copy for a spreadsheet"}</button> : ""}>
      {sessions.length ? (
        <>
          <ul>
            {sessions.map((s) => (
              <li key={s.id} className="grid sm:grid-cols-[6rem_10rem_minmax(0,1fr)] gap-x-4 gap-y-1 border-b border-line py-2.5 text-sm">
                <span className="text-muted">{s.date ? showDay(s.date) : `Week ${s.week}`}</span>
                <Link href={`/planner/training?plan=${plan.id}&session=${s.id}`} className="font-medium hover:underline underline-offset-4">{s.name}</Link>
                <span className="min-w-0 text-muted">
                  {blocksOf(plan, s).filter((b) => showLogged(b, s.log[b.id])).map((b) => `${b.name} ${showLogged(b, s.log[b.id])}`).join(" · ") || "Done, nothing logged"}
                  {s.comment && <span className="block text-fg">{s.comment}</span>}
                </span>
              </li>
            ))}
          </ul>
          <p className="pt-3 text-xs text-muted">{plural(sessions.length, "session")}</p>
        </>
      ) : (
        <p className="py-4 text-sm text-muted">Nothing logged yet. Open a session in Week to log it.</p>
      )}
    </Section>
  );
}
