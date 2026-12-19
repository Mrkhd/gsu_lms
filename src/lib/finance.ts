import { and, desc, eq, inArray, max } from "drizzle-orm"

import { getDb } from "@/db/client"
import {
  appSettings,
  bundles,
  feeInvoices,
  feePayments,
  financeHolds,
  profiles,
  programs,
  users,
} from "@/db/schema"
import type { InvoiceStatus, PaymentMethod, PaymentStatus } from "@/db/types"
import { fullName } from "@/lib/format"

// ---------------------------------------------------------------------------
// Derived invoice state
// ---------------------------------------------------------------------------

/** What the student and finance see; derived from the invoice and its approved payments. */
export type InvoiceState = "PAID" | "PARTIAL" | "UNPAID" | "OVERDUE" | "VOID"

export const INVOICE_STATE_LABELS: Record<InvoiceState, string> = {
  PAID: "Paid",
  PARTIAL: "Part paid",
  UNPAID: "Unpaid",
  OVERDUE: "Overdue",
  VOID: "Cancelled",
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Money is compared in cents to avoid floating-point leftovers like 0.0000001. */
const cents = (value: number) => Math.round(value * 100)

export function invoiceTotals(
  invoice: { amount: number; status: InvoiceStatus; dueAt: Date | null },
  payments: { amount: number; status: PaymentStatus }[],
  now = Date.now()
) {
  const paid = payments
    .filter((payment) => payment.status === "APPROVED")
    .reduce((sum, payment) => sum + cents(payment.amount), 0)
  const pending = payments
    .filter((payment) => payment.status === "PENDING")
    .reduce((sum, payment) => sum + cents(payment.amount), 0)
  const balance = Math.max(0, cents(invoice.amount) - paid)
  let state: InvoiceState
  if (invoice.status === "VOID") state = "VOID"
  else if (balance === 0) state = "PAID"
  else if (invoice.dueAt && invoice.dueAt.getTime() < now) state = "OVERDUE"
  else if (paid > 0) state = "PARTIAL"
  else state = "UNPAID"
  return { paid: paid / 100, pending: pending / 100, balance: balance / 100, state }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type FinanceSettings = {
  /** Shown to students on the fees page: where and how to pay. */
  paymentInstructions: string
  /** Days after the due date before an unpaid invoice locks assignments. */
  graceDays: number
  currency: string
}

const SETTING_KEYS = {
  paymentInstructions: "finance.paymentInstructions",
  graceDays: "finance.graceDays",
  currency: "finance.currency",
} as const

const DEFAULT_SETTINGS: FinanceSettings = {
  paymentInstructions:
    "Pay through EVC Plus, Zaad, eDahab or bank transfer, then submit the transaction ID below. " +
    "Finance will verify your payment within 2 working days.",
  graceDays: 7,
  currency: "USD",
}

export async function getFinanceSettings(): Promise<FinanceSettings> {
  const rows = await getDb()
    .select()
    .from(appSettings)
    .where(inArray(appSettings.key, Object.values(SETTING_KEYS)))
  const map = new Map(rows.map((row) => [row.key, row.value]))
  const grace = Number(map.get(SETTING_KEYS.graceDays))
  return {
    paymentInstructions: map.get(SETTING_KEYS.paymentInstructions) ?? DEFAULT_SETTINGS.paymentInstructions,
    graceDays: Number.isFinite(grace) && grace >= 0 ? grace : DEFAULT_SETTINGS.graceDays,
    currency: map.get(SETTING_KEYS.currency) ?? DEFAULT_SETTINGS.currency,
  }
}

export async function saveFinanceSettings(settings: FinanceSettings) {
  const db = getDb()
  const entries: [string, string][] = [
    [SETTING_KEYS.paymentInstructions, settings.paymentInstructions],
    [SETTING_KEYS.graceDays, String(settings.graceDays)],
    [SETTING_KEYS.currency, settings.currency],
  ]
  for (const [key, value] of entries) {
    await db
      .insert(appSettings)
      .values({ key, value })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } })
  }
}

// ---------------------------------------------------------------------------
// Assignment lock for unpaid fees
// ---------------------------------------------------------------------------

export type FinanceLock =
  | { locked: false }
  | { locked: true; reason: "HOLD"; note: string | null }
  | { locked: true; reason: "OVERDUE"; invoices: { number: number; title: string; balance: number }[] }

/**
 * Whether a student's assignments are locked for finance reasons: a manual hold placed by
 * the admin, or an invoice (marked to lock assignments) still unpaid past due date + grace.
 */
export async function getFinanceLock(studentId: string, now = Date.now()): Promise<FinanceLock> {
  const db = getDb()
  const [hold] = await db
    .select({ reason: financeHolds.reason })
    .from(financeHolds)
    .where(eq(financeHolds.studentId, studentId))
    .limit(1)
  if (hold) return { locked: true, reason: "HOLD", note: hold.reason }

  const invoices = await db
    .select({
      id: feeInvoices.id,
      number: feeInvoices.number,
      title: feeInvoices.title,
      amount: feeInvoices.amount,
      status: feeInvoices.status,
      dueAt: feeInvoices.dueAt,
    })
    .from(feeInvoices)
    .where(
      and(
        eq(feeInvoices.studentId, studentId),
        eq(feeInvoices.status, "OPEN"),
        eq(feeInvoices.locksAssignments, true)
      )
    )
  const { graceDays } = await getFinanceSettings()
  const candidates = invoices.filter(
    (invoice) => invoice.dueAt && invoice.dueAt.getTime() + graceDays * DAY_MS < now
  )
  if (candidates.length === 0) return { locked: false }

  const payments = await db
    .select({ invoiceId: feePayments.invoiceId, amount: feePayments.amount, status: feePayments.status })
    .from(feePayments)
    .where(inArray(feePayments.invoiceId, candidates.map((invoice) => invoice.id)))
  const overdue = candidates
    .map((invoice) => ({
      invoice,
      totals: invoiceTotals(
        invoice,
        payments.filter((payment) => payment.invoiceId === invoice.id),
        now
      ),
    }))
    .filter(({ totals }) => totals.balance > 0)
  if (overdue.length === 0) return { locked: false }
  return {
    locked: true,
    reason: "OVERDUE",
    invoices: overdue.map(({ invoice, totals }) => ({
      number: invoice.number,
      title: invoice.title,
      balance: totals.balance,
    })),
  }
}

export function financeLockMessage(lock: FinanceLock): string {
  if (!lock.locked) return ""
  if (lock.reason === "HOLD") {
    const note = lock.note ? `: ${lock.note.replace(/[.!?]+$/, "")}.` : "."
    return `Your assignments are on hold by the finance office${note} Contact finance to resolve it.`
  }
  const list = lock.invoices.map((invoice) => formatInvoiceNumber(invoice.number)).join(", ")
  return `Your assignments are locked because of overdue fees (${list}). Pay or submit your payment on the Fees page to unlock them.`
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatInvoiceNumber(number: number) {
  return `INV-${String(number).padStart(5, "0")}`
}

export function formatMoney(amount: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount)
}

export async function nextInvoiceNumber() {
  const [row] = await getDb().select({ value: max(feeInvoices.number) }).from(feeInvoices)
  return (row?.value ?? 0) + 1
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export type InvoiceWithPayments = Awaited<ReturnType<typeof getInvoicesWithPayments>>[number]

/** Invoices (newest first) with their payments and derived totals. */
export async function getInvoicesWithPayments(filter: { studentId?: string } = {}) {
  const db = getDb()
  const rows = await db
    .select({
      invoice: feeInvoices,
      email: users.email,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      programTitle: programs.title,
      bundleTitle: bundles.title,
    })
    .from(feeInvoices)
    .innerJoin(users, eq(users.id, feeInvoices.studentId))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .leftJoin(programs, eq(programs.id, feeInvoices.programId))
    .leftJoin(bundles, eq(bundles.id, feeInvoices.bundleId))
    .where(filter.studentId ? eq(feeInvoices.studentId, filter.studentId) : undefined)
    .orderBy(desc(feeInvoices.number))

  const ids = rows.map((row) => row.invoice.id)
  const payments = ids.length
    ? await db
        .select()
        .from(feePayments)
        .where(inArray(feePayments.invoiceId, ids))
        .orderBy(desc(feePayments.createdAt))
    : []
  const now = Date.now()
  return rows.map((row) => {
    const invoicePayments = payments.filter((payment) => payment.invoiceId === row.invoice.id)
    return {
      ...row.invoice,
      studentName: fullName(row, row.email),
      studentEmail: row.email,
      programTitle: row.programTitle,
      bundleTitle: row.bundleTitle,
      payments: invoicePayments,
      totals: invoiceTotals(row.invoice, invoicePayments, now),
    }
  })
}

/** Payments waiting for finance to verify, oldest first, with a duplicate-reference flag. */
export async function getPendingPayments() {
  const db = getDb()
  const rows = await db
    .select({
      payment: feePayments,
      invoiceNumber: feeInvoices.number,
      invoiceTitle: feeInvoices.title,
      currency: feeInvoices.currency,
      email: users.email,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
    })
    .from(feePayments)
    .innerJoin(feeInvoices, eq(feeInvoices.id, feePayments.invoiceId))
    .innerJoin(users, eq(users.id, feePayments.studentId))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(feePayments.status, "PENDING"))
    .orderBy(feePayments.createdAt)

  // Flag references already used by another payment: a common sign of a reused receipt.
  const references = rows
    .map((row) => row.payment.reference)
    .filter((value): value is string => Boolean(value))
  const used = references.length
    ? await db
        .select({ id: feePayments.id, reference: feePayments.reference, method: feePayments.method })
        .from(feePayments)
        .where(inArray(feePayments.reference, references))
    : []
  return rows.map((row) => ({
    ...row.payment,
    invoiceNumber: row.invoiceNumber,
    invoiceTitle: row.invoiceTitle,
    currency: row.currency,
    studentName: fullName(row, row.email),
    studentEmail: row.email,
    duplicateReference: used.some(
      (other) =>
        other.id !== row.payment.id &&
        other.method === row.payment.method &&
        other.reference?.toLowerCase() === row.payment.reference?.toLowerCase()
    ),
  }))
}

export async function getFinanceHold(studentId: string) {
  const [hold] = await getDb()
    .select()
    .from(financeHolds)
    .where(eq(financeHolds.studentId, studentId))
    .limit(1)
  return hold ?? null
}

export async function getFinanceHolds() {
  const rows = await getDb().select({ studentId: financeHolds.studentId }).from(financeHolds)
  return new Set(rows.map((row) => row.studentId))
}

/** Totals across a list of invoices (void ones excluded). */
export function summarize(invoices: Pick<InvoiceWithPayments, "amount" | "totals">[]) {
  const live = invoices.filter((invoice) => invoice.totals.state !== "VOID")
  const sum = (values: number[]) => values.reduce((total, value) => total + cents(value), 0) / 100
  return {
    billed: sum(live.map((invoice) => invoice.amount)),
    paid: sum(live.map((invoice) => invoice.totals.paid)),
    outstanding: sum(live.map((invoice) => invoice.totals.balance)),
    overdue: sum(
      live.filter((invoice) => invoice.totals.state === "OVERDUE").map((invoice) => invoice.totals.balance)
    ),
    pending: sum(live.map((invoice) => invoice.totals.pending)),
  }
}

export type PaymentRow = {
  id: string
  amount: number
  method: PaymentMethod
  status: PaymentStatus
}

/** Students and semester packages for the "Create invoice" form. */
export async function getInvoiceFormOptions() {
  const db = getDb()
  const [studentRows, bundleRows] = await Promise.all([
    db
      .select({ id: users.id, email: users.email, firstName: profiles.firstName, lastName: profiles.lastName })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.role, "STUDENT"))
      .orderBy(profiles.firstName),
    db.select({ id: bundles.id, title: bundles.title }).from(bundles).orderBy(bundles.title),
  ])
  return {
    students: studentRows.map((row) => ({ id: row.id, label: `${fullName(row, row.email)} · ${row.email}` })),
    bundles: bundleRows,
  }
}

export async function getStudentSummary(studentId: string) {
  const [row] = await getDb()
    .select({ id: users.id, email: users.email, role: users.role, firstName: profiles.firstName, lastName: profiles.lastName })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, studentId))
    .limit(1)
  if (!row || row.role !== "STUDENT") return null
  return { id: row.id, email: row.email, name: fullName(row, row.email) }
}
