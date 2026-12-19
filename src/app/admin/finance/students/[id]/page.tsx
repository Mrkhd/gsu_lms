import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, Lock, Receipt } from "lucide-react"

import { PageHeader } from "@/components/dashboard-shell"
import { EmptyState } from "@/components/empty-state"
import {
  CreateInvoiceDialog,
  EditInvoiceDialog,
  FinanceHoldButton,
  RecordPaymentDialog,
  ReviewPaymentButtons,
  VoidInvoiceButton,
} from "@/components/finance/finance-forms"
import { InvoiceCard, SummaryTiles } from "@/components/finance/invoice-card"
import { Button } from "@/components/ui/button"
import { requireAdmin } from "@/lib/auth/server"
import {
  formatInvoiceNumber,
  formatMoney,
  getFinanceLock,
  getFinanceSettings,
  getInvoiceFormOptions,
  getInvoicesWithPayments,
  getStudentSummary,
  summarize,
} from "@/lib/finance"

export const metadata = { title: "Student finance" }

export default async function StudentFinancePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin()
  const { id } = await params
  const student = await getStudentSummary(id)
  if (!student) notFound()
  const [invoices, lock, settings, options] = await Promise.all([
    getInvoicesWithPayments({ studentId: id }),
    getFinanceLock(id),
    getFinanceSettings(),
    getInvoiceFormOptions(),
  ])
  const totals = summarize(invoices)
  const onHold = lock.locked && lock.reason === "HOLD"

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/finance">
          <ArrowLeft />
          Finance
        </Link>
      </Button>
      <PageHeader
        title={student.name}
        description={student.email}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="ghost">
              <Link href={`/admin/students/${student.id}`}>Course access</Link>
            </Button>
            <FinanceHoldButton studentId={student.id} onHold={onHold} />
            <CreateInvoiceDialog
              students={options.students}
              bundles={options.bundles}
              currency={settings.currency}
              defaultStudentId={student.id}
            />
          </div>
        }
      />

      {lock.locked ? (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">Assignments are locked</p>
            <p className="text-muted-foreground">
              {lock.reason === "HOLD"
                ? `Manual hold${lock.note ? `: ${lock.note}` : ""}.`
                : `Overdue past the ${settings.graceDays}-day grace period: ${lock.invoices
                    .map((invoice) => formatInvoiceNumber(invoice.number))
                    .join(", ")}. Recording the payment unlocks them automatically.`}
            </p>
          </div>
        </div>
      ) : null}

      <SummaryTiles
        currency={settings.currency}
        items={[
          { label: "Billed", value: totals.billed },
          { label: "Paid", value: totals.paid, tone: "success" },
          { label: "Balance", value: totals.outstanding, tone: "warning" },
          { label: "Awaiting verification", value: totals.pending, tone: "warning" },
        ]}
      />

      {invoices.length > 0 ? (
        <div className="space-y-4">
          {invoices.map((invoice) => {
            const label = formatInvoiceNumber(invoice.number)
            const live = invoice.totals.state !== "VOID"
            const pendingPayments = invoice.payments.filter((payment) => payment.status === "PENDING")
            return (
              <div key={invoice.id} className="space-y-2">
                <InvoiceCard
                  invoice={invoice}
                  actions={
                    live ? (
                      <>
                        <EditInvoiceDialog
                          currency={invoice.currency}
                          invoice={{
                            id: invoice.id,
                            title: invoice.title,
                            description: invoice.description,
                            amount: invoice.amount,
                            dueAt: invoice.dueAt ? invoice.dueAt.toISOString() : null,
                            locksAssignments: invoice.locksAssignments,
                          }}
                        />
                        {invoice.totals.paid === 0 ? <VoidInvoiceButton invoiceId={invoice.id} label={label} /> : null}
                        {invoice.totals.balance > 0 ? (
                          <RecordPaymentDialog
                            invoiceId={invoice.id}
                            label={label}
                            balance={invoice.totals.balance}
                            currency={invoice.currency}
                          />
                        ) : null}
                      </>
                    ) : null
                  }
                />
                {pendingPayments.map((payment) => (
                  <div
                    key={payment.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-2 text-sm"
                  >
                    <span>
                      Student reported a payment of <strong>{formatMoney(payment.amount, invoice.currency)}</strong>
                      {payment.reference ? ` (ref ${payment.reference})` : ""}. Verify it:
                    </span>
                    <ReviewPaymentButtons paymentId={payment.id} />
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      ) : (
        <EmptyState icon={Receipt} title="No invoices" description="This student hasn't been billed yet." />
      )}
    </div>
  )
}
