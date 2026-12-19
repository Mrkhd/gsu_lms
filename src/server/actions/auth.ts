"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { eq, sql } from "drizzle-orm"

import { getDb } from "@/db/client"
import { profiles, users } from "@/db/schema"
import type { Role } from "@/db/types"
import { hashPassword, verifyPassword } from "@/lib/auth/password"
import {
  consumeResetToken,
  findResetToken,
  issuePasswordResetToken,
  revokePasswordResetTokens,
} from "@/lib/auth/password-reset"
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session"
import { requireActionUser } from "@/lib/auth/server"
import { sendPasswordChangedEmail, sendPasswordResetEmail } from "@/lib/email"
import { clientIp, consume, hit, isAllowed, LIMITS, reset } from "@/lib/rate-limit"
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  profileSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validations"
import {
  failure,
  formDataToObject,
  fromZodError,
  success,
  toActionError,
  type ActionState,
} from "@/lib/action-utils"

function roleHome(role: Role): string {
  if (role === "ADMIN") return "/admin"
  if (role === "INSTRUCTOR") return "/instructor"
  return "/dashboard"
}

/** A real bcrypt hash of a random string, used to equalise timing for unknown emails. */
let dummyHash: Promise<string> | null = null
function getDummyHash() {
  dummyHash ??= hashPassword(crypto.randomUUID())
  return dummyHash
}

export async function registerAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const parsed = registerSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { firstName, lastName, email, phone, password } = parsed.data
  if (!consume(`register:${await clientIp()}`, LIMITS.register)) {
    return failure("Too many sign-up attempts from your network. Please try again later.")
  }

  let role: Role = "STUDENT"
  try {
    const db = getDb()
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1)
    if (existing) {
      return failure("An account with that email already exists.", {
        email: ["Email already registered"],
      })
    }
    const passwordHash = await hashPassword(password)
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash, role: "STUDENT" })
      .returning()
    await db
      .insert(profiles)
      .values({ userId: user.id, firstName, lastName, phone: phone || null })
    role = user.role
    const token = await createSessionToken({
      id: user.id,
      email: user.email,
      role: user.role,
      sessionVersion: user.sessionVersion,
    })
    const store = await cookies()
    store.set(SESSION_COOKIE, token, sessionCookieOptions())
  } catch (error) {
    return toActionError(error)
  }
  redirect(roleHome(role))
}

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { email, password } = parsed.data

  // Brute-force protection: failed attempts are counted per account+IP and per IP.
  const ip = await clientIp()
  const accountKey = `login:${email}:${ip}`
  const ipKey = `login-ip:${ip}`
  if (!isAllowed(accountKey, LIMITS.loginPerAccount) || !isAllowed(ipKey, LIMITS.loginPerIp)) {
    return failure("Too many failed sign-in attempts. Please wait 15 minutes and try again.")
  }
  const recordFailure = () => {
    hit(accountKey, LIMITS.loginPerAccount)
    hit(ipKey, LIMITS.loginPerIp)
    return failure("Invalid email or password.")
  }

  let role: Role = "STUDENT"
  try {
    const db = getDb()
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1)
    if (!user) {
      // Hash anyway so response time doesn't reveal whether the email has an account.
      await verifyPassword(password, await getDummyHash())
      return recordFailure()
    }
    const valid = await verifyPassword(password, user.passwordHash)
    if (!valid) return recordFailure()
    reset(accountKey)
    if (user.status === "SUSPENDED") {
      return failure("This account has been suspended. Contact support for help.")
    }
    role = user.role
    const token = await createSessionToken({
      id: user.id,
      email: user.email,
      role: user.role,
      sessionVersion: user.sessionVersion,
    })
    const store = await cookies()
    store.set(SESSION_COOKIE, token, sessionCookieOptions())
  } catch (error) {
    return toActionError(error)
  }
  redirect(roleHome(role))
}

export async function logoutAction(): Promise<void> {
  const store = await cookies()
  store.delete(SESSION_COOKIE)
  redirect("/")
}

const GENERIC_RESET_RESPONSE =
  "If an account exists for that email, we've sent a password reset link. Please check your inbox and spam folder."

export async function forgotPasswordAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const parsed = forgotPasswordSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { email } = parsed.data

  // Limits apply to every address (existing account or not) so responses don't reveal accounts
  // and the endpoint can't be used to flood an inbox.
  const ip = await clientIp()
  const emailKey = `forgot-email:${email}`
  const ipKey = `forgot-ip:${ip}`
  if (
    !isAllowed(emailKey, LIMITS.passwordResetRequestPerEmail) ||
    !isAllowed(ipKey, LIMITS.passwordResetRequestPerIp)
  ) {
    return failure("Too many password reset requests. Please try again later.")
  }
  hit(emailKey, LIMITS.passwordResetRequestPerEmail)
  hit(ipKey, LIMITS.passwordResetRequestPerIp)

  try {
    const db = getDb()
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
        firstName: profiles.firstName,
      })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.email, email))
      .limit(1)

    if (user && user.status !== "SUSPENDED") {
      const token = await issuePasswordResetToken(user.id)
      // Fire-and-forget so response timing doesn't reveal whether the account exists.
      void sendPasswordResetEmail({
        to: user.email,
        name: user.firstName ?? user.email,
        token,
      }).catch((error) => console.error("[auth] password reset email failed", error))
    }
  } catch (error) {
    // Still return the generic message to avoid leaking whether the account exists.
    console.error("[auth] password reset request failed", error)
  }

  return success(GENERIC_RESET_RESPONSE)
}

export async function resetPasswordAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const parsed = resetPasswordSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { token, password } = parsed.data
  const invalidMessage = "This reset link is invalid or has expired. Please request a new one."

  if (!consume(`reset-submit:${await clientIp()}`, LIMITS.passwordResetSubmitPerIp)) {
    return failure("Too many attempts. Please wait a moment and try again.")
  }

  try {
    const db = getDb()
    const tokenInfo = await findResetToken(token)
    if (!tokenInfo) return failure(invalidMessage)

    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
        firstName: profiles.firstName,
      })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.id, tokenInfo.userId))
      .limit(1)
    if (!user || user.status === "SUSPENDED") {
      await revokePasswordResetTokens(tokenInfo.userId)
      return failure(invalidMessage)
    }

    const passwordHash = await hashPassword(password)
    // Atomic single-use: only the request that deletes the token can proceed.
    const consumedUserId = await consumeResetToken(token)
    if (!consumedUserId || consumedUserId !== user.id) return failure(invalidMessage)

    const now = new Date()
    await db
      .update(users)
      .set({
        passwordHash,
        passwordChangedAt: now,
        // Sign out every existing session.
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(users.id, user.id))
    await revokePasswordResetTokens(user.id)

    // Sign out any browser that was already logged into this account on this device.
    const store = await cookies()
    store.delete(SESSION_COOKIE)

    await sendPasswordChangedEmail({ to: user.email, name: user.firstName ?? user.email })
    return success("Your password has been reset. You can now sign in with your new password.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function changePasswordAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const sessionUser = await requireActionUser()
  const parsed = changePasswordSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { currentPassword, newPassword } = parsed.data
  if (currentPassword === newPassword) {
    return failure("Choose a password that is different from your current one.", {
      newPassword: ["Choose a different password"],
    })
  }

  try {
    const db = getDb()
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        passwordHash: users.passwordHash,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, sessionUser.id))
      .limit(1)
    if (!user) return failure("Account not found.")

    const attemptsKey = `change-password:${user.id}`
    if (!isAllowed(attemptsKey, LIMITS.changePassword)) {
      return failure("Too many incorrect attempts. Please wait 15 minutes and try again.")
    }
    const valid = await verifyPassword(currentPassword, user.passwordHash)
    if (!valid) {
      hit(attemptsKey, LIMITS.changePassword)
      return failure("Your current password is incorrect.", {
        currentPassword: ["Incorrect password"],
      })
    }

    const passwordHash = await hashPassword(newPassword)
    const now = new Date()
    // Bumping the version signs out every other device; this one gets a fresh token.
    const sessionVersion = user.sessionVersion + 1
    await db
      .update(users)
      .set({ passwordHash, passwordChangedAt: now, sessionVersion, updatedAt: now })
      .where(eq(users.id, user.id))
    await revokePasswordResetTokens(user.id)
    reset(attemptsKey)

    const token = await createSessionToken({
      id: user.id,
      email: user.email,
      role: user.role,
      sessionVersion,
    })
    const store = await cookies()
    store.set(SESSION_COOKIE, token, sessionCookieOptions())

    await sendPasswordChangedEmail({
      to: user.email,
      name: sessionUser.firstName ?? user.email,
    })

    return success("Your password has been changed. Other devices have been signed out.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function updateProfileAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const user = await requireActionUser()
  const parsed = profileSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { firstName, lastName, phone, headline, bio, avatarUrl } = parsed.data

  try {
    const db = getDb()
    const values = {
      userId: user.id,
      firstName: firstName || null,
      lastName: lastName || null,
      phone: phone || null,
      headline: headline || null,
      bio: bio || null,
      avatarUrl: avatarUrl || null,
    }
    await db
      .insert(profiles)
      .values(values)
      .onConflictDoUpdate({ target: profiles.userId, set: { ...values, updatedAt: new Date() } })
  } catch (error) {
    return toActionError(error)
  }

  revalidatePath("/dashboard/profile")
  revalidatePath("/dashboard")
  return success("Profile updated.")
}
