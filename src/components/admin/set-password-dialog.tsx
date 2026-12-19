"use client"

import * as React from "react"
import { Loader2, RefreshCw } from "lucide-react"

import { FormError } from "@/components/form-error"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useActionForm } from "@/hooks/use-action-form"
import { adminSetUserPasswordAction } from "@/server/actions/users"

const PASSWORD_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*"

function generatePassword() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let password = ""
  for (const byte of bytes) password += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length]
  return password
}

export function SetPasswordDialog({
  userId,
  userLabel,
  trigger,
}: {
  userId: string
  userLabel: string
  trigger: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [newPassword, setNewPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const { state, pending, onSubmit } = useActionForm(adminSetUserPasswordAction, {
    onSuccess: () => setOpen(false),
  })

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setNewPassword("")
      setConfirmPassword("")
    }
  }

  const fillGenerated = () => {
    const password = generatePassword()
    setNewPassword(password)
    setConfirmPassword(password)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            Set a new password for {userLabel}. They will be signed out of all devices and
            notified by email.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <input type="hidden" name="userId" value={userId} />
          <FormError state={state} />

          <div className="space-y-2">
            <Label htmlFor={`admin-current-${userId}`}>Your administrator password</Label>
            <Input
              id={`admin-current-${userId}`}
              name="adminPassword"
              type="password"
              autoComplete="current-password"
              required
            />
            {state.status === "error" && state.fieldErrors?.adminPassword ? (
              <p className="text-sm text-destructive">{state.fieldErrors.adminPassword[0]}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`admin-new-${userId}`}>New password</Label>
              <Button type="button" variant="ghost" size="sm" onClick={fillGenerated}>
                <RefreshCw />
                Generate
              </Button>
            </div>
            <Input
              id={`admin-new-${userId}`}
              name="newPassword"
              type="text"
              autoComplete="off"
              minLength={8}
              maxLength={100}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
            {state.status === "error" && state.fieldErrors?.newPassword ? (
              <p className="text-sm text-destructive">{state.fieldErrors.newPassword[0]}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor={`admin-confirm-${userId}`}>Confirm new password</Label>
            <Input
              id={`admin-confirm-${userId}`}
              name="confirmPassword"
              type="text"
              autoComplete="off"
              minLength={8}
              maxLength={100}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
            {state.status === "error" && state.fieldErrors?.confirmPassword ? (
              <p className="text-sm text-destructive">{state.fieldErrors.confirmPassword[0]}</p>
            ) : null}
          </div>

          <p className="text-xs text-muted-foreground">
            Share the new password with the user through a secure channel. University staff
            should never send passwords by email or public chat.
          </p>

          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              Set password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
