"use server"

import { cookies } from "next/headers"
import { revalidatePath } from "next/cache"
import { and, eq, ne, sql } from "drizzle-orm"

import { getDb } from "@/db/client"
import { profiles, users } from "@/db/schema"
import type { Role, UserStatus } from "@/db/types"
import { requireActionRole } from "@/lib/auth/server"
import { hashPassword, verifyPassword } from "@/lib/auth/password"
import { revokePasswordResetTokens } from "@/lib/auth/password-reset"
import { consume, hit, isAllowed, LIMITS, reset } from "@/lib/rate-limit"
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session"
import { sendPasswordChangedEmail, sendWelcomeEmail } from "@/lib/email"
import {
  adminSetPasswordSchema,
  adminUpdateUserDetailsSchema,
  createUserSchema,
} from "@/lib/validations"
import {
  failure,
  formDataToObject,
  fromZodError,
  success,
  toActionError,
  type ActionState,
} from "@/lib/action-utils"

function refreshUsers() {
  revalidatePath("/admin/students")
  revalidatePath("/admin/instructors")
  revalidatePath("/admin")
}

export async function createUserAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const admin = await requireActionRole("ADMIN")
  const parsed = createUserSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { firstName, lastName, email, phone, password, role } = parsed.data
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
    const [user] = await db.insert(users).values({ email, passwordHash, role }).returning()
    await db
      .insert(profiles)
      .values({ userId: user.id, firstName, lastName, phone: phone || null })

    await sendWelcomeEmail({
      to: email,
      name: [firstName, lastName].filter(Boolean).join(" "),
      password,
      replyTo: admin.email,
    })

    refreshUsers()
    return success("User created and welcome email sent.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function updateUserRoleAction(userId: string, role: Role): Promise<ActionState> {
  const admin = await requireActionRole("ADMIN")
  if (admin.id === userId) return failure("You cannot change your own role.")
  try {
    const db = getDb()
    await db.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, userId))
    refreshUsers()
    return success("Role updated.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function updateUserStatusAction(
  userId: string,
  status: UserStatus
): Promise<ActionState> {
  const admin = await requireActionRole("ADMIN")
  if (admin.id === userId) return failure("You cannot change your own status.")
  try {
    const db = getDb()
    // Suspending also revokes existing sessions, so reactivation doesn't revive old logins.
    await db
      .update(users)
      .set({
        status,
        ...(status === "SUSPENDED" ? { sessionVersion: sql`${users.sessionVersion} + 1` } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
    refreshUsers()
    return success(status === "SUSPENDED" ? "User suspended." : "User activated.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function adminUpdateUserDetailsAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireActionRole("ADMIN")
  const parsed = adminUpdateUserDetailsSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { userId, firstName, lastName, email, phone } = parsed.data

  try {
    const db = getDb()
    const [target] = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
    if (!target) return failure("User not found.")

    if (email !== target.email) {
      const [conflict] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), ne(users.id, userId)))
        .limit(1)
      if (conflict) {
        return failure("An account with that email already exists.", {
          email: ["Email already registered"],
        })
      }
    }

    const now = new Date()
    await db.update(users).set({ email, updatedAt: now }).where(eq(users.id, userId))

    const profileValues = {
      userId,
      firstName,
      lastName,
      phone: phone || null,
    }
    await db
      .insert(profiles)
      .values(profileValues)
      .onConflictDoUpdate({
        target: profiles.userId,
        set: {
          firstName,
          lastName,
          phone: phone || null,
          updatedAt: now,
        },
      })

    refreshUsers()
    revalidatePath(`/admin/students/${userId}`)
    revalidatePath("/dashboard/profile")
    return success("User details updated.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function adminSetUserPasswordAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const admin = await requireActionRole("ADMIN")
  const parsed = adminSetPasswordSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  const { userId, adminPassword, newPassword } = parsed.data

  const failKey = `admin-reauth:${admin.id}`
  try {
    if (!isAllowed(failKey, LIMITS.adminReauth)) {
      return failure(
        "Too many incorrect administrator password attempts. Please wait 15 minutes and try again."
      )
    }
    if (!consume(`admin-set-password:${admin.id}`, LIMITS.adminPasswordChange)) {
      return failure("Too many password changes. Please try again later.")
    }

    const db = getDb()
    const [adminRow] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, admin.id))
      .limit(1)
    if (!adminRow) return failure("Account not found.")

    // Re-authenticate the administrator before a sensitive account change.
    const adminValid = await verifyPassword(adminPassword, adminRow.passwordHash)
    if (!adminValid) {
      hit(failKey, LIMITS.adminReauth)
      return failure("Your administrator password is incorrect.", {
        adminPassword: ["Incorrect administrator password"],
      })
    }
    reset(failKey)

    const [target] = await db
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        firstName: profiles.firstName,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1)
    if (!target) return failure("User not found.")
    if (target.id === admin.id && newPassword === adminPassword) {
      return failure("Choose a password that is different from your current one.", {
        newPassword: ["Choose a different password"],
      })
    }

    const passwordHash = await hashPassword(newPassword)
    const now = new Date()
    const sessionVersion = target.sessionVersion + 1
    await db
      .update(users)
      .set({ passwordHash, passwordChangedAt: now, sessionVersion, updatedAt: now })
      .where(eq(users.id, target.id))
    await revokePasswordResetTokens(target.id)

    if (target.id === admin.id) {
      // Keep this administrator signed in on this device with a fresh token.
      const token = await createSessionToken({
        id: admin.id,
        email: admin.email,
        role: admin.role,
        sessionVersion,
      })
      const store = await cookies()
      store.set(SESSION_COOKIE, token, sessionCookieOptions())
    }

    await sendPasswordChangedEmail({
      to: target.email,
      name: target.firstName ?? target.email,
      byAdmin: target.id !== admin.id,
    })

    refreshUsers()
    revalidatePath(`/admin/students/${target.id}`)
    if (target.id === admin.id) return success("Your password has been updated.")
    const label = target.firstName ? `${target.firstName} (${target.email})` : target.email
    return success(`Password updated for ${label}. Their existing sessions have been signed out.`)
  } catch (error) {
    return toActionError(error)
  }
}

export async function deleteUserAction(userId: string): Promise<ActionState> {
  const admin = await requireActionRole("ADMIN")
  if (admin.id === userId) return failure("You cannot delete your own account.")
  try {
    const db = getDb()
    await db.delete(users).where(eq(users.id, userId))
    refreshUsers()
    return success("User deleted.")
  } catch (error) {
    return toActionError(error)
  }
}
