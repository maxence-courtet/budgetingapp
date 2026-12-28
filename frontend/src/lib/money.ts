import { getBudget, getMonths, getMonthlySummary } from "@/lib/api";
import type { Month } from "@/lib/types";

export interface CategoryMoney {
  id: string;
  name: string;
  spent: number;
  /** From the month's budget; null when it plans nothing for this category. */
  budget: number | null;
  /** Average of the finished months before, when asked for and there are at least two. */
  usual?: number;
}

export interface MonthMoney {
  month: Month;
  /** Every month, oldest first. */
  months: Month[];
  income: number;
  spent: number;
  /** Moved to other accounts: savings, investments. */
  putAside: number;
  /** Everything the budget plans to spend, or null without a budget. */
  budget: number | null;
  /** Most spent first, then what is budgeted and not spent yet. */
  categories: CategoryMoney[];
}

const order = (m: { year: number; month: number }) => m.year * 12 + m.month;

/** How many months before the one shown make up "usual". */
export const USUAL_MONTHS = 3;

export const isOver = (c: CategoryMoney) => c.budget !== null && c.spent > c.budget + 0.005;

async function readMonth(months: Month[], month: Month): Promise<MonthMoney> {
  const [summary, template] = await Promise.all([
    getMonthlySummary(month.id),
    month.budgetTemplateId ? getBudget(month.budgetTemplateId) : null,
  ]);
  const rows = new Map<string, CategoryMoney>();
  for (const c of summary.categoryBreakdown as { id: string; name: string; spending: number }[]) {
    if (c.spending > 0) rows.set(c.id, { id: c.id, name: c.name, spent: c.spending, budget: null });
  }
  const planned = ((template?.definitions ?? []) as { type: string; amount: number; categoryId: string; category: { name: string } }[]).filter((d) => d.type === "SPENDING");
  for (const d of planned) {
    const row = rows.get(d.categoryId) ?? { id: d.categoryId, name: d.category.name, spent: 0, budget: null };
    rows.set(d.categoryId, { ...row, budget: (row.budget ?? 0) + d.amount });
  }
  return {
    month,
    months,
    income: summary.paid.income,
    spent: summary.paid.spending,
    putAside: (summary.transferBreakdown as { amount: number }[]).reduce((s, t) => s + t.amount, 0),
    budget: planned.length ? planned.reduce((s, d) => s + d.amount, 0) : null,
    categories: [...rows.values()].sort((a, b) => b.spent - a.spent || (b.budget ?? 0) - (a.budget ?? 0)),
  };
}

/** A month's paid money beside its budget. `id` picks the month; without it, this one, or null when it isn't started. */
export async function loadMonthMoney(id?: string | null): Promise<{ months: Month[]; current: MonthMoney | null }> {
  const months = ((await getMonths()) as Month[]).sort((a, b) => order(a) - order(b));
  const now = new Date();
  const month = months.find((m) => (id ? m.id === id : m.year === now.getFullYear() && m.month === now.getMonth() + 1));
  if (!month) return { months, current: null };
  return { months, current: await readMonth(months, month) };
}

/**
 * The month to look back on, with what each category usually takes. Without an `id`: this month or,
 * while nothing is recorded in it, the last one that has something.
 */
export async function loadReview(id?: string | null): Promise<{ months: Month[]; current: MonthMoney | null }> {
  const { months, current: asked } = await loadMonthMoney(id);
  const filled = [...months].reverse().find((m) => (m.spending ?? 0) > 0 || (m.income ?? 0) > 0);
  const current = !id && !(asked && (asked.spent > 0 || asked.income > 0)) && filled ? await readMonth(months, filled) : asked;
  if (!current) return { months, current };
  const before = months.slice(0, months.findIndex((m) => m.id === current.month.id)).filter((m) => (m.spending ?? 0) > 0).slice(-USUAL_MONTHS);
  if (before.length < 2) return { months, current };
  const usual = new Map<string, CategoryMoney>();
  for (const summary of await Promise.all(before.map((m) => getMonthlySummary(m.id)))) {
    for (const c of summary.categoryBreakdown as { id: string; name: string; spending: number }[]) {
      if (c.spending > 0) usual.set(c.id, { id: c.id, name: c.name, spent: 0, budget: null, usual: (usual.get(c.id)?.usual ?? 0) + c.spending / before.length });
    }
  }
  const rows = current.categories.map((c) => ({ ...c, usual: usual.get(c.id)?.usual ?? 0 }));
  const missing = [...usual.values()].filter((u) => !rows.some((c) => c.id === u.id)) as (CategoryMoney & { usual: number })[];
  return { months, current: { ...current, categories: [...rows, ...missing.sort((a, b) => b.usual - a.usual)] } };
}
