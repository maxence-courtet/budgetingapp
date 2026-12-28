import { getBudget, getMonths, getMonthlySummary } from "@/lib/api";
import type { Month } from "@/lib/types";

export interface CategoryMoney {
  id: string;
  name: string;
  spent: number;
  /** From the month's budget; null when it plans nothing for this category. */
  budget: number | null;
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

export const isOver = (c: CategoryMoney) => c.budget !== null && c.spent > c.budget + 0.005;

/** A month's paid money beside its budget. `id` picks the month; without it, this one, or null when it isn't started. */
export async function loadMonthMoney(id?: string | null): Promise<{ months: Month[]; current: MonthMoney | null }> {
  const months = ((await getMonths()) as Month[]).sort((a, b) => order(a) - order(b));
  const now = new Date();
  const month = months.find((m) => (id ? m.id === id : m.year === now.getFullYear() && m.month === now.getMonth() + 1));
  if (!month) return { months, current: null };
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
    months,
    current: {
      month,
      months,
      income: summary.paid.income,
      spent: summary.paid.spending,
      putAside: (summary.transferBreakdown as { amount: number }[]).reduce((s, t) => s + t.amount, 0),
      budget: planned.length ? planned.reduce((s, d) => s + d.amount, 0) : null,
      categories: [...rows.values()].sort((a, b) => b.spent - a.spent || (b.budget ?? 0) - (a.budget ?? 0)),
    },
  };
}
