"use client";

import { ReactNode, useEffect, useId, useState } from "react";
import { currencySymbol } from "@/lib/format";
import { whole } from "@/lib/investments";

export interface Line {
  name: string;
  colour: string;
  values: (number | null)[];
  /** Changes in steps, like money put in. */
  stepped?: boolean;
}

const H = 300;
const TOP = 12;
const BOTTOM = 26;

/** Width of an element, kept up to date. */
function useWidth() {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  return [setBox, width] as const;
}

function niceTicks(min: number, max: number) {
  const raw = (max - min || Math.abs(max) || 1) / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return out;
}

export const shortMoney = (n: number) => {
  const a = Math.abs(n);
  const text = a >= 1e6 ? `${+(a / 1e6).toFixed(1)}M` : a >= 10_000 ? `${+(a / 1000).toFixed(1)}k` : Math.round(a).toLocaleString("en-US");
  return (n < 0 ? "−" : "") + text;
};

/**
 * Values over time. `areas` are stacked from zero, `lines` are drawn on top. The figures under the pointer (or the
 * arrow keys) are written above the chart by `readout`; without a pointer it gets the last day.
 */
export function TimeChart({ dates, areas = [], lines = [], label, readout, axis = shortMoney, zeroTop = false }: {
  dates: string[];
  areas?: Line[];
  lines?: Line[];
  label: string;
  readout: (index: number, hovering: boolean) => ReactNode;
  axis?: (n: number) => string;
  /** The scale ends at zero at the top, for falls. */
  zeroTop?: boolean;
}) {
  const [setBox, width] = useWidth();
  const [picked, setPicked] = useState<number | null>(null);
  const n = dates.length;
  const hover = picked !== null && picked < n ? picked : null;

  const tops: number[][] = [];
  areas.forEach((a, k) => tops.push(a.values.map((v, i) => (v ?? 0) + (k ? tops[k - 1][i] : 0))));
  const every = [...(tops[tops.length - 1] ?? []), ...lines.flatMap((l) => l.values.filter((v): v is number => v !== null)), 0];
  const ticks = niceTicks(Math.min(...every), zeroTop ? 0 : Math.max(...every)).filter((t) => !zeroTop || t <= 0);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];

  const left = 48;
  const right = 8;
  const inner = Math.max(10, width - left - right);
  const t0 = Date.parse(dates[0]);
  const span = Date.parse(dates[n - 1]) - t0 || 1;
  const xs = dates.map((d) => left + ((Date.parse(d) - t0) / span) * inner);
  const y = (v: number) => TOP + (1 - (v - low) / (high - low || 1)) * (H - TOP - BOTTOM);
  const path = (values: (number | null)[], stepped = false) => {
    let out = "";
    let open = false;
    values.forEach((v, i) => {
      if (v === null) return void (open = false);
      out += open ? (stepped ? `H${xs[i].toFixed(1)}V${y(v).toFixed(1)}` : `L${xs[i].toFixed(1)},${y(v).toFixed(1)}`) : `M${xs[i].toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    });
    return out;
  };

  const nearest = (px: number) => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xs[i] - px) < Math.abs(xs[best] - px)) best = i;
    return best;
  };
  function onKey(e: React.KeyboardEvent) {
    const at = hover ?? n - 1;
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, PageUp: at - 13, PageDown: at + 13, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setPicked(Math.min(n - 1, Math.max(0, to)));
  }

  // Years on longer ranges, months on shorter ones; labels closer than 52px to the one before are left out.
  const long = span > 1.6 * 365 * 864e5;
  const marks: { x: number; text: string }[] = [];
  dates.forEach((d, i) => {
    const key = long ? d.slice(0, 4) : d.slice(0, 7);
    if (i === 0 || key === (long ? dates[i - 1].slice(0, 4) : dates[i - 1].slice(0, 7))) return;
    if (xs[i] - (marks[marks.length - 1]?.x ?? 0) < 52 || xs[i] > width - 20) return;
    marks.push({ x: xs[i], text: long ? key : new Date(d).toLocaleDateString("en-GB", { month: "short", ...(d.slice(5, 7) === "01" ? { year: "numeric" } : {}), timeZone: "UTC" }) });
  });

  return (
    <div ref={setBox}>
      <div className="min-h-14">{readout(hover ?? n - 1, hover !== null)}</div>
      {width > 0 && n > 1 && (
        <svg
          width={width}
          height={H}
          className="block mt-3 touch-pan-y rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          tabIndex={0}
          role="img"
          aria-label={`${label}. Arrow keys move through the dates.`}
          onKeyDown={onKey}
          onBlur={() => setPicked(null)}
          onPointerMove={(e) => setPicked(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))}
          onPointerLeave={() => setPicked(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
              <text x={left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-muted text-[11px]">{axis(t)}</text>
            </g>
          ))}
          {marks.map((m) => <text key={m.x} x={m.x} y={H - 6} textAnchor="middle" className="fill-muted text-[11px]">{m.text}</text>)}
          {areas.map((a, k) => {
            const floor = k ? tops[k - 1] : a.values.map(() => 0);
            const back = floor.map((v, i) => `L${xs[i].toFixed(1)},${y(v).toFixed(1)}`).reverse().join("");
            return (
              <g key={a.name}>
                <path d={`${path(tops[k])}${back}Z`} fill={a.colour} opacity={0.16} />
                <path d={path(tops[k])} fill="none" stroke={a.colour} strokeWidth={2} strokeLinejoin="round" />
              </g>
            );
          })}
          {lines.map((l) => <path key={l.name} d={path(l.values, l.stepped)} fill="none" stroke={l.colour} strokeWidth={2} strokeLinejoin="round" />)}
          {hover !== null && (
            <g>
              <line x1={xs[hover]} x2={xs[hover]} y1={TOP} y2={H - BOTTOM} stroke="var(--line-strong)" />
              {areas.map((a, k) => <circle key={a.name} cx={xs[hover]} cy={y(tops[k][hover])} r={4.5} fill={a.colour} stroke="var(--bg)" strokeWidth={2} />)}
              {lines.map((l) => l.values[hover] !== null && <circle key={l.name} cx={xs[hover]} cy={y(l.values[hover]!)} r={4.5} fill={l.colour} stroke="var(--bg)" strokeWidth={2} />)}
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

/** A figure in a chart's readout, with the colour of its line. */
export function Reading({ name, colour, children }: { name: string; colour?: string; children: ReactNode }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        {colour && <span className="w-3 h-[3px] rounded-full shrink-0" style={{ background: colour }} />}
        {name}
      </p>
      <p className="mt-0.5 text-[15px] font-semibold text-fg whitespace-nowrap">{children}</p>
    </div>
  );
}

export interface Bar {
  name: string;
  value: number;
  colour?: string;
  /** Written at the end of the row instead of the value. */
  text?: string;
  detail?: string;
}

/** Rows with a bar each. Values below zero grow to the left from a shared middle line. */
export function BarList({ rows, format = whole }: { rows: Bar[]; format?: (n: number) => string }) {
  const up = Math.max(0, ...rows.map((r) => r.value));
  const down = Math.max(0, ...rows.map((r) => -r.value));
  const all = up + down || 1;
  const zero = (down / all) * 100;
  return (
    <ul role="list" className="pt-2">
      {rows.map((r) => {
        const size = (Math.abs(r.value) / all) * 100;
        return (
          <li key={r.name} title={r.detail} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_auto] items-center gap-3 h-8 text-sm rounded-md hover:bg-surface-2">
            <span className="truncate text-fg">{r.name}</span>
            <span className="relative h-3.5" aria-hidden="true">
              <span
                className={`absolute inset-y-0 min-w-[2px] ${r.value < 0 ? "rounded-l-[4px]" : "rounded-r-[4px]"}`}
                style={{ background: r.colour ?? "var(--chart-1)", width: `${size}%`, ...(r.value < 0 ? { right: `${100 - zero}%` } : { left: `${zero}%` }) }}
              />
            </span>
            <span className="text-right text-fg-2 whitespace-nowrap min-w-[5.5rem]">{r.text ?? format(r.value)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Stacked columns per year. Amounts below zero (refunds) are taken off the total and listed in the table. */
export function YearBars({ years, kinds, values, label }: { years: string[]; kinds: string[]; values: number[][]; label: string }) {
  const id = useId();
  const [asTable, setAsTable] = useState(false);
  const totals = values.map((v) => v.reduce((a, b) => a + b, 0));
  const top = Math.max(1, ...values.map((v) => v.reduce((a, b) => a + Math.max(0, b), 0)));
  const colour = (k: number) => (kinds[k] === "Other" ? "var(--faint)" : `var(--chart-${(k % 7) + 1})`);
  return (
    <figure className="pt-3">
      <div className="flex items-start justify-between gap-4">
        {kinds.length > 1 ? (
          <ul role="list" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {kinds.map((k, i) => <li key={k} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: colour(i) }} />{k}</li>)}
          </ul>
        ) : <span />}
        <button type="button" aria-controls={id} onClick={() => setAsTable((t) => !t)} className="shrink-0 text-xs text-muted underline underline-offset-4 hover:text-fg">{asTable ? "Show chart" : "Show table"}</button>
      </div>
      <div id={id}>
        {asTable ? (
          <Table head={["Year", ...kinds, "Total"]}>
            {years.map((y, i) => (
              <tr key={y}>
                <th scope="row">{y}</th>
                {values[i].map((v, k) => <td key={kinds[k]}>{v ? v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–"}</td>)}
                <td className="font-medium">{totals[i].toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <div role="img" aria-label={`${label}: ${years.map((y, i) => `${y} ${whole(totals[i])}`).join(", ")}`} className="mt-4 h-52 flex items-end justify-around gap-2 border-b border-line-strong">
            {years.map((y, i) => (
              <div key={y} className="group relative h-full flex-1 max-w-20 flex flex-col justify-end items-center">
                <span className="text-xs text-fg-2 pb-1.5 whitespace-nowrap">{shortMoney(totals[i])}</span>
                <div className="w-6 flex flex-col-reverse gap-[2px] rounded-t-[4px] overflow-hidden group-hover:opacity-80" style={{ height: `${(values[i].reduce((a, b) => a + Math.max(0, b), 0) / top) * 86}%` }}>
                  {values[i].map((v, k) => v > 0 && <span key={kinds[k]} className="block min-h-px" style={{ background: colour(k), flexGrow: v, flexBasis: 0 }} />)}
                </div>
                <div className="pointer-events-none hidden group-hover:block absolute top-0 left-1/2 -translate-x-1/2 z-10 w-max max-w-60 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs shadow-lg">
                  <p className="font-medium text-fg">{y}: {whole(totals[i])}</p>
                  {values[i].map((v, k) => v !== 0 && <p key={kinds[k]} className="flex justify-between gap-4 text-muted"><span>{kinds[k]}</span><span className="text-fg-2">{whole(v)}</span></p>)}
                </div>
              </div>
            ))}
          </div>
        )}
        {!asTable && <div aria-hidden="true" className="flex justify-around gap-2 pt-1.5 text-xs text-muted">{years.map((y) => <span key={y} className="flex-1 max-w-20 text-center">{y}</span>)}</div>}
      </div>
      <figcaption className="sr-only">{label}, amounts in {currencySymbol()}</figcaption>
    </figure>
  );
}

/** A table of figures: first column left, the rest right. Scrolls sideways when it doesn't fit. */
export function Table({ head, children, className = "" }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full text-sm [&_td]:py-2 [&_td]:pl-4 [&_td]:text-right [&_td.left]:text-left [&_td]:whitespace-nowrap [&_tbody_th]:py-2 [&_tbody_th]:text-left [&_tbody_th]:font-normal [&_tbody_th]:text-fg [&_tbody_tr]:border-t [&_tbody_tr]:border-line">
        <thead>
          <tr className="text-xs text-muted">
            {head.map((h, i) => <th key={i} scope="col" className={`py-2 font-medium whitespace-nowrap ${i ? "pl-4 text-right" : "text-left"}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
