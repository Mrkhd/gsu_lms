import { notFound } from "next/navigation"

import { AccessBlocked } from "@/components/learn/access-blocked"
import { AssignmentView, type AssignmentViewData } from "@/components/learn/assignment-view"
import { LearningExperience } from "@/components/learn/learning-experience"
import { requireUser } from "@/lib/auth/server"
import { financeLockMessage } from "@/lib/finance"
import { formatDate } from "@/lib/format"
import { loadLearningShell } from "@/lib/learning-shell"
import { getStudentAssignmentDetail } from "@/lib/queries"
import { weekNumberFromTitle } from "@/lib/weeks"

export const metadata = { title: "Assignment" }

export default async function AssignmentPage({
  params,
}: {
  params: Promise<{ courseSlug: string; assignmentId: string }>
}) {
  const { courseSlug, assignmentId } = await params
  const user = await requireUser()
  const shell = await loadLearningShell(user, courseSlug)
  if (!shell) notFound()
  const { data, access, preview, assignmentAccess, financeLock } = shell

  if (!access.hasAccess) {
    return (
      <AccessBlocked
        course={{ slug: data.course.slug, title: data.course.title }}
        reason={access.reason === "ACTIVE" ? "NONE" : access.reason}
        expiresAt={access.enrollment?.expiresAt ?? null}
        prerequisite={
          access.prerequisite
            ? { title: access.prerequisite.title, slug: access.prerequisite.slug }
            : null
        }
      />
    )
  }

  const detail = await getStudentAssignmentDetail(user.id, assignmentId)
  if (!detail || detail.assignment.courseId !== data.course.id) notFound()
  const { assignment, grader, graders } = detail
  const submission = preview ? null : detail.submission

  const state = assignmentAccess(assignment)
  const lock = state.locked
    ? {
        message:
          state.reason === "finance"
            ? financeLockMessage(financeLock)
            : state.reason === "time" && state.releaseAt
            ? `This assignment opens on ${formatDate(state.releaseAt, {
                year: "numeric",
                month: "long",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}.`
              : `Submit the Week ${(weekNumberFromTitle(assignment.title) ?? 1) - 1} assignment(s) to unlock this one.`,
      }
    : null

  // Never send instructions or a submission to the browser before the assignment opens.
  const view: AssignmentViewData = {
    id: assignment.id,
    title: assignment.title,
    description: lock ? null : assignment.description,
    maxPoints: assignment.maxPoints,
    openedAt: (assignment.availableAt ?? assignment.createdAt).toISOString(),
    dueAt: assignment.dueAt ? assignment.dueAt.toISOString() : null,
    rubric: lock ? [] : assignment.rubric,
    lock,
    submission:
      lock || !submission
        ? null
        : {
            id: submission.id,
            attempt: submission.attempt,
            status: submission.status,
            fileName: submission.fileName,
            submittedAt: submission.submittedAt.toISOString(),
            graded: submission.status === "GRADED",
            grade: submission.grade,
            feedback: submission.feedback,
            gradedAt: submission.gradedAt ? submission.gradedAt.toISOString() : null,
            rubricScores: submission.rubricScores ?? null,
          },
    grader: submission?.status === "GRADED" ? grader : null,
    comments:
      lock || !submission
        ? []
        : detail.comments.map((comment) => ({
            id: comment.id,
            body: comment.body,
            createdAt: comment.createdAt.toISOString(),
            authorId: comment.authorId,
            authorName: comment.authorName,
            authorInitials: comment.authorInitials,
            staff: comment.authorRole !== "STUDENT",
          })),
    previousAttempts:
      lock || !submission
        ? []
        : submission.previousAttempts.map((item) => ({
            attempt: item.attempt,
            fileName: item.fileName,
            submittedAt: new Date(item.submittedAt).toISOString(),
            grade: item.grade,
            feedback: item.feedback,
            gradedAt: item.gradedAt ? new Date(item.gradedAt).toISOString() : null,
            graderName: item.gradedById ? (graders.get(item.gradedById)?.name ?? null) : null,
          })),
  }

  return (
    <LearningExperience {...shell.shellProps} currentId={assignment.id}>
      <AssignmentView data={view} now={data.now} currentUserId={user.id} preview={preview} />
    </LearningExperience>
  )
}
