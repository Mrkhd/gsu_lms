import { z } from "zod"

/**
 * bcrypt only hashes the first 72 bytes of a password, so longer inputs would
 * silently share a prefix. New passwords must fit in 72 bytes.
 */
export const newPasswordField = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(100, "Password is too long")
  .refine((value) => new TextEncoder().encode(value).length <= 72, {
    message: "Password must be 72 bytes or fewer",
  })

/** Optional phone number; when provided it may only contain digits and common formatting. */
export const phoneField = z
  .string()
  .trim()
  .max(30, "Phone number is too long")
  .refine((value) => value === "" || /^\+?[0-9()\-.\s]{6,}$/.test(value), {
    message: "Enter a valid phone number",
  })
  .optional()

export const registerSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(80),
  lastName: z.string().trim().min(1, "Last name is required").max(80),
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  phone: phoneField,
  password: newPasswordField,
})

export const loginSchema = z.object({
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  password: z.string().min(1, "Password is required"),
})

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: newPasswordField,
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })

export const forgotPasswordSchema = z.object({
  email: z.email("Enter a valid email address").trim().toLowerCase(),
})

export const resetPasswordSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(1, "This reset link is invalid.")
      .max(200, "This reset link is invalid."),
    password: newPasswordField,
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })

export const profileSchema = z.object({
  firstName: z.string().trim().max(80).optional().or(z.literal("")),
  lastName: z.string().trim().max(80).optional().or(z.literal("")),
  phone: phoneField,
  headline: z.string().trim().max(140).optional().or(z.literal("")),
  bio: z.string().trim().max(2000).optional().or(z.literal("")),
  avatarUrl: z.string().trim().url("Enter a valid URL").optional().or(z.literal("")),
})

export type RegisterInput = z.infer<typeof registerSchema>
export type LoginInput = z.infer<typeof loginSchema>
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>
export type ProfileInput = z.infer<typeof profileSchema>
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>
