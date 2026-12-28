/** A thin bar, red when late or over, with an optional line where it was planned to be. Widths are 0 to 1. */
export function ProgressBar({ value, plan, late = false, label }: { value: number; plan?: number | null; late?: boolean; label?: string }) {
  const at = (n: number) => `${Math.min(1, Math.max(0, n)) * 100}%`;
  return (
    <span
      className="relative block h-2 rounded-[3px] bg-track"
      {...(label ? { role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(Math.min(1, Math.max(0, value)) * 100) } : { "aria-hidden": true })}
    >
      <span className={`planner-fill block h-full rounded-[3px] transition-[width] duration-300 ${late ? "bg-bar-late" : "bg-bar"}`} style={{ width: at(value) }} />
      {plan != null && <span className="absolute -inset-y-1 w-0.5 -ml-px bg-fg ring-[1.5px] ring-surface" style={{ left: at(plan) }} />}
    </span>
  );
}
