"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Loader2, RotateCcw } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { allowAnotherAttemptAction } from "@/server/actions/assignments"

/** Keeps the current attempt in the history and lets the student upload the next one. */
export function AllowAttemptButton({ submissionId, nextAttempt }: { submissionId: string; nextAttempt: number }) {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()

  const onClick = () => {
    if (!window.confirm(`Request a resubmission (attempt ${nextAttempt})? The current attempt and its grade stay in the history.`)) {
      return
    }
    startTransition(async () => {
      const result = await allowAnotherAttemptAction(submissionId)
      if (result.status === "error") toast.error(result.message)
      if (result.status === "success") {
        toast.success(result.message)
        router.refresh()
      }
    })
  }

  return (
    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onClick}>
      {pending ? <Loader2 className="animate-spin" /> : <RotateCcw />}
      Request resubmission
    </Button>
  )
}
