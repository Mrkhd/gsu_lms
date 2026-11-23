import { getObject } from "@/db/storage"
import { getCurrentUser } from "@/lib/auth/server"
import { objectResponse } from "@/lib/object-response"
import { LIBRARY_COVER_PREFIX } from "@/lib/validations"

/** Serves uploaded library cover images to signed-in users. */
export async function GET(request: Request, ctx: { params: Promise<{ key: string[] }> }) {
  const user = await getCurrentUser()
  if (!user) return new Response("Unauthorized", { status: 401 })

  const { key } = await ctx.params
  const parts = Array.isArray(key) ? key : [key]
  if (parts.length === 0 || parts.some((part) => !part || part === "..")) {
    return new Response("Not found", { status: 404 })
  }

  const object = await getObject(`${LIBRARY_COVER_PREFIX}${parts.join("/")}`)
  if (!object || !object.contentType.startsWith("image/")) {
    return new Response("Not found", { status: 404 })
  }
  return objectResponse(request, object, { cacheControl: "private, max-age=86400" })
}
