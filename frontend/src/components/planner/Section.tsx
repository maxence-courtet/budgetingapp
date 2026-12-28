import { ReactNode } from "react";

/** A titled block with a rule under its heading: the planner's pages use these instead of cards. */
export function Section({ title, side, children, className = "" }: { title: string; side?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 ${className}`}>
      <div className="flex items-baseline justify-between gap-3 pb-2 border-b border-fg">
        <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
        {side && <div className="text-xs text-muted shrink-0">{side}</div>}
      </div>
      {children}
    </section>
  );
}
