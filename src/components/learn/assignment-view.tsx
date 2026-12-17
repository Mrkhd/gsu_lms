"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CalendarClock, CalendarDays, ClipboardList, FileText, Loader2, Lock, Upload } from "lucide-react"
import { toast } from "sonner"

import { SubmissionComments, type SubmissionCommentItem } from "@/components/submission-comments"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { idleState } from "@/lib/action-utils"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import { submitAssignmentAction } from "@/server/actions/assignments"

export type AssignmentViewData = {
  id: string
  title: string
  description: string | null
  maxPoints: number
  openedAt: string | null
  dueAt: string | null
  rubric: { id: string; label: string; points: number }[]
  /** Why the student can't open it yet; null when available. */
  lock: { message: string } | null
  submission: {
    id: string
    /** Current attempt number. */
    attempt: number
    /** REOPENED: another attempt was allowed and hasn't been uploaded yet. */
    status: "SUBMITTED" | "GRADED" | "REOPENED"
    fileName: string
    submittedAt: string
    graded: boolean
    grade: number | null
    feedback: string | null
    gradedAt: string | null
    rubricScores: Record<string, number> | null
  } | null
  grader: { name: string; initials: string } | null
  comments: SubmissionCommentItem[]
  previousAttempts: {
    attempt: number
    fileName: string
    submittedAt: string
    grade: number | null
    feedback: string | null
    gradedAt: string | null
    graderName: string | null
  }[]
}

const DATE_TIME: Intl.DateTimeFormatOptions = {
  weekday: "long",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
}

/** "2 days 4 hours", "3 hours 12 mins", "5 mins". */
function formatSpan(ms: number) {
  const mins = Math.max(1, Math.round(Math.abs(ms) / 60000))
  const days = Math.floor(mins / 1440)
  const hours = Math.floor((mins % 1440) / 60)
  const rest = mins % 60
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`
  if (days > 0) return hours ? `${part(days, "day")} ${part(hours, "hour")}` : part(days, "day")
  if (hours > 0) return rest ? `${part(hours, "hour")} ${part(rest, "min")}` : part(hours, "hour")
  return part(rest, "min")
}

function timeStatus(data: AssignmentViewData, now: number) {
  if (!data.dueAt) return { text: "No due date", tone: "neutral" as const }
  const due = new Date(data.dueAt).getTime()
  if (data.submission && data.submission.status !== "REOPENED") {
    const diff = due - new Date(data.submission.submittedAt).getTime()
    return diff >= 0
      ? { text: `Submitted ${formatSpan(diff)} early`, tone: "good" as const }
      : { text: `Submitted ${formatSpan(diff)} late`, tone: "bad" as const }
  }
  const diff = due - now
  return diff >= 0
    ? { text: `${formatSpan(diff)} remaining`, tone: "neutral" as const }
    : { text: `Overdue by ${formatSpan(diff)}`, tone: "bad" as const }
}

const TONES = {
  neutral: "",
  good: "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  bad: "bg-destructive/10 text-destructive",
}

function Row({
  label,
  children,
  tone = "neutral",
}: {
  label: string
  children: React.ReactNode
  tone?: keyof typeof TONES
}) {
  return (
    <div className="grid border-b last:border-b-0 sm:grid-cols-[12rem_1fr]">
      <dt className="bg-muted/40 px-4 py-3 text-sm font-medium">{label}</dt>
      <dd className={cn("px-4 py-3 text-sm", TONES[tone])}>{children}</dd>
    </div>
  )
}

function UploadButton({
  assignmentId,
  replace,
  label,
}: {
  assignmentId: string
  replace: boolean
  label?: string
}) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()

  const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.set("assignmentId", assignmentId)
    formData.set("file", file)
    startTransition(async () => {
      const result = await submitAssignmentAction(idleState, formData)
      if (result.status === "error") toast.error(result.message)
      if (result.status === "success") {
        toast.success(result.message)
        router.refresh()
      }
      if (inputRef.current) inputRef.current.value = ""
    })
  }

  return (
    <>
      <input ref={inputRef} type="file" accept=".pdf,application/pdf" hidden onChange={onChange} />
      <Button
        type="button"
        variant={replace ? "outline" : "default"}
        disabled={pending}
        onClick={() => inputRef.current?.click()}
      >
        {pending ? <Loader2 className="animate-spin" /> : <Upload />}
        {pending
          ? "Uploading…"
          : label ?? (replace ? "Replace submission" : "Add submission")}
      </Button>
    </>
  )
}

export function AssignmentView({
  data,
  now,
  currentUserId,
  preview = false,
}: {
  data: AssignmentViewData
  now: number
  currentUserId: string
  preview?: boolean
}) {
  const submission = data.submission
  const graded = Boolean(submission?.graded)
  const reopened = submission?.status === "REOPENED"
  // The uploaded file for the current attempt (none while a new attempt is open).
  const current = submission && !reopened ? submission : null
  const lastAttempt =
    data.previousAttempts.length > 0
      ? data.previousAttempts[data.previousAttempts.length - 1]
      : null
  const time = timeStatus(data, now)
  const percent =
    graded && submission?.grade !== null && submission?.grade !== undefined && data.maxPoints > 0
      ? Math.round((submission.grade / data.maxPoints) * 100)
      : null

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Badge variant="outline">
          <ClipboardList />
          assignment
        </Badge>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{data.title}</h1>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          {data.openedAt ? (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-4" />
              <span className="font-medium text-foreground">Opened:</span>
              {formatDate(data.openedAt, DATE_TIME)}
            </span>
          ) : null}
          {data.dueAt ? (
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="size-4" />
              <span className="font-medium text-foreground">Due:</span>
              {formatDate(data.dueAt, DATE_TIME)}
            </span>
          ) : null}
          <span>{data.maxPoints} points</span>
        </div>
      </div>

      {data.lock ? (
        <div className="flex items-start gap-3 rounded-xl border bg-muted/40 p-4 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">{data.lock.message}</p>
        </div>
      ) : (
        <>
          <div className="space-y-4 rounded-xl border bg-card p-5">
            <div className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
              {data.description || "No instructions were added for this assignment."}
            </div>
            {data.rubric.length > 0 ? (
              <div className="rounded-lg border p-3">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Rubric
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {data.rubric.map((criterion) => (
                    <li key={criterion.id} className="flex items-center justify-between gap-2">
                      <span>{criterion.label}</span>
                      <span className="text-muted-foreground">{criterion.points} pts</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {reopened && !preview ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
              <p className="font-medium">Resubmission requested</p>
              <p className="mt-1 text-muted-foreground">
                Your instructor asked you to submit a new attempt. Upload your revised PDF below.
              </p>
              {lastAttempt?.feedback ? (
                <p className="mt-2 whitespace-pre-line text-muted-foreground">
                  <span className="font-medium text-foreground">
                    Feedback on attempt {lastAttempt.attempt}:
                  </span>{" "}
                  {lastAttempt.feedback}
                </p>
              ) : null}
            </div>
          ) : null}

          <section className="space-y-3">
            <h2 className="font-heading text-lg font-semibold">Submission status</h2>
            <dl className="overflow-hidden rounded-xl border">
              <Row label="Attempt number">This is attempt {submission?.attempt ?? 1}.</Row>
              <Row label="Submission status" tone={current ? "good" : "neutral"}>
                {current
                  ? "Submitted for grading"
                  : reopened
                    ? "Reopened — submit your new attempt"
                    : "No submission"}
              </Row>
              <Row label="Grading status" tone={graded ? "good" : "neutral"}>
                {graded ? "Graded" : reopened ? "Resubmission requested" : "Not graded"}
              </Row>
              <Row label="Time remaining" tone={time.tone}>
                {time.text}
              </Row>
              <Row label="Last modified">
                {current ? formatDate(current.submittedAt, DATE_TIME) : "—"}
              </Row>
              <Row label="File submissions">
                {current ? (
                  <a
                    href={`/submissions/${current.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 break-all text-primary hover:underline"
                  >
                    <FileText className="size-4 shrink-0" />
                    {current.fileName}
                  </a>
                ) : (
                  <span className="text-muted-foreground">No files yet</span>
                )}
              </Row>
              <Row label="Submission comments">
                {submission && !preview ? (
                  <SubmissionComments
                    submissionId={submission.id}
                    comments={data.comments}
                    currentUserId={currentUserId}
                  />
                ) : (
                  <span className="text-muted-foreground">
                    {preview
                      ? "Students and graders comment here once there's a submission."
                      : "You can comment once you've submitted."}
                  </span>
                )}
              </Row>
            </dl>

            {preview ? (
              <p className="text-sm text-muted-foreground">
                Students upload their PDF here. Submissions are disabled in the student view.
              </p>
            ) : graded ? (
              <p className="text-sm text-muted-foreground">
                This submission has been graded and can no longer be changed.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <UploadButton
                  assignmentId={data.id}
                  replace={Boolean(current)}
                  label={reopened ? "Upload new attempt" : undefined}
                />
                <span className="text-xs text-muted-foreground">PDF only, up to 20 MB.</span>
              </div>
            )}
          </section>

          {graded && submission ? (
            <section className="space-y-3">
              <h2 className="font-heading text-lg font-semibold">Feedback</h2>
              <dl className="overflow-hidden rounded-xl border">
                <Row label="Grade">
                  <span className="font-semibold">
                    {submission.grade ?? "—"} / {data.maxPoints}
                  </span>
                  {percent !== null ? (
                    <span className="ms-2 text-muted-foreground">({percent}%)</span>
                  ) : null}
                </Row>
                <Row label="Graded on">
                  {submission.gradedAt ? formatDate(submission.gradedAt, DATE_TIME) : "—"}
                </Row>
                {data.grader ? (
                  <Row label="Graded by">
                    <span className="inline-flex items-center gap-2">
                      <span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-medium">
                        {data.grader.initials}
                      </span>
                      {data.grader.name}
                    </span>
                  </Row>
                ) : null}
                {data.rubric.length > 0 ? (
                  <Row label="Rubric">
                    <ul className="space-y-1">
                      {data.rubric.map((criterion) => (
                        <li key={criterion.id} className="flex items-center justify-between gap-2">
                          <span>{criterion.label}</span>
                          <span className="text-muted-foreground">
                            {submission.rubricScores?.[criterion.id] ?? 0} / {criterion.points}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Row>
                ) : null}
                <Row label="Feedback comments">
                  {submission.feedback ? (
                    <p className="leading-relaxed whitespace-pre-line">{submission.feedback}</p>
                  ) : (
                    <span className="text-muted-foreground">No comments.</span>
                  )}
                </Row>
              </dl>
            </section>
          ) : null}

          {data.previousAttempts.length > 0 ? (
            <section className="space-y-3">
              <h2 className="font-heading text-lg font-semibold">Previous attempts</h2>
              <div className="space-y-2">
                {[...data.previousAttempts].reverse().map((item) => (
                  <details key={item.attempt} className="group rounded-xl border">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                      <span className="font-medium">Attempt {item.attempt}</span>
                      <span className="text-muted-foreground">
                        {formatDate(item.submittedAt, { month: "short", day: "numeric", year: "numeric" })}
                      </span>
                      <span className="ms-auto font-medium">
                        {item.grade !== null ? `${item.grade} / ${data.maxPoints}` : "Not graded"}
                      </span>
                    </summary>
                    <dl className="border-t">
                      <Row label="File">
                        <a
                          href={`/submissions/${submission?.id}?attempt=${item.attempt}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 break-all text-primary hover:underline"
                        >
                          <FileText className="size-4 shrink-0" />
                          {item.fileName}
                        </a>
                      </Row>
                      {item.gradedAt ? (
                        <Row label="Graded on">{formatDate(item.gradedAt, DATE_TIME)}</Row>
                      ) : null}
                      {item.graderName ? <Row label="Graded by">{item.graderName}</Row> : null}
                      <Row label="Feedback comments">
                        {item.feedback ? (
                          <p className="leading-relaxed whitespace-pre-line">{item.feedback}</p>
                        ) : (
                          <span className="text-muted-foreground">No comments.</span>
                        )}
                      </Row>
                    </dl>
                  </details>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
