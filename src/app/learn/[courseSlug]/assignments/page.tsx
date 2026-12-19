import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, Home, Lock } from "lucide-react"

import { AccessBlocked } from "@/components/learn/access-blocked"
import { StudentAssignments } from "@/components/learn/student-assignments"
import { Button } from "@/components/ui/button"
import { getCourseAccess } from "@/lib/access"
import { requireUser } from "@/lib/auth/server"
import { financeLockMessage, getFinanceLock, type FinanceLock } from "@/lib/finance"
import { getLearningCourse, getStudentCourseAssignments } from "@/lib/queries"
import { assignmentAvailability } from "@/lib/weeks"

export const metadata = { title: "Assignments" }

export default async function CourseAssignmentsPage({
  params,
}: {
  params: Promise<{ courseSlug: string }>
}) {
  const { courseSlug } = await params
  const user = await requireUser()
  const data = await getLearningCourse(user.id, courseSlug)
  if (!data) notFound()

  const access = await getCourseAccess(user.id, data.course.id)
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

  const assignments = await getStudentCourseAssignments(user.id, data.course.id)

  const now = data.now
  const isStudent = user.role === "STUDENT"
  const financeLock: FinanceLock = isStudent ? await getFinanceLock(user.id, now) : { locked: false }
  const enrollmentStart = access.enrollment?.startedAt ?? new Date(now)
  const submittedIds = new Set(
    assignments.filter((assignment) => assignment.submission).map((assignment) => assignment.id)
  )
  const decorated = assignments.map((assignment) => {
    const state = financeLock.locked
      ? { locked: true, reason: "finance" as const, releaseAt: null }
      : isStudent
      ? assignmentAvailability({
          assignment,
          allAssignments: assignments,
          submittedIds,
          enrollmentStart,
          now,
        })
      : {
          locked: false,
          reason: null as "time" | "assignment" | "finance" | null,
          releaseAt: null,
        }
    return {
      ...assignment,
      locked: state.locked,
      lockReason: state.reason,
      releaseAt: state.releaseAt ? state.releaseAt.toISOString() : null,
    }
  })

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/learn/${courseSlug}`}>
            <ArrowLeft />
            Back to course
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard">
            <Home />
            Home
          </Link>
        </Button>
      </div>
      <div>
        <h1 className="font-heading text-2xl font-semibold">Assignments</h1>
        <p className="text-sm text-muted-foreground">{data.course.title}</p>
      </div>
      {financeLock.locked ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div className="space-y-2">
            <p>{financeLockMessage(financeLock)}</p>
            <Button asChild size="sm" variant="outline">
              <Link href="/dashboard/fees">Go to Fees</Link>
            </Button>
          </div>
        </div>
      ) : null}
      <StudentAssignments assignments={decorated} courseSlug={courseSlug} />
    </div>
  )
}
