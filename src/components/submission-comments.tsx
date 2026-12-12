"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ChevronRight, Loader2, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  addSubmissionCommentAction,
  deleteSubmissionCommentAction,
} from "@/server/actions/assignments"

export type SubmissionCommentItem = {
  id: string
  body: string
  createdAt: string
  authorId: string
  authorName: string
  authorInitials: string
  /** The author is an instructor/admin rather than the student. */
  staff: boolean
}

/** Moodle-style "Comments (n)" thread on a submission, shared by the student and graders. */
export function SubmissionComments({
  submissionId,
  comments,
  currentUserId,
  canModerate = false,
  defaultOpen = false,
}: {
  submissionId: string
  comments: SubmissionCommentItem[]
  currentUserId: string
  /** Graders may delete any comment; others only their own. */
  canModerate?: boolean
  defaultOpen?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(defaultOpen)
  const [draft, setDraft] = React.useState("")
  const [pending, startTransition] = React.useTransition()
  const [deleting, setDeleting] = React.useState<string | null>(null)

  const save = () => {
    startTransition(async () => {
      const result = await addSubmissionCommentAction(submissionId, draft)
      if (result.status === "error") {
        toast.error(result.message)
        return
      }
      setDraft("")
      router.refresh()
    })
  }

  const remove = (id: string) => {
    setDeleting(id)
    startTransition(async () => {
      const result = await deleteSubmissionCommentAction(id)
      setDeleting(null)
      if (result.status === "error") toast.error(result.message)
      else router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} />
        Comments ({comments.length})
      </button>

      {open ? (
        <div className="space-y-3">
          {comments.length > 0 ? (
            <ul className="space-y-3">
              {comments.map((comment) => (
                <li key={comment.id} className="flex gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                    {comment.authorInitials}
                  </span>
                  <div className="min-w-0 flex-1 rounded-lg border bg-muted/30 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{comment.authorName}</span>
                      {comment.staff ? (
                        <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                          Instructor
                        </Badge>
                      ) : null}
                      <span>
                        {formatDate(comment.createdAt, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </span>
                      {canModerate || comment.authorId === currentUserId ? (
                        <button
                          type="button"
                          onClick={() => remove(comment.id)}
                          disabled={pending}
                          className="ms-auto text-muted-foreground hover:text-destructive"
                          aria-label="Delete comment"
                        >
                          {deleting === comment.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="size-3.5" />
                          )}
                        </button>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm whitespace-pre-line break-words">{comment.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No comments yet.</p>
          )}

          <div className="space-y-2">
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={2}
              maxLength={4000}
              placeholder="Add a comment…"
              aria-label="Add a comment"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending || !draft}
                onClick={() => setDraft("")}
              >
                Cancel
              </Button>
              <Button type="button" size="sm" disabled={pending || !draft.trim()} onClick={save}>
                {pending && !deleting ? <Loader2 className="animate-spin" /> : null}
                Save comment
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
