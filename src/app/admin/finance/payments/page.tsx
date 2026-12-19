import Link from "next/link"
import { AlertTriangle, CheckCircle2, Paperclip } from "lucide-react"

import { FinanceTabs } from "@/app/admin/finance/finance-tabs"
import { PageHeader } from "@/components/dashboard-shell"
import { EmptyState } from "@/components/empty-state"
import { ReviewPaymentButtons } from "@/components/finance/finance-forms"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PAYMENT_METHOD_LABELS } from "@/db/types"
import { requireAdmin } from "@/lib/auth/server"
import { formatInvoiceNumber, formatMoney, getPendingPayments } from "@/lib/finance"
import { formatDate } from "@/lib/format"

export const metadata = { title: "Payments to verify" }

export default async function PendingPaymentsPage() {
  await requireAdmin()
  const payments = await getPendingPayments()
  return (
    <div>
      <PageHeader
        title="Finance"
        description="Check each payment against your mobile money or bank statement before approving."
      />
      <FinanceTabs active="/admin/finance/payments" pendingCount={payments.length} />
      {payments.length > 0 ? (
        <div className="overflow-hidden rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Method / reference</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead className="text-right">Decision</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((payment) => (
                <TableRow key={payment.id}>
                  <TableCell>
                    <Link href={`/admin/finance/students/${payment.studentId}`} className="font-medium hover:underline">
                      {payment.studentName}
                    </Link>
                    <p className="text-xs text-muted-foreground">{payment.studentEmail}</p>
                  </TableCell>
                  <TableCell className="max-w-56">
                    <p className="truncate">{payment.invoiceTitle}</p>
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatInvoiceNumber(payment.invoiceNumber)}
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatMoney(payment.amount, payment.currency)}
                  </TableCell>
                  <TableCell>
                    <p>{PAYMENT_METHOD_LABELS[payment.method]}</p>
                    <p className="font-mono text-xs">{payment.reference ?? "—"}</p>
                    {payment.duplicateReference ? (
                      <p className="mt-1 inline-flex items-center gap-1 text-xs text-destructive">
                        <AlertTriangle className="size-3" />
                        Reference used on another payment
                      </p>
                    ) : null}
                    {payment.receiptKey ? (
                      <a
                        href={`/finance/receipts/${payment.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 flex items-center gap-1 text-xs hover:underline"
                      >
                        <Paperclip className="size-3" />
                        {payment.receiptName ?? "Receipt"}
                      </a>
                    ) : null}
                    {payment.note ? <p className="mt-1 text-xs text-muted-foreground">“{payment.note}”</p> : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {formatDate(payment.paidAt, { day: "numeric", month: "short", year: "numeric" })}
                    <p className="text-xs text-muted-foreground">
                      sent {formatDate(payment.createdAt, { day: "numeric", month: "short" })}
                    </p>
                  </TableCell>
                  <TableCell>
                    <ReviewPaymentButtons paymentId={payment.id} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={CheckCircle2}
          title="All caught up"
          description="Payments students submit appear here for verification."
        />
      )}
    </div>
  )
}
