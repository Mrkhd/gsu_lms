"use client"

import * as React from "react"
import { Loader2 } from "lucide-react"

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
import { adminUpdateUserDetailsAction } from "@/server/actions/users"

export type UserDetailsDefaults = {
  firstName: string
  lastName: string
  email: string
  phone: string
}

export function EditUserDialog({
  userId,
  userLabel,
  defaults,
  trigger,
}: {
  userId: string
  userLabel: string
  defaults: UserDetailsDefaults
  trigger: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const { state, pending, onSubmit } = useActionForm(adminUpdateUserDetailsAction, {
    onSuccess: () => setOpen(false),
  })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit details</DialogTitle>
          <DialogDescription>
            Update the name, email and phone number for {userLabel}.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <input type="hidden" name="userId" value={userId} />
          <FormError state={state} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`edit-first-${userId}`}>First name</Label>
              <Input
                id={`edit-first-${userId}`}
                name="firstName"
                defaultValue={defaults.firstName}
                autoComplete="off"
                required
              />
              {state.status === "error" && state.fieldErrors?.firstName ? (
                <p className="text-sm text-destructive">{state.fieldErrors.firstName[0]}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor={`edit-last-${userId}`}>Last name</Label>
              <Input
                id={`edit-last-${userId}`}
                name="lastName"
                defaultValue={defaults.lastName}
                autoComplete="off"
                required
              />
              {state.status === "error" && state.fieldErrors?.lastName ? (
                <p className="text-sm text-destructive">{state.fieldErrors.lastName[0]}</p>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor={`edit-email-${userId}`}>Email</Label>
            <Input
              id={`edit-email-${userId}`}
              name="email"
              type="email"
              defaultValue={defaults.email}
              autoComplete="off"
              required
            />
            {state.status === "error" && state.fieldErrors?.email ? (
              <p className="text-sm text-destructive">{state.fieldErrors.email[0]}</p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Changing the email changes the address the user signs in with.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor={`edit-phone-${userId}`}>Phone number</Label>
            <Input
              id={`edit-phone-${userId}`}
              name="phone"
              type="tel"
              defaultValue={defaults.phone}
              autoComplete="off"
              placeholder="+252 61 234 5678"
            />
            {state.status === "error" && state.fieldErrors?.phone ? (
              <p className="text-sm text-destructive">{state.fieldErrors.phone[0]}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
