
import type { LearningPreview, LearningSection } from "@/components/learn/learning-experience"
import { getCourseAccess } from "@/lib/access"
import { canManageCourse } from "@/lib/auth/server"
import { getFinanceLock, type FinanceLock } from "@/lib/finance"
import { getLearningCourse } from "@/lib/queries"
import { assignmentAvailability, sectionAvailability, weekNumberFromTitle } from "@/lib/weeks"
import type { Role } from "@/db/types"

type ShellUser = { id: string; role: Role; email: string }

/** Pseudo-section that collects assignments not tied to a "Week N" section. */
export const OTHER_ASSIGNMENTS_SECTION = "__assignments"

/**
 * Everything the learning area needs around a single activity (lesson or assignment):
 * access, the student-view preview flag, weekly locks and the sidebar's sections.
 * Returns null when the course doesn't exist.
 */
export async function loadLearningShell(user: ShellUser, courseSlug: string) {
  const data = await getLearningCourse(user.id, courseSlug)
  if (!data) return null

  // Student-view preview: the course's instructor or an admin sees the course as students do,
  // without an enrollment and even while the course is a draft. Nothing they do is saved.
  const preview = user.role !== "STUDENT" && canManageCourse(user, data.course)
  const access = preview
    ? {
        hasAccess: true,
        reason: "ACTIVE" as const,
        daysLeft: null,
        enrollment: null,
        prerequisite: null,
      }
    : await getCourseAccess(user.id, data.course.id)

  const now = data.now
  const isStudent = user.role === "STUDENT"
  // Unpaid overdue fees or a manual finance hold lock every assignment (not lessons).
  const financeLock: FinanceLock = isStudent ? await getFinanceLock(user.id, now) : { locked: false }
  const enrollmentStart = access.enrollment?.startedAt ?? new Date(now)
  const submittedIds = new Set(
    data.assignments.filter((assignment) => assignment.submitted).map((assignment) => assignment.id)
  )

  const weekAccess = (sectionTitle: string, sectionAvailableAt: Date | null) => {
    const week = weekNumberFromTitle(sectionTitle)
    if (!isStudent) {
      return { locked: false, reason: null as "time" | "assignment" | null, releaseAt: null, week }
    }
    return sectionAvailability({
      week,
      sectionAvailableAt,
      enrollmentStart,
      now,
      allAssignments: data.assignments,
      submittedIds,
    })
  }

  /** Same rule the submit action enforces: scheduled date, then weekly progression. */
  const assignmentAccess = (assignment: { id: string; title: string; availableAt: Date | null }) => {
    if (!isStudent) {
      return {
        locked: false,
        reason: null as "time" | "assignment" | "finance" | null,
        releaseAt: null as Date | null,
      }
    }
    if (financeLock.locked) return { locked: true, reason: "finance" as const, releaseAt: null }
    if (assignment.availableAt && assignment.availableAt.getTime() > now) {
      return { locked: true, reason: "time" as const, releaseAt: assignment.availableAt }
    }
    const state = assignmentAvailability({
      assignment,
      allAssignments: data.assignments,
      submittedIds,
      enrollmentStart,
      now,
    })
    return { locked: state.locked, reason: state.reason, releaseAt: state.locked ? state.releaseAt : null }
  }

  const dueValue = (value: Date | null) => (value ? value.getTime() : Number.POSITIVE_INFINITY)
  const toItem = (assignment: (typeof data.assignments)[number]) => ({
    id: assignment.id,
    title: assignment.title,
    submitted: preview ? false : assignment.submitted,
    locked: assignmentAccess(assignment).locked,
  })

  const placed = new Set<string>()
  const sections: LearningSection[] = data.course.sections.map((section) => {
    const state = weekAccess(section.title, section.availableAt ?? null)
    const week = state.week
    const sectionAssignments =
      week === null
        ? []
        : data.assignments
            .filter((assignment) => weekNumberFromTitle(assignment.title) === week)
            .sort((a, b) => dueValue(a.dueAt) - dueValue(b.dueAt))
    for (const assignment of sectionAssignments) placed.add(assignment.id)

    return {
      id: section.id,
      title: section.title,
      availableAt: section.availableAt ? section.availableAt.toISOString() : null,
      locked: state.locked,
      lockReason: state.reason,
      releaseAt: state.releaseAt ? state.releaseAt.toISOString() : null,
      week,
      assignments: sectionAssignments.map(toItem),
      lessons: section.lessons.map((lesson) => {
        const lessonLock = isStudent && !!lesson.availableAt && lesson.availableAt.getTime() > now
        return {
          id: lesson.id,
          title: lesson.title,
          type: lesson.type,
          videoUrl: lesson.videoUrl,
          content: lesson.content,
          pdfUrl: lesson.pdfUrl,
          durationMinutes: lesson.durationMinutes,
          isPreview: lesson.isPreview,
          availableAt: lesson.availableAt ? lesson.availableAt.toISOString() : null,
          locked: state.locked || lessonLock,
          sectionId: section.id,
          sectionTitle: section.title,
          completed: preview ? false : (lesson.progress[0]?.completed ?? false),
        }
      }),
    }
  })

  // Assignments without a matching week section still get a place in the course outline.
  const unplaced = data.assignments
    .filter((assignment) => !placed.has(assignment.id))
    .sort((a, b) => dueValue(a.dueAt) - dueValue(b.dueAt))
  if (unplaced.length > 0) {
    sections.push({
      id: OTHER_ASSIGNMENTS_SECTION,
      title: "Assignments",
      availableAt: null,
      locked: false,
      lockReason: null,
      releaseAt: null,
      week: null,
      assignments: unplaced.map(toItem),
      lessons: [],
    })
  }

  const previewInfo: LearningPreview | undefined = preview
    ? {
        editorHref: `${user.role === "ADMIN" ? "/admin" : "/instructor"}/courses/${data.course.id}`,
        status: data.course.status,
      }
    : undefined

  /** Props shared by every LearningExperience render. */
  const shellProps = {
    course: { id: data.course.id, slug: data.course.slug, title: data.course.title },
    sections,
    progress: preview ? 0 : data.progress,
    completed: preview ? 0 : data.completed,
    total: data.total,
    expiresAt: access.enrollment?.expiresAt ? access.enrollment.expiresAt.toISOString() : null,
    daysLeft: access.daysLeft,
    preview: previewInfo,
  }

  return { data, access, preview, isStudent, now, financeLock, weekAccess, assignmentAccess, sections, shellProps }
}
