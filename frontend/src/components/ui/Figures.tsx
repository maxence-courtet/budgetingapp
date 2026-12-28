import { ReactNode } from "react";
import Link from "next/link";

export interface Figure {
  name: string;
  value: ReactNode;
  note?: ReactNode;
  /** Colour of the note, for something late, over budget or gained. */
  tone?: string;
  href?: string;
}

/** The page's key figures: the first one leads, the others stand small beside it. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className="mb-8 flex flex-wrap items-end gap-x-10 gap-y-5">
      {items.map((f, i) => {
        const value = f.href ? <Link href={f.href} className="hover:underline underline-offset-4 decoration-2">{f.value}</Link> : f.value;
        return i === 0 ? (
          <div key={f.name} className="min-w-0 basis-full sm:basis-auto grow">
            <dt className="text-sm text-muted">{f.name}</dt>
            <dd className="mt-0.5 text-[clamp(2.5rem,4.6vw,3.25rem)] leading-[1.08] font-semibold tracking-[-0.045em] text-fg">{value}</dd>
            {f.note && <dd className={`mt-1.5 text-sm ${f.tone ?? "text-muted"}`}>{f.note}</dd>}
          </div>
        ) : (
          <div key={f.name} className="min-w-0">
            <dt className="text-sm text-muted">{f.name}</dt>
            <dd className="mt-1 text-xl leading-tight font-[550] tracking-[-0.018em] text-fg whitespace-nowrap">{value}</dd>
            <dd className={`mt-1.5 text-sm min-h-5 ${f.tone ?? "text-muted"}`}>{f.note}</dd>
          </div>
        );
      })}
    </dl>
  );
}
