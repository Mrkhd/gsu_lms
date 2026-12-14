import { and, eq, inArray, or } from "drizzle-orm"

import { getDb } from "@/db/client"
import { courses, lessons } from "@/db/schema"
import { getObject } from "@/db/storage"
import { getCourseAccess } from "@/lib/access"
import { getCurrentUser } from "@/lib/auth/server"
import { objectResponse } from "@/lib/object-response"

export async function GET(
  request: Request,
  ctx: { params: Promise<{ key: string[] }> }
) {
  const user = await getCurrentUser()
  if (!user) return new Response("Unauthorized", { status: 401 })

  const params = await ctx.params
  const key = Array.isArray(params.key) ? params.key.join("/") : params.key
  if (!key) return new Response("Not found", { status: 404 })

  // Course media is only served to users with access to the owning course.
  const mediaPath = `/media/${key}`
  const db = getDb()
  // The same file can be attached to lessons in several courses (shared guides and
  // templates), so access is granted when the user can access any of those courses.
  const refs = await db
    .select({ courseId: lessons.courseId })
    .from(lessons)
    .where(or(eq(lessons.videoUrl, mediaPath), eq(lessons.pdfUrl, mediaPath)))
  if (refs.length === 0) return new Response("Not found", { status: 404 })
  const courseIds = [...new Set(refs.map((ref) => ref.courseId))]

  let allowed = user.role === "ADMIN"
  if (!allowed) {
    const [managed] = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(inArray(courses.id, courseIds), eq(courses.instructorId, user.id)))
      .limit(1)
    allowed = Boolean(managed)
  }
  if (!allowed) {
    for (const courseId of courseIds) {
      const access = await getCourseAccess(user.id, courseId)
      if (access.hasAccess) {
        allowed = true
        break
      }
    }
  }
  if (!allowed) return new Response("Forbidden", { status: 403 })

  const object = await getObject(key)
  if (!object) return new Response("Not found", { status: 404 })

  return objectResponse(request, object, { cacheControl: "private, max-age=3600" })
}
