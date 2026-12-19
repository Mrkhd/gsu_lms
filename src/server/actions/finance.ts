"use server"

import { revalidatePath } from "next/cache"
import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"

import { getDb } from "@/db/client"
import {
  bundleEnrollments,
  bundles,
  feeInvoices,
  feePayments,
  financeHolds,
  notifications,
  programSemesters,
  users,
} from "@/db/schema"
import { mediaKey, putObject } from "@/db/storage"
import { PAYMENT_METHODS } from "@/db/types"
import { requireActionRole, requireActionUser } from "@/lib/auth/server"
import {
  failure,
  formDataToObject,
  fromZodError,
  success,
  toActionError,
  type ActionState,
} from "@/lib/action-utils"
import {
  formatInvoiceNumber,
  formatMoney,
  getFinanceSettings,
  invoiceTotals,
  nextInvoiceNumber,
  saveFinanceSettings,
} from "@/lib/finance"
import { consume } from "@/lib/rate-limit"

const RECEIPT_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".webp"]
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024

const optionalDate = z
  .string()
  .optional()
  .or(z.literal(""))
  .transform((value) => {
    if (!value) return null
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  })

const money = z.coerce
  .number({ message: "Enter an amount." })
  .positive("Amount must be more than 0.")
  .max(1_000_000)
  .transform((value) => Math.round(value * 100) / 100)

function refresh() {
  revalidatePath("/admin/finance", "layout")
  revalidatePath("/admin/students", "layout")
  revalidatePath("/dashboard/fees")
  revalidatePath("/learn", "layout")
}

async function notify(userId: string, title: string, body: string, url: string) {
  await getDb().insert(notifications).values({ userId, title, body, url })
}

// ---------------------------------------------------------------------------
// Invoices (admin)
// ---------------------------------------------------------------------------

const invoiceSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  amount: money,
  dueAt: optionalDate,
  locksAssignments: z.preprocess((value) => value === "on" || value === "true", z.boolean()),
})

const createInvoiceSchema = invoiceSchema.extend({
  /** "student" bills one student; "bundle" bills everyone enrolled in a semester package. */
  target: z.enum(["student", "bundle"]),
  studentId: z.string().optional().or(z.literal("")),
  bundleId: z.string().optional().or(z.literal("")),
})

export async function createInvoiceAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    const admin = await requireActionRole("ADMIN")
    const parsed = createInvoiceSchema.safeParse(formDataToObject(formData))
    if (!parsed.success) return fromZodError(parsed.error)
    const input = parsed.data
    const db = getDb()
    const { currency } = await getFinanceSettings()

    let studentIds: string[] = []
    let bundleId: string | null = null
    let programId: string | null = null
    if (input.target === "student") {
      if (!input.studentId) return failure("Choose a student.")
      const [student] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, input.studentId), eq(users.role, "STUDENT")))
        .limit(1)
      if (!student) return failure("Student not found.")
      studentIds = [student.id]
      if (input.bundleId) bundleId = input.bundleId
    } else {
      if (!input.bundleId) return failure("Choose a semester.")
      bundleId = input.bundleId
      const rows = await db
        .select({ studentId: bundleEnrollments.studentId })
        .from(bundleEnrollments)
        .where(and(eq(bundleEnrollments.bundleId, bundleId), eq(bundleEnrollments.status, "ACTIVE")))
      studentIds = [...new Set(rows.map((row) => row.studentId))]
      if (studentIds.length === 0) return failure("No students are actively enrolled in that semester.")
    }

    if (bundleId) {
      const [bundle] = await db.select({ id: bundles.id }).from(bundles).where(eq(bundles.id, bundleId)).limit(1)
      if (!bundle) return failure("Semester not found.")
      const [semester] = await db
        .select({ programId: programSemesters.programId })
        .from(programSemesters)
        .where(eq(programSemesters.bundleId, bundleId))
        .limit(1)
      programId = semester?.programId ?? null
    }

    // Billing a whole semester twice by accident is easy; skip students who already
    // have a live invoice with this title for this semester.
    let skipped = 0
    if (input.target === "bundle" && bundleId) {
      const existing = await db
        .select({ studentId: feeInvoices.studentId })
        .from(feeInvoices)
        .where(
          and(
            eq(feeInvoices.bundleId, bundleId),
            eq(feeInvoices.title, input.title),
            eq(feeInvoices.status, "OPEN"),
            inArray(feeInvoices.studentId, studentIds)
          )
        )
      const already = new Set(existing.map((row) => row.studentId))
      skipped = already.size
      studentIds = studentIds.filter((id) => !already.has(id))
      if (studentIds.length === 0) return failure("Every enrolled student already has this invoice.")
    }

    let number = await nextInvoiceNumber()
    const rows = studentIds.map((studentId) => ({
      number: number++,
      studentId,
      programId,
      bundleId,
      title: input.title,
      description: input.description || null,
      amount: input.amount,
      currency,
      dueAt: input.dueAt,
      locksAssignments: input.locksAssignments,
      createdById: admin.id,
    }))
    await db.insert(feeInvoices).values(rows)
    await db.insert(notifications).values(
      rows.map((row) => ({
        userId: row.studentId,
        title: "New fee invoice",
        body: `${formatInvoiceNumber(row.number)} · ${row.title} · ${formatMoney(row.amount, currency)}${
          row.dueAt ? ` due ${row.dueAt.toLocaleDateString("en-GB")}` : ""
        }`,
        url: "/dashboard/fees",
      }))
    )

    refresh()
    const created = rows.length === 1 ? `Invoice ${formatInvoiceNumber(rows[0].number)} created.` : `${rows.length} invoices created.`
    return success(skipped ? `${created} ${skipped} student(s) already had it and were skipped.` : created)
  } catch (error) {
    return toActionError(error)
  }
}

export async function updateInvoiceAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await requireActionRole("ADMIN")
    const invoiceId = String(formData.get("invoiceId") ?? "")
    const parsed = invoiceSchema.safeParse(formDataToObject(formData))
    if (!parsed.success) return fromZodError(parsed.error)
    const db = getDb()
    const [invoice] = await db.select().from(feeInvoices).where(eq(feeInvoices.id, invoiceId)).limit(1)
    if (!invoice) return failure("Invoice not found.")
    if (invoice.status === "VOID") return failure("Cancelled invoices can't be edited.")
    await db
      .update(feeInvoices)
      .set({
        title: parsed.data.title,
        description: parsed.data.description || null,
        amount: parsed.data.amount,
        dueAt: parsed.data.dueAt,
        locksAssignments: parsed.data.locksAssignments,
      })
      .where(eq(feeInvoices.id, invoiceId))
    refresh()
    return success("Invoice updated.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function voidInvoiceAction(invoiceId: string, reason: string): Promise<ActionState> {
  try {
    await requireActionRole("ADMIN")
    const db = getDb()
    const [invoice] = await db.select().from(feeInvoices).where(eq(feeInvoices.id, invoiceId)).limit(1)
    if (!invoice) return failure("Invoice not found.")
    if (invoice.status === "VOID") return failure("This invoice is already cancelled.")
    const approved = await db
      .select({ id: feePayments.id })
      .from(feePayments)
      .where(and(eq(feePayments.invoiceId, invoiceId), eq(feePayments.status, "APPROVED")))
      .limit(1)
    if (approved.length) {
      return failure("This invoice has approved payments. Reduce the amount instead of cancelling it.")
    }
    await db
      .update(feeInvoices)
      .set({ status: "VOID", voidReason: reason.trim().slice(0, 500) || null })
      .where(eq(feeInvoices.id, invoiceId))
    // Pending submissions against a cancelled invoice can't be approved any more.
    await db
      .update(feePayments)
      .set({ status: "REJECTED", reviewNote: "Invoice cancelled", reviewedAt: new Date() })
      .where(and(eq(feePayments.invoiceId, invoiceId), eq(feePayments.status, "PENDING")))
    refresh()
    return success(`${formatInvoiceNumber(invoice.number)} cancelled.`)
  } catch (error) {
    return toActionError(error)
  }
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

const paymentSchema = z.object({
  invoiceId: z.string().min(1),
  amount: money,
  method: z.enum(PAYMENT_METHODS, { message: "Choose how you paid." }),
  reference: z.string().trim().max(120).optional().or(z.literal("")),
  paidAt: optionalDate,
  note: z.string().trim().max(1000).optional().or(z.literal("")),
})

/** Payment recorded by the finance office: approved immediately. */
export async function recordPaymentAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    const admin = await requireActionRole("ADMIN")
    const parsed = paymentSchema.safeParse(formDataToObject(formData))
    if (!parsed.success) return fromZodError(parsed.error)
    const input = parsed.data
    const db = getDb()
    const [invoice] = await db.select().from(feeInvoices).where(eq(feeInvoices.id, input.invoiceId)).limit(1)
    if (!invoice) return failure("Invoice not found.")
    if (invoice.status === "VOID") return failure("This invoice is cancelled.")

    const payments = await db.select().from(feePayments).where(eq(feePayments.invoiceId, invoice.id))
    const { balance } = invoiceTotals(invoice, payments)
    if (input.amount > balance + 0.001) {
      return failure(`That is more than the balance of ${formatMoney(balance, invoice.currency)}.`)
    }

    const now = new Date()
    await db.insert(feePayments).values({
      invoiceId: invoice.id,
      studentId: invoice.studentId,
      amount: input.amount,
      method: input.method,
      reference: input.reference || null,
      paidAt: input.paidAt ?? now,
      note: input.note || null,
      status: "APPROVED",
      submittedById: admin.id,
      reviewedById: admin.id,
      reviewedAt: now,
    })
    await notify(
      invoice.studentId,
      "Payment received",
      `${formatMoney(input.amount, invoice.currency)} received for ${formatInvoiceNumber(invoice.number)} · ${invoice.title}.`,
      "/dashboard/fees"
    )
    refresh()
    return success("Payment recorded.")
  } catch (error) {
    return toActionError(error)
  }
}

/** Payment reported by the student (mobile money / bank): waits for finance to verify. */
export async function submitPaymentAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    const user = await requireActionUser()
    if (user.role !== "STUDENT") return failure("Only students can submit payments.")
    if (!consume(`payment:${user.id}`, { max: 10, windowMs: 60 * 60 * 1000 })) {
      return failure("Too many payment submissions. Please try again later.")
    }
    const parsed = paymentSchema.safeParse(formDataToObject(formData))
    if (!parsed.success) return fromZodError(parsed.error)
    const input = parsed.data
    if (!input.reference && input.method !== "CASH") {
      return failure("Enter the transaction ID or reference so finance can find your payment.", {
        reference: ["Required"],
      })
    }
    const db = getDb()
    const [invoice] = await db
      .select()
      .from(feeInvoices)
      .where(and(eq(feeInvoices.id, input.invoiceId), eq(feeInvoices.studentId, user.id)))
      .limit(1)
    if (!invoice) return failure("Invoice not found.")
    if (invoice.status === "VOID") return failure("This invoice is cancelled.")

    const payments = await db.select().from(feePayments).where(eq(feePayments.invoiceId, invoice.id))
    const { balance, pending } = invoiceTotals(invoice, payments)
    if (balance <= 0) return failure("This invoice is already paid.")
    if (input.amount > balance - pending + 0.001) {
      return failure(
        pending > 0
          ? `You already have ${formatMoney(pending, invoice.currency)} waiting for verification. The most you can add is ${formatMoney(Math.max(0, balance - pending), invoice.currency)}.`
          : `That is more than the balance of ${formatMoney(balance, invoice.currency)}.`
      )
    }

    let receiptKey: string | null = null
    let receiptName: string | null = null
    const file = formData.get("receipt")
    if (file instanceof File && file.size > 0) {
      const lower = file.name.toLowerCase()
      if (!RECEIPT_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        return failure("Upload the receipt as a PDF or an image (PNG, JPG, WEBP).")
      }
      if (file.size > MAX_RECEIPT_BYTES) return failure("The receipt must be 10 MB or smaller.")
      receiptKey = mediaKey(`receipts/${user.id}`, file.name)
      receiptName = file.name
      await putObject(receiptKey, await file.arrayBuffer())
    }

    await db.insert(feePayments).values({
      invoiceId: invoice.id,
      studentId: user.id,
      amount: input.amount,
      method: input.method,
      reference: input.reference || null,
      paidAt: input.paidAt ?? new Date(),
      note: input.note || null,
      receiptKey,
      receiptName,
      status: "PENDING",
      submittedById: user.id,
    })

    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "ADMIN"), eq(users.status, "ACTIVE")))
    if (admins.length) {
      await db.insert(notifications).values(
        admins.map((admin) => ({
          userId: admin.id,
          title: "Payment to verify",
          body: `${formatMoney(input.amount, invoice.currency)} for ${formatInvoiceNumber(invoice.number)} · ${invoice.title}.`,
          url: "/admin/finance/payments",
        }))
      )
    }
    refresh()
    return success("Payment submitted. Finance will verify it shortly.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function reviewPaymentAction(
  paymentId: string,
  decision: "APPROVED" | "REJECTED",
  note = ""
): Promise<ActionState> {
  try {
    const admin = await requireActionRole("ADMIN")
    if (decision === "REJECTED" && !note.trim()) {
      return failure("Give the student a reason for rejecting the payment.")
    }
    const db = getDb()
    const [payment] = await db.select().from(feePayments).where(eq(feePayments.id, paymentId)).limit(1)
    if (!payment) return failure("Payment not found.")
    if (payment.status !== "PENDING") return failure("This payment was already reviewed.")
    const [invoice] = await db.select().from(feeInvoices).where(eq(feeInvoices.id, payment.invoiceId)).limit(1)
    if (!invoice || invoice.status === "VOID") return failure("The invoice for this payment is cancelled.")

    if (decision === "APPROVED") {
      const payments = await db.select().from(feePayments).where(eq(feePayments.invoiceId, invoice.id))
      const { balance } = invoiceTotals(invoice, payments)
      if (payment.amount > balance + 0.001) {
        return failure(
          `Approving this would overpay the invoice (balance ${formatMoney(balance, invoice.currency)}). Reject it or record the correct amount.`
        )
      }
    }

    await db
      .update(feePayments)
      .set({
        status: decision,
        reviewNote: note.trim().slice(0, 1000) || null,
        reviewedById: admin.id,
        reviewedAt: new Date(),
      })
      .where(eq(feePayments.id, paymentId))
    await notify(
      payment.studentId,
      decision === "APPROVED" ? "Payment verified" : "Payment not verified",
      decision === "APPROVED"
        ? `${formatMoney(payment.amount, invoice.currency)} for ${formatInvoiceNumber(invoice.number)} has been confirmed.`
        : `Your ${formatMoney(payment.amount, invoice.currency)} payment for ${formatInvoiceNumber(invoice.number)} could not be verified: ${note.trim()}`,
      "/dashboard/fees"
    )
    refresh()
    return success(decision === "APPROVED" ? "Payment approved." : "Payment rejected.")
  } catch (error) {
    return toActionError(error)
  }
}

// ---------------------------------------------------------------------------
// Assignment holds and settings
// ---------------------------------------------------------------------------

export async function setFinanceHoldAction(
  studentId: string,
  hold: boolean,
  reason = ""
): Promise<ActionState> {
  try {
    const admin = await requireActionRole("ADMIN")
    const db = getDb()
    const [student] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, "STUDENT")))
      .limit(1)
    if (!student) return failure("Student not found.")
    if (hold) {
      await db
        .insert(financeHolds)
        .values({ studentId, reason: reason.trim().slice(0, 500) || null, createdById: admin.id })
        .onConflictDoUpdate({
          target: financeHolds.studentId,
          set: { reason: reason.trim().slice(0, 500) || null, createdById: admin.id },
        })
      await notify(
        studentId,
        "Assignments on hold",
        `The finance office has put your assignments on hold${reason.trim() ? `: ${reason.trim()}` : "."}`,
        "/dashboard/fees"
      )
    } else {
      await db.delete(financeHolds).where(eq(financeHolds.studentId, studentId))
      await notify(studentId, "Assignments unlocked", "The finance hold on your assignments was removed.", "/dashboard/fees")
    }
    refresh()
    return success(hold ? "Assignments locked for this student." : "Hold removed.")
  } catch (error) {
    return toActionError(error)
  }
}

const settingsSchema = z.object({
  paymentInstructions: z.string().trim().min(10, "Add payment instructions for students.").max(4000),
  graceDays: z.coerce.number().int().min(0).max(365),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code, e.g. USD."),
})

export async function saveFinanceSettingsAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await requireActionRole("ADMIN")
    const parsed = settingsSchema.safeParse(formDataToObject(formData))
    if (!parsed.success) return fromZodError(parsed.error)
    await saveFinanceSettings(parsed.data)
    refresh()
    return success("Finance settings saved.")
  } catch (error) {
    return toActionError(error)
  }
}
