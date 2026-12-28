import { ReactNode } from "react";
import { Card } from "@/components/ui/Card";

/** A card whose content keeps a margin: lists with their own rules, charts and text. */
export function Section({ title, side, children, className }: { title: string; side?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card title={title} side={side} className={className}>
      <div className="px-5 pt-1 pb-4 [&>ul:last-child>li:last-child]:border-b-0">{children}</div>
    </Card>
  );
}
