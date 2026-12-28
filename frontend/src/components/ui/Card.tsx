import { ReactNode, useId } from "react";

/** A bordered block for a list, a table or a graph. Rows run edge to edge; anything else goes in a CardBody. */
export function Card({ title, side, children, className = "" }: { title?: string; side?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className={`min-w-0 overflow-hidden rounded-2xl border border-line bg-surface ${className}`}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 min-h-[54px] px-5 py-2 border-b border-line">
          <h2 id={id} className="text-base font-semibold tracking-[-0.01em] text-fg">{title}</h2>
          {side && <div className="text-sm text-muted">{side}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** What a card says when its list is empty. */
export function CardNote({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <p className="px-5 py-5 text-[15px] text-muted">
      {title && <strong className="block font-semibold text-fg">{title}</strong>}
      {children}
    </p>
  );
}

/** The small button at the end of a row. */
export const ROW_BUTTON = "shrink-0 h-10 px-3.5 rounded-lg border border-line-strong bg-surface text-sm font-semibold text-fg whitespace-nowrap hover:bg-surface-2 transition-colors";
