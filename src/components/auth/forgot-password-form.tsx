"use client"

import Link from "next/link"
import { useActionState } from "react"

import { FormError } from "@/components/form-error"
import { SubmitButton } from "@/components/submit-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { idleState } from "@/lib/action-utils"
import { forgotPasswordAction } from "@/server/actions/auth"

export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, idleState)

  if (state.status === "success") {
    return (
      <div className="space-y-4">
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
          {state.message}
        </p>
        <p className="text-sm text-muted-foreground">
          The link expires in 30 minutes and can only be used once. If it doesn&apos;t arrive,
          check your spam folder or try again in 15 minutes.
        </p>
        <Button asChild variant="outline" className="w-full">
          <Link href="/login">Back to sign in</Link>
        </Button>
      </div>
    )
  }

  return (
    <form action={action} className="space-y-4">
      <FormError state={state} />
      <div className="space-y-2">
        <Label htmlFor="forgot-email">Email</Label>
        <Input id="forgot-email" name="email" type="email" autoComplete="email" required />
        {state.status === "error" && state.fieldErrors?.email ? (
          <p className="text-sm text-destructive">{state.fieldErrors.email[0]}</p>
        ) : null}
      </div>
      <SubmitButton className="w-full" size="lg" pendingText="Sending link…">
        Send reset link
      </SubmitButton>
      <p className="text-center text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  )
}
