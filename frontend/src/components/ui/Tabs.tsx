import Link from "next/link";

export interface TabItem {
  href: string;
  label: string;
  current: boolean;
  tour?: string;
}

/** The views of a page, under its title. */
export function Tabs({ label, items, className = "-mt-3 mb-6" }: { label: string; items: TabItem[]; className?: string }) {
  return (
    <nav aria-label={label} className={`-mx-4 sm:mx-0 px-4 sm:px-0 border-b border-line overflow-x-auto [scrollbar-width:none] ${className}`}>
      <ul role="list" className="flex gap-6">
        {items.map((t) => (
          <li key={t.href} className="shrink-0">
            <Link
              href={t.href}
              scroll={false}
              aria-current={t.current ? "page" : undefined}
              data-tour={t.tour}
              className={`flex items-center h-10 -mb-px text-sm border-b-2 transition-colors ${t.current ? "border-fg text-fg font-semibold" : "border-transparent text-muted font-medium hover:text-fg"}`}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
