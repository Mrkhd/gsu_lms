import { headers } from "next/headers"

/**
 * Small in-memory fixed-window rate limiter. The app runs as a single Node process
 * (systemd on one VPS), so process memory is shared by every request; counters reset
 * on restart, which is acceptable for brute-force and spam protection.
 */
type Bucket = { count: number; resetAt: number }

const buckets = new Map<string, Bucket>()
let lastSweep = Date.now()

function sweep(now: number) {
  if (now - lastSweep < 60_000) return
  lastSweep = now
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

export type Limit = { max: number; windowMs: number }

/** True while `key` is under its limit; does not count anything. */
export function isAllowed(key: string, limit: Limit): boolean {
  const now = Date.now()
  sweep(now)
  const bucket = buckets.get(key)
  return !bucket || bucket.resetAt <= now || bucket.count < limit.max
}

/** Records one hit against `key`. */
export function hit(key: string, limit: Limit) {
  const now = Date.now()
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + limit.windowMs })
  } else {
    bucket.count += 1
  }
}

/** Checks and counts in one step; returns false once the limit is reached. */
export function consume(key: string, limit: Limit): boolean {
  if (!isAllowed(key, limit)) return false
  hit(key, limit)
  return true
}

export function reset(key: string) {
  buckets.delete(key)
}

/**
 * The client's IP as seen by nginx. X-Real-IP is set by nginx itself; otherwise the
 * rightmost X-Forwarded-For entry is the one nginx appended (leftmost ones are
 * client-supplied and spoofable).
 */
export async function clientIp(): Promise<string> {
  const store = await headers()
  const real = store.get("x-real-ip")?.trim()
  if (real) return real
  const forwarded = store.get("x-forwarded-for")
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean)
    if (parts.length) return parts[parts.length - 1]
  }
  return "unknown"
}

export const LIMITS = {
  /** Failed logins for one email from one IP. */
  loginPerAccount: { max: 5, windowMs: 15 * 60_000 },
  /** Failed logins from one IP across all emails (credential stuffing). */
  loginPerIp: { max: 30, windowMs: 15 * 60_000 },
  register: { max: 5, windowMs: 60 * 60_000 },
  publicForm: { max: 10, windowMs: 10 * 60_000 },
  /** Password reset emails requested for one address. */
  passwordResetRequestPerEmail: { max: 3, windowMs: 15 * 60_000 },
  /** Password reset emails requested from one IP across all addresses. */
  passwordResetRequestPerIp: { max: 10, windowMs: 60 * 60_000 },
  /** Password reset form submissions from one IP. */
  passwordResetSubmitPerIp: { max: 10, windowMs: 15 * 60_000 },
  /** Wrong current password on the change-password form. */
  changePassword: { max: 5, windowMs: 15 * 60_000 },
  /** Password changes performed by an administrator. */
  adminPasswordChange: { max: 30, windowMs: 60 * 60_000 },
  /** Wrong administrator password when confirming a sensitive admin action. */
  adminReauth: { max: 5, windowMs: 15 * 60_000 },
} satisfies Record<string, Limit>
