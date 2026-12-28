import Link from "next/link";
import { Card, CardNote } from "@/components/ui/Card";
import { exact } from "@/lib/investments";
import type { Account } from "@/lib/types";

/** Every account with its balance. */
export function AccountsCard({ accounts }: { accounts: Account[] }) {
  return (
    <Card title="Accounts" side={<Link href="/accounts" className="underline underline-offset-4 hover:text-fg">Manage</Link>}>
      {accounts.length ? (
        <ul role="list" className="divide-y divide-line">
          {accounts.map((a) => (
            <li key={a.id}>
              <Link href={`/accounts/${a.id}`} className="flex items-center justify-between gap-4 min-h-[52px] px-5 py-1.5 text-[15px] hover:bg-surface-2/50">
                <span className="min-w-0 truncate font-[550] text-fg">{a.name}</span>
                <span className={(a.balance ?? 0) < 0 ? "text-loss" : "text-fg"}>{exact(a.balance ?? 0)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <CardNote>No accounts yet. <Link href="/accounts" className="underline underline-offset-4 hover:text-fg">Create your first account</Link></CardNote>
      )}
    </Card>
  );
}
