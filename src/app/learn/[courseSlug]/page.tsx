import { notFound, redirect } from "next/navigation"

import { getCourseAccess } from "@/lib/access"
import { canManageCourse, requireUser } from "@/lib/auth/server"
import { getLearningCourse } from "@/lib/queries"

export default async function LearnCoursePage({
  params,
}: {
  params: Promise<{ courseSlug: string }>
}) {
  const { courseSlug } = await params
  const user = await requireUser()
  const data = await getLearningCourse(user.id, courseSlug)

  if (!data) notFound()

  // Instructors/admins who manage the course get the student-view preview (no enrollment needed).
  if (user.role !== "STUDENT" && canManageCourse(user, data.course)) {
    const first = data.lessons[0]?.id
    const base = user.role === "ADMIN" ? "/admin" : "/instructor"
    redirect(first ? `/learn/${courseSlug}/${first}` : `${base}/courses/${data.course.id}`)
  }

  const access = await getCourseAccess(user.id, data.course.id)
  if (!access.hasAccess) redirect(`/courses/${courseSlug}`)

  if (!data.resumeLessonId) redirect(`/courses/${courseSlug}`)

  redirect(`/learn/${courseSlug}/${data.resumeLessonId}`)
}
