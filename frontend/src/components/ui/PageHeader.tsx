import { ReactNode } from "react";
import Link from "next/link";
import { SectionTabs } from "@/components/SectionTabs";
import { ChevronLeft } from "lucide-react";

interface Props {
  title: string;
  action?: ReactNode;
  /** Said in grey on the right: the date, the period. */
  note?: ReactNode;
  /** A link back to the parent page, e.g. Settings for the set-up pages. */
  back?: { href: string; label: string };
}

export function PageHeader({ title, action, note, back }: Props) {
  return (
    <div className="mb-5">
      {back && (
        <Link
          href={back.href}
          className="inline-flex items-center gap-1 -ml-1 mb-1 text-sm font-medium text-muted hover:text-fg"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-11">
        <h1 className="text-[21px] font-[650] tracking-[-0.02em] text-fg">{title}</h1>
        {(note || action) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {note && <p className="text-[15px] text-muted">{note}</p>}
            {action && <div className="flex items-center gap-2">{action}</div>}
          </div>
        )}
      </div>
      {!back && <SectionTabs underTitle />}
    </div>
  );
}
