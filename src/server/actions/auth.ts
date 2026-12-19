"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { eq } from "drizzle-orm"

import { getDb } from "@/db/client"
import { profiles, users } from "@/db/schema"
import type { Role } from "@/db/types"
import { hashPassword, verifyPassword } from "@/lib/auth/password"
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session"
import { requireActionUser } from "@/lib/auth/server"
import { clientIp, consume, hit, isAllowed, LIMITS, reset } from "@/lib/rate-limit"
import {
  changePasswordSchema,
  loginSchema,
  profileSchema,
  registerSchema,
} from "@/lib/validations"
import {
  failure,
  formDataToObject,
  fromZodError,
  success,
  toActionError,
  type ActionState,
} from "@/lib/action-utils"

/** A real bcrypt hash of a random string, used to equalise timing for unknown emails. */
let dummyHash: Promise<string> | null = null
function getDummyHash() {
  dummyHash ??= hashPassword(crypto.randomUUID())
  return dummyHash
}

function roleHome(role: Role): string {
  if (role === "ADMIN") return "/admin"
  if (role === "INSTRUCTOR") return "/instructor"
  return "/dashboard"
}

export async function registerAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const parsed = registerSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { firstName, lastName, email, password } = parsed.data
  if (!consume(`register:${await clientIp()}`, LIMITS.register)) {
    return failure("Too many sign-ups from your network. Please try again later.")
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
    await db.insert(profiles).values({ userId: user.id, firstName, lastName })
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
  const accountKey = `login:${email.toLowerCase()}:${ip}`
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

export async function changePasswordAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const sessionUser = await requireActionUser()
  const parsed = changePasswordSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { currentPassword, newPassword } = parsed.data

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
    // Bumping the version signs out every other device; this one gets a fresh token.
    const sessionVersion = user.sessionVersion + 1
    await db
      .update(users)
      .set({ passwordHash, sessionVersion, updatedAt: new Date() })
      .where(eq(users.id, user.id))
    reset(attemptsKey)
    const token = await createSessionToken({
      id: user.id,
      email: user.email,
      role: user.role,
      sessionVersion,
    })
    const store = await cookies()
    store.set(SESSION_COOKIE, token, sessionCookieOptions())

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
  const { firstName, lastName, headline, bio, avatarUrl } = parsed.data

  try {
    const db = getDb()
    const values = {
      userId: user.id,
      firstName: firstName || null,
      lastName: lastName || null,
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
