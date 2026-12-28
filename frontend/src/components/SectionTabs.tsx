"use client";

import { Tabs } from "@/components/ui/Tabs";
import { usePathname } from "next/navigation";
import { usePreferences } from "@/components/PreferencesProvider";
import { moneyItems, lifeItems, plannerItems, isEnabled, matchesPath } from "@/lib/nav";

/**
 * The pages of the current section as tabs. On phones they top every page of the section, instead of the side menu.
 * On larger screens only Money has them, under its title (`underTitle`, see PageHeader): it is one line in the side menu.
 */
export function SectionTabs({ underTitle = false }: { underTitle?: boolean }) {
  const pathname = usePathname();
  const { modules } = usePreferences();

  for (const [section, items] of [
    ["Money", moneyItems],
    ["Life", lifeItems],
    ["Planner", plannerItems],
  ] as const) {
    // The side menu has its own line for investments.
    const visible = items.filter((i) => isEnabled(i, modules) && !(underTitle && i.href === "/investments"));
    // Detail pages (a month, an account) keep their own back links instead.
    const current = visible.find((i) => i.href === pathname || i.also?.includes(pathname));
    if (!current || visible.length < 2 || (underTitle && section !== "Money")) continue;
    return (
      <Tabs
        label={section}
        className={underTitle ? "hidden lg:block mt-1" : "mb-5 lg:hidden"}
        items={visible.map((i) => ({
          href: i.href,
          label: i.tab ?? i.label,
          current: matchesPath(i, pathname),
          tour: i.href === "/reports" ? "reports" : undefined,
        }))}
      />
    );
  }
  return null;
}
