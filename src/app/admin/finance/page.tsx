import Link from "next/link"
import { Receipt } from "lucide-react"

import { FinanceTabs } from "@/app/admin/finance/finance-tabs"
import { PageHeader } from "@/components/dashboard-shell"
import { EmptyState } from "@/components/empty-state"
import { CreateInvoiceDialog } from "@/components/finance/finance-forms"
import { InvoiceStateBadge, SummaryTiles } from "@/components/finance/invoice-card"
import { TableFilters } from "@/components/admin/table-filters"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { requireAdmin } from "@/lib/auth/server"
import {
  formatInvoiceNumber,
  formatMoney,
  getFinanceHolds,
  getFinanceSettings,
  getInvoiceFormOptions,
  getInvoicesWithPayments,
  getPendingPayments,
  INVOICE_STATE_LABELS,
  summarize,
  type InvoiceState,
} from "@/lib/finance"
import { formatDate } from "@/lib/format"

export const metadata = { title: "Finance" }

const STATES = Object.keys(INVOICE_STATE_LABELS) as InvoiceState[]

export default async function AdminFinancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireAdmin()
  const params = await searchParams
  const search = typeof params.q === "string" ? params.q.trim().toLowerCase() : ""
  const stateFilter =
    typeof params.state === "string" && STATES.includes(params.state as InvoiceState)
      ? (params.state as InvoiceState)
      : undefined

  const [invoices, pending, options, settings, holds] = await Promise.all([
    getInvoicesWithPayments(),
    getPendingPayments(),
    getInvoiceFormOptions(),
    getFinanceSettings(),
    getFinanceHolds(),
  ])
  const totals = summarize(invoices)
  const rows = invoices.filter((invoice) => {
    if (stateFilter && invoice.totals.state !== stateFilter) return false
    if (!search) return true
    return [invoice.title, invoice.studentName, invoice.studentEmail, formatInvoiceNumber(invoice.number)]
      .join(" ")
      .toLowerCase()
      .includes(search)
  })

  return (
    <div>
      <PageHeader
        title="Finance"
        description="Student fees, payments and assignment locks for unpaid balances."
        actions={
          <CreateInvoiceDialog
            students={options.students}
            bundles={options.bundles}
            currency={settings.currency}
          />
        }
      />
      <FinanceTabs active="/admin/finance" pendingCount={pending.length} />

      <SummaryTiles
        currency={settings.currency}
        items={[
          { label: "Billed", value: totals.billed },
          { label: "Collected", value: totals.paid, tone: "success" },
          { label: "Outstanding", value: totals.outstanding, tone: "warning" },
          { label: "Overdue", value: totals.overdue, tone: "danger" },
        ]}
      />

      <div className="mt-6">
        <TableFilters
          basePath="/admin/finance"
          searchPlaceholder="Search student, invoice or title"
          selects={[
            {
              key: "state",
              placeholder: "All statuses",
              options: STATES.map((state) => ({ value: state, label: INVOICE_STATE_LABELS[state] })),
            },
          ]}
        />
      </div>

      {rows.length > 0 ? (
        <div className="overflow-hidden rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell className="max-w-64">
                    <Link
                      href={`/admin/finance/students/${invoice.studentId}`}
                      className="block truncate font-medium hover:underline"
                    >
                      {invoice.title}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatInvoiceNumber(invoice.number)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Link href={`/admin/finance/students/${invoice.studentId}`} className="hover:underline">
                      {invoice.studentName}
                    </Link>
                    {holds.has(invoice.studentId) ? (
                      <span className="ml-2 text-xs text-destructive">On hold</span>
                    ) : null}
                    <p className="text-xs text-muted-foreground">{invoice.studentEmail}</p>
                  </TableCell>
                  <TableCell className="text-sm">
                    {invoice.dueAt ? formatDate(invoice.dueAt, { day: "numeric", month: "short", year: "numeric" }) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(invoice.amount, invoice.currency)}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {invoice.totals.state === "VOID" ? "—" : formatMoney(invoice.totals.balance, invoice.currency)}
                  </TableCell>
                  <TableCell>
                    <InvoiceStateBadge state={invoice.totals.state} />
                    {invoice.totals.pending > 0 ? (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                        {formatMoney(invoice.totals.pending, invoice.currency)} to verify
                      </p>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={Receipt}
          title={invoices.length ? "No invoices match" : "No invoices yet"}
          description={
            invoices.length
              ? "Try a different search or status."
              : "Create an invoice for a student or a whole semester to start tracking fees."
          }
        />
      )}
    </div>
  )
}
