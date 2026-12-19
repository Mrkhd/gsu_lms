"use server"

import { revalidatePath } from "next/cache"
import { and, eq } from "drizzle-orm"

import { getDb } from "@/db/client"
import { assignmentSubmissions, assignments, courses, notifications, submissionComments, users } from "@/db/schema"
import { mediaKey, putObject } from "@/db/storage"
import { getCourseAccess } from "@/lib/access"
import { financeLockMessage, getFinanceLock } from "@/lib/finance"
import { sendNotificationEmail } from "@/lib/email"
import { assignmentAvailability } from "@/lib/weeks"
import { requireActionRole, requireActionUser } from "@/lib/auth/server"
import { assignmentSchema, gradeSchema } from "@/lib/validations"
import {
  failure,
  formDataToObject,
  fromZodError,
  success,
  toActionError,
  type ActionState,
} from "@/lib/action-utils"

const MAX_PDF_BYTES = 20 * 1024 * 1024

async function assertManageableCourse(courseId: string) {
  const user = await requireActionRole("ADMIN", "INSTRUCTOR")
  const db = getDb()
  const [course] = await db
    .select({ id: courses.id, instructorId: courses.instructorId, slug: courses.slug })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1)
  if (!course) throw new Error("Course not found.")
  if (user.role !== "ADMIN" && course.instructorId !== user.id) {
    throw new Error("You do not have permission to manage this course.")
  }
  return { course, user }
}

function refreshCourse(courseId: string, slug: string) {
  // "layout" also covers nested pages: grading pages and the inline assignment view.
  revalidatePath(`/admin/courses/${courseId}`, "layout")
  revalidatePath(`/instructor/courses/${courseId}`, "layout")
  revalidatePath(`/learn/${slug}`, "layout")
}

/** The extension decides how the file is stored and served, so it must be .pdf. */
function isPdf(file: File) {
  return file.name.toLowerCase().endsWith(".pdf")
}

export async function createAssignmentAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const courseId = String(formData.get("courseId") ?? "")
  const parsed = assignmentSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  try {
    const { course } = await assertManageableCourse(courseId)
    const db = getDb()
    await db.insert(assignments).values({
      courseId: course.id,
      title: parsed.data.title,
      description: parsed.data.description || null,
      dueAt: parsed.data.dueAt,
      availableAt: parsed.data.availableAt,
      maxPoints: parsed.data.maxPoints,
      rubric: parsed.data.rubric,
    })
    refreshCourse(course.id, course.slug)
    return success("Assignment created.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function updateAssignmentAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const assignmentId = String(formData.get("assignmentId") ?? "")
  const parsed = assignmentSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  try {
    const db = getDb()
    const [assignment] = await db
      .select({ id: assignments.id, courseId: assignments.courseId })
      .from(assignments)
      .where(eq(assignments.id, assignmentId))
      .limit(1)
    if (!assignment) return failure("Assignment not found.")
    const { course } = await assertManageableCourse(assignment.courseId)
    await db
      .update(assignments)
      .set({
        title: parsed.data.title,
        description: parsed.data.description || null,
        dueAt: parsed.data.dueAt,
        availableAt: parsed.data.availableAt,
        maxPoints: parsed.data.maxPoints,
        rubric: parsed.data.rubric,
        updatedAt: new Date(),
      })
      .where(eq(assignments.id, assignment.id))
    refreshCourse(course.id, course.slug)
    return success("Assignment saved.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function deleteAssignmentAction(assignmentId: string): Promise<ActionState> {
  try {
    const db = getDb()
    const [assignment] = await db
      .select({ id: assignments.id, courseId: assignments.courseId })
      .from(assignments)
      .where(eq(assignments.id, assignmentId))
      .limit(1)
    if (!assignment) return failure("Assignment not found.")
    const { course } = await assertManageableCourse(assignment.courseId)
    await db.delete(assignments).where(eq(assignments.id, assignment.id))
    refreshCourse(course.id, course.slug)
    return success("Assignment deleted.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function submitAssignmentAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const user = await requireActionUser()
  const assignmentId = String(formData.get("assignmentId") ?? "")
  try {
    const db = getDb()
    const [assignment] = await db
      .select({
        id: assignments.id,
        title: assignments.title,
        courseId: assignments.courseId,
        availableAt: assignments.availableAt,
      })
      .from(assignments)
      .where(eq(assignments.id, assignmentId))
      .limit(1)
    if (!assignment) return failure("Assignment not found.")

    if (assignment.availableAt && assignment.availableAt.getTime() > Date.now()) {
      return failure("This assignment is not available yet.")
    }

    const access = await getCourseAccess(user.id, assignment.courseId)
    if (!access.hasAccess) return failure("Your access to this course has expired.")

    // Finance: unpaid overdue fees or a manual hold lock submissions.
    const financeLock = await getFinanceLock(user.id)
    if (financeLock.locked) return failure(financeLockMessage(financeLock))

    // Weekly progression: previous week's assignments must be submitted, and the
    // week must have started relative to this student's enrollment.
    const now = Date.now()
    const enrollmentStart = access.enrollment?.startedAt ?? new Date(now)
    const [courseAssignments, submittedRows] = await Promise.all([
      db
        .select({ id: assignments.id, title: assignments.title })
        .from(assignments)
        .where(eq(assignments.courseId, assignment.courseId)),
      db
        .select({ assignmentId: assignmentSubmissions.assignmentId })
        .from(assignmentSubmissions)
        .where(
          and(
            eq(assignmentSubmissions.studentId, user.id),
            eq(assignmentSubmissions.courseId, assignment.courseId)
          )
        ),
    ])
    const submittedIds = new Set(submittedRows.map((row) => row.assignmentId))
    const availability = assignmentAvailability({
      assignment: { id: assignment.id, title: assignment.title },
      allAssignments: courseAssignments,
      submittedIds,
      enrollmentStart,
      now,
    })
    if (availability.locked) {
      if (availability.reason === "time") {
        return failure("This assignment is not available yet.")
      }
      return failure(
        `Submit the Week ${(availability.week ?? 1) - 1} assignment(s) to unlock this week.`
      )
    }

    // A graded submission is final; replacing it would silently wipe the grade.
    const [existing] = await db
      .select({ status: assignmentSubmissions.status })
      .from(assignmentSubmissions)
      .where(
        and(
          eq(assignmentSubmissions.assignmentId, assignment.id),
          eq(assignmentSubmissions.studentId, user.id)
        )
      )
      .limit(1)
    if (existing?.status === "GRADED") {
      return failure("This submission has been graded and can no longer be changed.")
    }

    const file = formData.get("file")
    if (!(file instanceof File) || file.size === 0) return failure("Choose a PDF file to upload.")
    if (!isPdf(file)) return failure("Please upload a PDF file.")
    if (file.size > MAX_PDF_BYTES) return failure("PDF must be 20 MB or smaller.")

    const key = mediaKey(`submissions/${assignment.id}`, file.name)
    await putObject(key, await file.arrayBuffer())

    await db
      .insert(assignmentSubmissions)
      .values({
        assignmentId: assignment.id,
        studentId: user.id,
        courseId: assignment.courseId,
        fileKey: key,
        fileName: file.name,
        submittedAt: new Date(),
        status: "SUBMITTED",
      })
      .onConflictDoUpdate({
        target: [assignmentSubmissions.assignmentId, assignmentSubmissions.studentId],
        set: {
          fileKey: key,
          fileName: file.name,
          submittedAt: new Date(),
          status: "SUBMITTED",
          grade: null,
          feedback: null,
          gradedAt: null,
          gradedById: null,
          updatedAt: new Date(),
        },
      })

    const [course] = await db
      .select({ slug: courses.slug })
      .from(courses)
      .where(eq(courses.id, assignment.courseId))
      .limit(1)
    if (course) refreshCourse(assignment.courseId, course.slug)
    return success("Assignment submitted.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function gradeSubmissionAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const parsed = gradeSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return fromZodError(parsed.error)
  try {
    await requireActionRole("ADMIN", "INSTRUCTOR")
    const db = getDb()
    const [submission] = await db
      .select()
      .from(assignmentSubmissions)
      .where(eq(assignmentSubmissions.id, parsed.data.submissionId))
      .limit(1)
    if (!submission) return failure("Submission not found.")
    const { course, user } = await assertManageableCourse(submission.courseId)
    if (submission.status === "REOPENED") {
      return failure("The student hasn't uploaded the new attempt yet.")
    }

    const [assignmentInfo] = await db
      .select({ rubric: assignments.rubric, title: assignments.title })
      .from(assignments)
      .where(eq(assignments.id, submission.assignmentId))
      .limit(1)

    const rubricScores = parsed.data.rubricScores ?? null
    let grade = parsed.data.grade
    if (assignmentInfo && assignmentInfo.rubric.length > 0 && rubricScores) {
      grade = assignmentInfo.rubric.reduce((sum, criterion) => {
        const raw = Number(rubricScores[criterion.id] ?? 0)
        const clamped = Math.min(criterion.points, Math.max(0, Number.isFinite(raw) ? raw : 0))
        return sum + clamped
      }, 0)
    }

    const now = new Date()
    const feedback = parsed.data.feedback || null
    const title = assignmentInfo?.title ?? "an assignment"
    const [student] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, submission.studentId))
      .limit(1)

    if (parsed.data.resubmit) {
      // Archive this attempt with the grade and feedback, then open the next attempt
      // so the student can upload a revised file.
      const finished = {
        attempt: submission.attempt,
        fileKey: submission.fileKey,
        fileName: submission.fileName,
        submittedAt: submission.submittedAt.getTime(),
        grade,
        feedback,
        rubricScores,
        gradedAt: now.getTime(),
        gradedById: user.id,
      }
      const nextAttempt = submission.attempt + 1
      await db
        .update(assignmentSubmissions)
        .set({
          previousAttempts: [...(submission.previousAttempts ?? []), finished],
          attempt: nextAttempt,
          status: "REOPENED",
          grade: null,
          feedback: null,
          rubricScores: null,
          gradedAt: null,
          gradedById: null,
          updatedAt: now,
        })
        .where(eq(assignmentSubmissions.id, submission.id))

      await db.insert(notifications).values({
        userId: submission.studentId,
        title: "Resubmission requested",
        body: `Your submission for ${title} was reviewed (${grade} points). Please upload attempt ${nextAttempt}.`,
        url: `/learn/${course.slug}/assignments/${submission.assignmentId}`,
      })
      if (student) {
        await sendNotificationEmail(student.email, {
          title: "Resubmission requested",
          body: `Your instructor reviewed your submission for ${title} (${grade} points) and asked you to resubmit. Upload attempt ${nextAttempt} in the learning portal.`,
          url: `/learn/${course.slug}/assignments/${submission.assignmentId}`,
        })
      }

      refreshCourse(course.id, course.slug)
      return success(`Grade saved. Attempt ${nextAttempt} opened for the student.`)
    }

    await db
      .update(assignmentSubmissions)
      .set({
        grade,
        feedback,
        rubricScores,
        status: "GRADED",
        gradedAt: now,
        gradedById: user.id,
        updatedAt: now,
      })
      .where(eq(assignmentSubmissions.id, submission.id))

    if (student) {
      await sendNotificationEmail(student.email, {
        title: "Assignment graded",
        body: `Your submission for ${title} was graded: ${grade} points.`,
        url: `/learn/${course.slug}/assignments`,
      })
    }

    refreshCourse(course.id, course.slug)
    return success("Grade saved.")
  } catch (error) {
    return toActionError(error)
  }
}

/**
 * Moodle's "Allow another attempt": the current attempt (file, grade, feedback) is kept in the
 * submission's history and the student can upload attempt N+1.
 */
export async function allowAnotherAttemptAction(submissionId: string): Promise<ActionState> {
  try {
    const db = getDb()
    const [submission] = await db
      .select()
      .from(assignmentSubmissions)
      .where(eq(assignmentSubmissions.id, submissionId))
      .limit(1)
    if (!submission) return failure("Submission not found.")
    const { course } = await assertManageableCourse(submission.courseId)
    if (submission.status === "REOPENED") return failure("Another attempt is already open.")

    const finished = {
      attempt: submission.attempt,
      fileKey: submission.fileKey,
      fileName: submission.fileName,
      submittedAt: submission.submittedAt.getTime(),
      grade: submission.grade,
      feedback: submission.feedback,
      rubricScores: submission.rubricScores ?? null,
      gradedAt: submission.gradedAt ? submission.gradedAt.getTime() : null,
      gradedById: submission.gradedById,
    }
    await db
      .update(assignmentSubmissions)
      .set({
        previousAttempts: [...(submission.previousAttempts ?? []), finished],
        attempt: submission.attempt + 1,
        status: "REOPENED",
        grade: null,
        feedback: null,
        rubricScores: null,
        gradedAt: null,
        gradedById: null,
        updatedAt: new Date(),
      })
      .where(eq(assignmentSubmissions.id, submission.id))

    const [assignment] = await db
      .select({ title: assignments.title })
      .from(assignments)
      .where(eq(assignments.id, submission.assignmentId))
      .limit(1)
    const title = assignment?.title ?? "your assignment"
    await db.insert(notifications).values({
      userId: submission.studentId,
      title: "Resubmission requested",
      body: `You can submit attempt ${submission.attempt + 1} of ${title}.`,
      url: `/learn/${course.slug}/assignments/${submission.assignmentId}`,
    })

    const [student] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, submission.studentId))
      .limit(1)
    if (student) {
      await sendNotificationEmail(student.email, {
        title: "Resubmission requested",
        body: `Your instructor asked you to resubmit ${title}. Upload attempt ${submission.attempt + 1} in the learning portal.`,
        url: `/learn/${course.slug}/assignments/${submission.assignmentId}`,
      })
    }

    refreshCourse(course.id, course.slug)
    return success(`Attempt ${submission.attempt + 1} opened for the student.`)
  } catch (error) {
    return toActionError(error)
  }
}

const MAX_COMMENT_LENGTH = 4000

/** Who may read and write a submission's comments: its student, or the course's graders. */
async function submissionForComment(submissionId: string, user: { id: string; role: string }) {
  const db = getDb()
  const [submission] = await db
    .select({
      id: assignmentSubmissions.id,
      studentId: assignmentSubmissions.studentId,
      courseId: assignmentSubmissions.courseId,
      assignmentId: assignmentSubmissions.assignmentId,
      instructorId: courses.instructorId,
      slug: courses.slug,
    })
    .from(assignmentSubmissions)
    .innerJoin(courses, eq(courses.id, assignmentSubmissions.courseId))
    .where(eq(assignmentSubmissions.id, submissionId))
    .limit(1)
  if (!submission) throw new Error("Submission not found.")
  const isGrader = user.role === "ADMIN" || submission.instructorId === user.id
  if (!isGrader) {
    if (submission.studentId !== user.id) throw new Error("You can't comment on this submission.")
    const access = await getCourseAccess(user.id, submission.courseId)
    if (!access.hasAccess) throw new Error("Your access to this course has expired.")
  }
  return { submission, isGrader }
}

export async function addSubmissionCommentAction(
  submissionId: string,
  body: string
): Promise<ActionState> {
  const user = await requireActionUser()
  const text = body.trim()
  if (!text) return failure("Write a comment first.")
  if (text.length > MAX_COMMENT_LENGTH) return failure("Comments can be up to 4,000 characters.")
  try {
    const { submission, isGrader } = await submissionForComment(submissionId, user)
    const db = getDb()
    await db.insert(submissionComments).values({ submissionId, authorId: user.id, body: text })

    const [assignment] = await db
      .select({ title: assignments.title })
      .from(assignments)
      .where(eq(assignments.id, submission.assignmentId))
      .limit(1)
    const title = assignment?.title ?? "an assignment"
    // Let the other side know: graders' comments go to the student, students' to the instructor.
    const recipient = isGrader ? submission.studentId : submission.instructorId
    if (recipient && recipient !== user.id) {
      await db.insert(notifications).values({
        userId: recipient,
        title: "New submission comment",
        body: `${text.slice(0, 140)}${text.length > 140 ? "…" : ""} (${title})`,
        url: isGrader
          ? `/learn/${submission.slug}/assignments/${submission.assignmentId}`
          : `/instructor/courses/${submission.courseId}/assignments/${submission.assignmentId}`,
      })
    }

    refreshCourse(submission.courseId, submission.slug)
    return success("Comment added.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function deleteSubmissionCommentAction(commentId: string): Promise<ActionState> {
  const user = await requireActionUser()
  try {
    const db = getDb()
    const [comment] = await db
      .select({ id: submissionComments.id, authorId: submissionComments.authorId, submissionId: submissionComments.submissionId })
      .from(submissionComments)
      .where(eq(submissionComments.id, commentId))
      .limit(1)
    if (!comment) return failure("Comment not found.")
    const { submission, isGrader } = await submissionForComment(comment.submissionId, user)
    if (comment.authorId !== user.id && !isGrader) return failure("You can only delete your own comments.")
    await db.delete(submissionComments).where(eq(submissionComments.id, comment.id))
    refreshCourse(submission.courseId, submission.slug)
    return success("Comment deleted.")
  } catch (error) {
    return toActionError(error)
  }
}
