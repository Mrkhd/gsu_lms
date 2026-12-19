import Link from "next/link"

import { cn } from "@/lib/utils"

const TABS = [
  { href: "/admin/finance", label: "Invoices" },
  { href: "/admin/finance/payments", label: "Payments to verify" },
  { href: "/admin/finance/settings", label: "Settings" },
]

export function FinanceTabs({ active, pendingCount }: { active: string; pendingCount?: number }) {
  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto border-b">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={cn(
            "-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
            active === tab.href
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          {tab.label}
          {tab.href.endsWith("payments") && pendingCount ? (
            <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{pendingCount}</span>
          ) : null}
        </Link>
      ))}
    </nav>
  )
}
