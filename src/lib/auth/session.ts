import { SignJWT, jwtVerify } from "jose"

import type { Role } from "@/db/types"
import { env } from "@/lib/env"

export const SESSION_COOKIE = "lms_session"
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days

const PUBLIC_SECRETS = [
  "dev-only-secret-please-change-me-in-production-0123456789abcdef",
  "change-me-to-a-long-random-string-at-least-32-chars",
]

let cachedKey: Uint8Array | null = null

/**
 * Signing key. In production a real SESSION_SECRET is mandatory: with a public
 * fallback anyone could forge a session for any account, so we fail closed.
 * Computed lazily so `next build` works without runtime secrets.
 */
function secretKey(): Uint8Array {
  if (cachedKey) return cachedKey
  const secret = env.SESSION_SECRET
  if (env.NODE_ENV === "production" && (PUBLIC_SECRETS.includes(secret) || secret.length < 32)) {
    const message =
      "SESSION_SECRET is missing or too weak: refusing to sign or accept sessions in production."
    console.error(message)
    throw new Error(message)
  }
  cachedKey = new TextEncoder().encode(secret)
  return cachedKey
}

export type SessionUser = {
  id: string
  email: string
  role: Role
}

/** Verified token payload; `authTime` is when the token was minted (ms). */
export type VerifiedSession = SessionUser & {
  authTime: number
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({ email: user.email, role: user.role, authTime: Date.now() })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(secretKey())
}

/**
 * Verifies a session JWT. Safe to call from the Node.js proxy runtime because it
 * does not depend on `next/headers` or the database.
 */
export async function verifySessionToken(token: string): Promise<VerifiedSession | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] })
    const id = payload.sub
    const email = payload.email
    const role = payload.role
    if (typeof id !== "string" || typeof email !== "string" || typeof role !== "string") {
      return null
    }
    // Tokens minted before this claim existed count as issued in 1970 and are
    // rejected as soon as the account's password changes.
    const authTime = typeof payload.authTime === "number" ? payload.authTime : 0
    return { id, email, role: role as Role, authTime }
  } catch {
    return null
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  }
}
