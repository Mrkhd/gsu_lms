import { eq } from "drizzle-orm"

import { getDb } from "@/db/client"
import { feePayments } from "@/db/schema"
import { getObject } from "@/db/storage"
import { getCurrentUser } from "@/lib/auth/server"
import { objectResponse } from "@/lib/object-response"

/** Proof-of-payment uploads: visible to the student who sent them and to admins only. */
export async function GET(request: Request, ctx: { params: Promise<{ paymentId: string }> }) {
  const user = await getCurrentUser()
  if (!user) return new Response("Unauthorized", { status: 401 })
  const { paymentId } = await ctx.params
  const [payment] = await getDb()
    .select({ studentId: feePayments.studentId, receiptKey: feePayments.receiptKey })
    .from(feePayments)
    .where(eq(feePayments.id, paymentId))
    .limit(1)
  if (!payment?.receiptKey) return new Response("Not found", { status: 404 })
  if (user.role !== "ADMIN" && user.id !== payment.studentId) {
    return new Response("Forbidden", { status: 403 })
  }
  const object = await getObject(payment.receiptKey)
  if (!object) return new Response("Not found", { status: 404 })
  return objectResponse(request, object, { cacheControl: "private, no-store" })
}
