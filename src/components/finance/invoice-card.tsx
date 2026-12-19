import Link from "next/link"
import { CalendarDays, Lock, Paperclip } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { PAYMENT_METHOD_LABELS } from "@/db/types"
import {
  formatInvoiceNumber,
  formatMoney,
  INVOICE_STATE_LABELS,
  type InvoiceState,
  type InvoiceWithPayments,
} from "@/lib/finance"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"

const STATE_STYLES: Record<InvoiceState, string> = {
  PAID: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  PARTIAL: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  UNPAID: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  OVERDUE: "border-destructive/40 bg-destructive/10 text-destructive",
  VOID: "text-muted-foreground line-through",
}

export function InvoiceStateBadge({ state }: { state: InvoiceState }) {
  return (
    <Badge variant="outline" className={cn(STATE_STYLES[state])}>
      {INVOICE_STATE_LABELS[state]}
    </Badge>
  )
}

const PAYMENT_STYLES = {
  APPROVED: { label: "Verified", className: "text-emerald-700 dark:text-emerald-400" },
  PENDING: { label: "Awaiting verification", className: "text-amber-700 dark:text-amber-400" },
  REJECTED: { label: "Rejected", className: "text-destructive" },
} as const

const short = { day: "numeric", month: "short", year: "numeric" } as const

export function InvoiceCard({
  invoice,
  actions,
  showStudent,
}: {
  invoice: InvoiceWithPayments
  actions?: React.ReactNode
  showStudent?: boolean
}) {
  const { totals } = invoice
  const label = formatInvoiceNumber(invoice.number)
  return (
    <div className={cn("rounded-xl border bg-card", totals.state === "VOID" && "opacity-70")}>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">{label}</span>
            <InvoiceStateBadge state={totals.state} />
            {invoice.locksAssignments && totals.state !== "VOID" && totals.state !== "PAID" ? (
              <span
                className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                title="Assignments lock if this stays unpaid after the due date and grace period"
              >
                <Lock className="size-3" />
                Locks assignments
              </span>
            ) : null}
          </div>
          <p className="font-medium">{invoice.title}</p>
          {showStudent ? (
            <Link href={`/admin/finance/students/${invoice.studentId}`} className="text-sm hover:underline">
              {invoice.studentName} <span className="text-muted-foreground">· {invoice.studentEmail}</span>
            </Link>
          ) : null}
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {invoice.bundleTitle ? <span>{invoice.bundleTitle}</span> : null}
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3" />
              {invoice.dueAt ? `Due ${formatDate(invoice.dueAt, short)}` : "No due date"}
            </span>
            <span>Issued {formatDate(invoice.createdAt, short)}</span>
          </p>
          {invoice.description ? (
            <p className="text-sm whitespace-pre-line text-muted-foreground">{invoice.description}</p>
          ) : null}
          {invoice.status === "VOID" && invoice.voidReason ? (
            <p className="text-sm text-muted-foreground">Cancelled: {invoice.voidReason}</p>
          ) : null}
        </div>
        <div className="shrink-0 space-y-1 text-left sm:text-right">
          <p className="text-lg font-semibold tabular-nums">{formatMoney(invoice.amount, invoice.currency)}</p>
          {totals.state !== "VOID" ? (
            <>
              <p className="text-xs text-muted-foreground tabular-nums">
                Paid {formatMoney(totals.paid, invoice.currency)}
              </p>
              {totals.balance > 0 ? (
                <p className="text-sm font-medium tabular-nums">
                  Balance {formatMoney(totals.balance, invoice.currency)}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {invoice.payments.length > 0 ? (
        <ul className="divide-y border-t text-sm">
          {invoice.payments.map((payment) => {
            const style = PAYMENT_STYLES[payment.status]
            return (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <p>
                    <span className="font-medium tabular-nums">{formatMoney(payment.amount, invoice.currency)}</span>{" "}
                    <span className="text-muted-foreground">
                      · {PAYMENT_METHOD_LABELS[payment.method]}
                      {payment.reference ? ` · ${payment.reference}` : ""} · {formatDate(payment.paidAt, short)}
                    </span>
                  </p>
                  {payment.status === "REJECTED" && payment.reviewNote ? (
                    <p className="text-xs text-destructive">{payment.reviewNote}</p>
                  ) : null}
                  {payment.note ? <p className="text-xs text-muted-foreground">{payment.note}</p> : null}
                </div>
                <div className="flex items-center gap-3">
                  {payment.receiptKey ? (
                    <a
                      href={`/finance/receipts/${payment.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs hover:underline"
                    >
                      <Paperclip className="size-3" />
                      Receipt
                    </a>
                  ) : null}
                  <span className={cn("text-xs font-medium", style.className)}>{style.label}</span>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}

      {actions ? <div className="flex flex-wrap justify-end gap-2 border-t px-4 py-2.5">{actions}</div> : null}
    </div>
  )
}

export function SummaryTiles({
  currency,
  items,
}: {
  currency: string
  items: { label: string; value: number; tone?: "danger" | "warning" | "success" }[]
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{item.label}</p>
          <p
            className={cn(
              "mt-1 text-2xl font-semibold tabular-nums",
              item.tone === "danger" && item.value > 0 && "text-destructive",
              item.tone === "warning" && item.value > 0 && "text-amber-600 dark:text-amber-400",
              item.tone === "success" && "text-emerald-700 dark:text-emerald-400"
            )}
          >
            {formatMoney(item.value, currency)}
          </p>
        </div>
      ))}
    </div>
  )
}
