import { SignJWT, jwtVerify } from "jose"

import type { Role } from "@/db/types"
import { DEV_SESSION_SECRET, env } from "@/lib/env"

export const SESSION_COOKIE = "lms_session"
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days

let cachedKey: Uint8Array | null = null

/**
 * The signing key. In production a real SESSION_SECRET is mandatory: with the public
 * development fallback anyone could forge a login for any account, so we fail closed.
 * Checked on first use (not at import) so `next build` works without runtime secrets.
 */
function secretKey(): Uint8Array {
  if (cachedKey) return cachedKey
  const secret = env.SESSION_SECRET
  // Both the built-in fallback and the .env.example placeholder are public.
  const publicSecrets = [DEV_SESSION_SECRET, "change-me-to-a-long-random-string-at-least-32-chars"]
  if (env.NODE_ENV === "production" && publicSecrets.includes(secret)) {
    const message = "SESSION_SECRET is missing or a public placeholder: refusing to sign or accept logins in production."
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
  /** Must match users.session_version; tokens from before the column existed count as 0. */
  sessionVersion: number
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({ email: user.email, role: user.role, sv: user.sessionVersion })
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
export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] })
    const id = payload.sub
    const email = payload.email
    const role = payload.role
    if (typeof id !== "string" || typeof email !== "string" || typeof role !== "string") {
      return null
    }
    const sv = typeof payload.sv === "number" ? payload.sv : 0
    return { id, email, role: role as Role, sessionVersion: sv }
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
