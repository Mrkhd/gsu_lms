import { createHash, randomBytes } from "node:crypto"
import { and, eq, gt, lt } from "drizzle-orm"

import { getDb } from "@/db/client"
import { passwordResetTokens } from "@/db/schema"

/** A reset link is valid for 30 minutes. */
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000
const MAX_TOKEN_LENGTH = 200

/** Only a SHA-256 digest of the token is stored, so a database leak cannot be used to reset accounts. */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

function isPlausibleToken(token: string): boolean {
  return token.length > 0 && token.length <= MAX_TOKEN_LENGTH
}

/**
 * Creates a single-use reset token for a user and returns the plaintext token once.
 * Any earlier tokens for the user are revoked so only the newest email works.
 */
export async function issuePasswordResetToken(userId: string): Promise<string> {
  const db = getDb()
  const now = new Date()
  const token = randomBytes(32).toString("base64url")

  await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId))
  // Opportunistic cleanup of expired tokens.
  await db.delete(passwordResetTokens).where(lt(passwordResetTokens.expiresAt, now))
  await db.insert(passwordResetTokens).values({
    userId,
    tokenHash: hashResetToken(token),
    expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
    createdAt: now,
  })

  return token
}

/** Returns the owning user id when the token exists and has not expired. Does not consume it. */
export async function findResetToken(token: string): Promise<{ userId: string } | null> {
  if (!isPlausibleToken(token)) return null
  const db = getDb()
  const [row] = await db
    .select({ userId: passwordResetTokens.userId })
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.tokenHash, hashResetToken(token)),
        gt(passwordResetTokens.expiresAt, new Date())
      )
    )
    .limit(1)
  return row ?? null
}

export async function isValidResetToken(token: string): Promise<boolean> {
  return (await findResetToken(token)) !== null
}

/**
 * Atomically deletes a valid token and returns its owner. DELETE ... RETURNING means
 * two concurrent submissions cannot both succeed with the same link.
 */
export async function consumeResetToken(token: string): Promise<string | null> {
  if (!isPlausibleToken(token)) return null
  const db = getDb()
  const [row] = await db
    .delete(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.tokenHash, hashResetToken(token)),
        gt(passwordResetTokens.expiresAt, new Date())
      )
    )
    .returning({ userId: passwordResetTokens.userId })
  return row?.userId ?? null
}

/** Revokes every outstanding reset link for a user (after a password change, etc.). */
export async function revokePasswordResetTokens(userId: string): Promise<void> {
  await getDb().delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId))
}
