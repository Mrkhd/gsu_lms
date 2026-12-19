"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Check, Loader2, Lock, LockOpen, Plus, Wallet, X } from "lucide-react"
import { toast } from "sonner"

import { FormError } from "@/components/form-error"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/db/types"
import { useActionForm } from "@/hooks/use-action-form"
import type { ActionState } from "@/lib/action-utils"
import { cn } from "@/lib/utils"
import {
  createInvoiceAction,
  recordPaymentAction,
  reviewPaymentAction,
  saveFinanceSettingsAction,
  setFinanceHoldAction,
  submitPaymentAction,
  updateInvoiceAction,
  voidInvoiceAction,
} from "@/server/actions/finance"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string
  htmlFor?: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function Submit({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" disabled={pending}>
      {pending && <Loader2 className="size-4 animate-spin" />}
      {children}
    </Button>
  )
}

/** yyyy-mm-dd for <input type="date"> */
const dateInput = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "")

function MethodSelect({ id, defaultValue }: { id: string; defaultValue?: string }) {
  return (
    <select id={id} name="method" className={selectClass} defaultValue={defaultValue ?? ""} required>
      <option value="" disabled>
        Choose a method
      </option>
      {PAYMENT_METHODS.map((method) => (
        <option key={method} value={method}>
          {PAYMENT_METHOD_LABELS[method]}
        </option>
      ))}
    </select>
  )
}

// ---------------------------------------------------------------------------
// Admin: create / edit / cancel invoices
// ---------------------------------------------------------------------------

export function CreateInvoiceDialog({
  students,
  bundles,
  defaultStudentId,
  currency,
  trigger,
}: {
  students: { id: string; label: string }[]
  bundles: { id: string; title: string }[]
  defaultStudentId?: string
  currency: string
  trigger?: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [target, setTarget] = React.useState<"student" | "bundle">("student")
  const { state, pending, onSubmit } = useActionForm(createInvoiceAction, {
    onSuccess: () => setOpen(false),
  })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <Plus />
            New invoice
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New invoice</DialogTitle>
          <DialogDescription>Bill one student, or everyone enrolled in a semester.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <FormError state={state} />
          <input type="hidden" name="target" value={target} />
          {defaultStudentId ? (
            <input type="hidden" name="studentId" value={defaultStudentId} />
          ) : (
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
              {(["student", "bundle"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTarget(value)}
                  className={cn(
                    "rounded-md px-3 py-1.5 font-medium transition-colors",
                    target === value ? "bg-background shadow-sm" : "text-muted-foreground"
                  )}
                >
                  {value === "student" ? "One student" : "Whole semester"}
                </button>
              ))}
            </div>
          )}

          {target === "student" && !defaultStudentId ? (
            <Field label="Student" htmlFor="inv-student">
              <select id="inv-student" name="studentId" className={selectClass} defaultValue="" required>
                <option value="" disabled>
                  Choose a student
                </option>
                {students.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field
            label={target === "bundle" ? "Semester" : "Semester (optional)"}
            htmlFor="inv-bundle"
            hint={target === "bundle" ? "Every actively enrolled student gets their own invoice." : undefined}
          >
            <select
              id="inv-bundle"
              name="bundleId"
              className={selectClass}
              defaultValue=""
              required={target === "bundle"}
            >
              <option value="">{target === "bundle" ? "Choose a semester" : "Not linked to a semester"}</option>
              {bundles.map((bundle) => (
                <option key={bundle.id} value={bundle.id}>
                  {bundle.title}
                </option>
              ))}
            </select>
          </Field>

          <InvoiceFields currency={currency} />

          <DialogFooter>
            <Submit pending={pending}>Create invoice</Submit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function InvoiceFields({
  currency,
  invoice,
}: {
  currency: string
  invoice?: {
    title: string
    description: string | null
    amount: number
    dueAt: string | null
    locksAssignments: boolean
  }
}) {
  return (
    <>
      <Field label="Title" htmlFor="inv-title">
        <Input
          id="inv-title"
          name="title"
          required
          defaultValue={invoice?.title}
          placeholder="Semester 1 tuition"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Amount (${currency})`} htmlFor="inv-amount">
          <Input
            id="inv-amount"
            name="amount"
            type="number"
            min="0.01"
            step="0.01"
            required
            defaultValue={invoice?.amount}
          />
        </Field>
        <Field label="Due date" htmlFor="inv-due">
          <Input id="inv-due" name="dueAt" type="date" defaultValue={dateInput(invoice?.dueAt)} />
        </Field>
      </div>
      <Field label="Notes for the student (optional)" htmlFor="inv-desc">
        <Textarea id="inv-desc" name="description" rows={2} defaultValue={invoice?.description ?? ""} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="locksAssignments"
          defaultChecked={invoice?.locksAssignments ?? true}
          className="mt-0.5 size-4 accent-primary"
        />
        <span>
          Lock assignments if unpaid after the due date
          <span className="block text-xs text-muted-foreground">
            Applies after the grace period set in finance settings.
          </span>
        </span>
      </label>
    </>
  )
}

export function EditInvoiceDialog({
  invoice,
  currency,
}: {
  invoice: {
    id: string
    title: string
    description: string | null
    amount: number
    dueAt: string | null
    locksAssignments: boolean
  }
  currency: string
}) {
  const [open, setOpen] = React.useState(false)
  const { state, pending, onSubmit } = useActionForm(updateInvoiceAction, {
    onSuccess: () => setOpen(false),
  })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit invoice</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <FormError state={state} />
          <input type="hidden" name="invoiceId" value={invoice.id} />
          <InvoiceFields currency={currency} invoice={invoice} />
          <DialogFooter>
            <Submit pending={pending}>Save</Submit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Dialog that asks for a short text (reason) and runs an action with it. */
function ReasonDialog({
  trigger,
  title,
  description,
  label,
  required,
  confirmLabel,
  destructive,
  run,
}: {
  trigger: React.ReactNode
  title: string
  description?: string
  label: string
  required?: boolean
  confirmLabel: string
  destructive?: boolean
  run: (reason: string) => Promise<ActionState>
}) {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const [state, setState] = React.useState<ActionState>({ status: "idle" })
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    startTransition(async () => {
      const result = await run(reason)
      setState(result)
      if (result.status === "success") {
        toast.success(result.message)
        setOpen(false)
        setReason("")
        router.refresh()
      }
    })
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <FormError state={state} />
          <Field label={label} htmlFor="reason-text">
            <Textarea
              id="reason-text"
              rows={3}
              value={reason}
              required={required}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={pending} variant={destructive ? "destructive" : "default"}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function VoidInvoiceButton({ invoiceId, label }: { invoiceId: string; label: string }) {
  return (
    <ReasonDialog
      trigger={
        <Button size="sm" variant="ghost" className="text-destructive">
          Cancel
        </Button>
      }
      title={`Cancel ${label}?`}
      description="The student will no longer owe this amount. Pending payments on it are rejected."
      label="Reason (optional)"
      confirmLabel="Cancel invoice"
      destructive
      run={(reason) => voidInvoiceAction(invoiceId, reason)}
    />
  )
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

function PaymentFields({ balance, currency, student }: { balance: number; currency: string; student?: boolean }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Amount (${currency})`} htmlFor="pay-amount">
          <Input
            id="pay-amount"
            name="amount"
            type="number"
            min="0.01"
            step="0.01"
            max={balance}
            required
            defaultValue={balance}
          />
        </Field>
        <Field label="Date paid" htmlFor="pay-date">
          <Input
            id="pay-date"
            name="paidAt"
            type="date"
            defaultValue={new Date().toISOString().slice(0, 10)}
            max={new Date().toISOString().slice(0, 10)}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Method" htmlFor="pay-method">
          <MethodSelect id="pay-method" />
        </Field>
        <Field
          label="Transaction ID / reference"
          htmlFor="pay-ref"
          hint={student ? "From your mobile money SMS or bank slip." : undefined}
        >
          <Input id="pay-ref" name="reference" maxLength={120} />
        </Field>
      </div>
      {student ? (
        <Field label="Receipt (optional)" htmlFor="pay-receipt" hint="PDF or image, up to 10 MB.">
          <Input id="pay-receipt" name="receipt" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" />
        </Field>
      ) : null}
      <Field label="Note (optional)" htmlFor="pay-note">
        <Textarea id="pay-note" name="note" rows={2} maxLength={1000} />
      </Field>
    </>
  )
}

export function RecordPaymentDialog({
  invoiceId,
  label,
  balance,
  currency,
}: {
  invoiceId: string
  label: string
  balance: number
  currency: string
}) {
  const [open, setOpen] = React.useState(false)
  const { state, pending, onSubmit } = useActionForm(recordPaymentAction, {
    onSuccess: () => setOpen(false),
  })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Wallet />
          Record payment
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record payment · {label}</DialogTitle>
          <DialogDescription>Payments recorded here count as verified straight away.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <FormError state={state} />
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <PaymentFields balance={balance} currency={currency} />
          <DialogFooter>
            <Submit pending={pending}>Record payment</Submit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SubmitPaymentDialog({
  invoiceId,
  label,
  balance,
  currency,
  instructions,
}: {
  invoiceId: string
  label: string
  balance: number
  currency: string
  instructions: string
}) {
  const [open, setOpen] = React.useState(false)
  const { state, pending, onSubmit } = useActionForm(submitPaymentAction, {
    onSuccess: () => setOpen(false),
  })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Wallet />
          Pay / submit payment
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Submit a payment · {label}</DialogTitle>
          <DialogDescription>Tell finance about a payment you have made.</DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border bg-muted/40 p-3 text-sm whitespace-pre-line text-muted-foreground">
          {instructions}
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <FormError state={state} />
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <PaymentFields balance={balance} currency={currency} student />
          <DialogFooter>
            <Submit pending={pending}>Submit for verification</Submit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ReviewPaymentButtons({ paymentId }: { paymentId: string }) {
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  const approve = () =>
    startTransition(async () => {
      const result = await reviewPaymentAction(paymentId, "APPROVED")
      if (result.status === "error") toast.error(result.message)
      else if (result.status === "success") {
        toast.success(result.message)
        router.refresh()
      }
    })
  return (
    <div className="flex justify-end gap-2">
      <Button size="sm" onClick={approve} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Check />}
        Approve
      </Button>
      <ReasonDialog
        trigger={
          <Button size="sm" variant="outline" disabled={pending}>
            <X />
            Reject
          </Button>
        }
        title="Reject payment"
        description="The student is notified with your reason and can submit again."
        label="Reason"
        required
        confirmLabel="Reject payment"
        destructive
        run={(reason) => reviewPaymentAction(paymentId, "REJECTED", reason)}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Holds and settings
// ---------------------------------------------------------------------------

export function FinanceHoldButton({ studentId, onHold }: { studentId: string; onHold: boolean }) {
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  if (onHold) {
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await setFinanceHoldAction(studentId, false)
            if (result.status === "error") toast.error(result.message)
            else if (result.status === "success") {
              toast.success(result.message)
              router.refresh()
            }
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <LockOpen />}
        Unlock assignments
      </Button>
    )
  }
  return (
    <ReasonDialog
      trigger={
        <Button size="sm" variant="outline">
          <Lock />
          Lock assignments
        </Button>
      }
      title="Lock this student's assignments?"
      description="They can still watch lessons, but can't open or submit assignments until you remove the hold."
      label="Reason shown to the student (optional)"
      confirmLabel="Lock assignments"
      destructive
      run={(reason) => setFinanceHoldAction(studentId, true, reason)}
    />
  )
}

export function FinanceSettingsForm({
  settings,
}: {
  settings: { paymentInstructions: string; graceDays: number; currency: string }
}) {
  const { state, pending, onSubmit } = useActionForm(saveFinanceSettingsAction)
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <FormError state={state} />
      <Field
        label="Payment instructions"
        htmlFor="fs-instructions"
        hint="Shown to students on the Fees page: merchant numbers, bank account, who to contact."
      >
        <Textarea
          id="fs-instructions"
          name="paymentInstructions"
          rows={6}
          defaultValue={settings.paymentInstructions}
          required
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Grace period (days)"
          htmlFor="fs-grace"
          hint="Days after the due date before unpaid invoices lock assignments."
        >
          <Input id="fs-grace" name="graceDays" type="number" min={0} max={365} defaultValue={settings.graceDays} />
        </Field>
        <Field label="Currency" htmlFor="fs-currency" hint="Used for new invoices.">
          <Input id="fs-currency" name="currency" maxLength={3} defaultValue={settings.currency} />
        </Field>
      </div>
      <Submit pending={pending}>Save settings</Submit>
    </form>
  )
}
