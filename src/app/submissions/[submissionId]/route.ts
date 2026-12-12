import { eq } from "drizzle-orm"

import { getDb } from "@/db/client"
import { assignmentSubmissions, courses } from "@/db/schema"
import { getObject } from "@/db/storage"
import { getCurrentUser } from "@/lib/auth/server"

export async function GET(
  request: Request,
  ctx: { params: Promise<{ submissionId: string }> }
) {
  const user = await getCurrentUser()
  if (!user) return new Response("Unauthorized", { status: 401 })

  const { submissionId } = await ctx.params
  const db = getDb()
  const [submission] = await db
    .select({
      id: assignmentSubmissions.id,
      studentId: assignmentSubmissions.studentId,
      courseId: assignmentSubmissions.courseId,
      fileKey: assignmentSubmissions.fileKey,
      fileName: assignmentSubmissions.fileName,
      previousAttempts: assignmentSubmissions.previousAttempts,
    })
    .from(assignmentSubmissions)
    .where(eq(assignmentSubmissions.id, submissionId))
    .limit(1)
  if (!submission) return new Response("Not found", { status: 404 })

  const [course] = await db
    .select({ instructorId: courses.instructorId })
    .from(courses)
    .where(eq(courses.id, submission.courseId))
    .limit(1)

  const allowed =
    user.role === "ADMIN" ||
    user.id === submission.studentId ||
    (user.role === "INSTRUCTOR" && course?.instructorId === user.id)

  if (!allowed) return new Response("Forbidden", { status: 403 })

  // ?attempt=N serves the file of an earlier attempt.
  const attemptParam = new URL(request.url).searchParams.get("attempt")
  let file = { key: submission.fileKey, name: submission.fileName }
  if (attemptParam) {
    const earlier = submission.previousAttempts.find((item) => String(item.attempt) === attemptParam)
    if (!earlier) return new Response("Not found", { status: 404 })
    file = { key: earlier.fileKey, name: earlier.fileName }
  }

  const object = await getObject(file.key)
  if (!object) return new Response("Not found", { status: 404 })

  const headers = new Headers()
  headers.set("Content-Type", "application/pdf")
  headers.set("Content-Disposition", `inline; filename="${file.name.replace(/"/g, "")}"`)
  headers.set("Cache-Control", "private, max-age=60")
  headers.set("ETag", object.etag)

  return new Response(object.body as unknown as BodyInit, { headers })
}
