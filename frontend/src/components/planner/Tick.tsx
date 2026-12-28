import { Check } from "lucide-react";

/** The box that marks a session done, as on tasks. */
export function Tick({ done, name, onToggle }: { done: boolean; name: string; onToggle: (done: boolean) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={`Done: ${name}`} onClick={() => onToggle(!done)} className="shrink-0 w-6 h-6 -m-1 flex items-center justify-center group/check">
      <span className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center transition-colors ${done ? "bg-fg border-fg text-canvas" : "border-[color-mix(in_oklab,var(--faint)_75%,var(--surface))] bg-surface group-hover/check:border-fg"}`}>
        {done && <Check size={12} strokeWidth={3} aria-hidden="true" />}
      </span>
    </button>
  );
}
