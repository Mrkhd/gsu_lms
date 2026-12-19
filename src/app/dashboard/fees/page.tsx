import { Info, Lock, Receipt } from "lucide-react"

import { PageHeader } from "@/components/dashboard-shell"
import { EmptyState } from "@/components/empty-state"
import { SubmitPaymentDialog } from "@/components/finance/finance-forms"
import { InvoiceCard, SummaryTiles } from "@/components/finance/invoice-card"
import { requireRole } from "@/lib/auth/server"
import {
  financeLockMessage,
  formatInvoiceNumber,
  getFinanceLock,
  getFinanceSettings,
  getInvoicesWithPayments,
  summarize,
} from "@/lib/finance"

export const metadata = { title: "Fees" }

export default async function StudentFeesPage() {
  const user = await requireRole("STUDENT")
  const [invoices, lock, settings] = await Promise.all([
    getInvoicesWithPayments({ studentId: user.id }),
    getFinanceLock(user.id),
    getFinanceSettings(),
  ])
  const visible = invoices.filter((invoice) => invoice.totals.state !== "VOID")
  const totals = summarize(visible)

  return (
    <div className="space-y-6">
      <PageHeader title="Fees" description="Your invoices, payments and balance." />

      {lock.locked ? (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">Your assignments are locked</p>
            <p className="text-muted-foreground">{financeLockMessage(lock)}</p>
          </div>
        </div>
      ) : null}

      <SummaryTiles
        currency={settings.currency}
        items={[
          { label: "Total fees", value: totals.billed },
          { label: "Paid", value: totals.paid, tone: "success" },
          { label: "Balance due", value: totals.outstanding, tone: "warning" },
          { label: "Overdue", value: totals.overdue, tone: "danger" },
        ]}
      />

      {totals.outstanding > 0 ? (
        <div className="flex items-start gap-3 rounded-xl border bg-muted/40 p-4 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="font-medium">How to pay</p>
            <p className="whitespace-pre-line text-muted-foreground">{settings.paymentInstructions}</p>
          </div>
        </div>
      ) : null}

      {visible.length > 0 ? (
        <div className="space-y-4">
          {visible.map((invoice) => {
            const payable = Math.max(0, Math.round((invoice.totals.balance - invoice.totals.pending) * 100) / 100)
            return (
              <InvoiceCard
                key={invoice.id}
                invoice={invoice}
                actions={
                  invoice.totals.balance > 0 ? (
                    payable > 0 ? (
                      <SubmitPaymentDialog
                        invoiceId={invoice.id}
                        label={formatInvoiceNumber(invoice.number)}
                        balance={payable}
                        currency={invoice.currency}
                        instructions={settings.paymentInstructions}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Your payment is waiting for finance to verify it.
                      </p>
                    )
                  ) : null
                }
              />
            )
          })}
        </div>
      ) : (
        <EmptyState icon={Receipt} title="No fees yet" description="Invoices from the finance office will appear here." />
      )}
    </div>
  )
}
