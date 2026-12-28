import Link from "next/link";
import { CardNote } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { goalFigure, GoalLike, goalPace } from "@/lib/goals";

export function PaceWord({ late, word }: { late: boolean; word: string }) {
  return <span className={`text-sm ${late ? "font-semibold text-loss" : "text-muted"}`}>{word}</span>;
}

/** Active goals in short: how far each is, and where it was planned to be. */
export function GoalList({ goals }: { goals: (GoalLike & { id: string; title: string })[] }) {
  if (!goals.length) return <CardNote>No active goals. <Link href="/goals" className="underline underline-offset-4 hover:text-fg">Set one</Link></CardNote>;
  return (
    <ul role="list" className="divide-y divide-line">
      {goals.map((g) => {
        const pace = goalPace(g);
        return (
          <li key={g.id}>
            <Link href={`/goals?open=${g.id}`} title={goalFigure(g)} className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)_4.75rem] items-center gap-4 min-h-[52px] px-5 py-1.5 hover:bg-surface-2/50 transition-colors">
              <span className="text-[15px] font-[550] text-fg">{g.title}</span>
              <ProgressBar value={g.progress ?? 0} plan={pace.plan} late={pace.late} label={g.title} />
              <PaceWord {...pace} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
