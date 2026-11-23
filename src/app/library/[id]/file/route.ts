import { eq } from "drizzle-orm"

import { getDb } from "@/db/client"
import { libraryItems } from "@/db/schema"
import { getObject } from "@/db/storage"
import { canAccessLibraryItem } from "@/lib/access"
import { getCurrentUser } from "@/lib/auth/server"
import { objectResponse } from "@/lib/object-response"

/**
 * Streams a hosted library book to users allowed by `canAccessLibraryItem`.
 * The file is addressed by item id, so the storage key never reaches the browser.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return new Response("Unauthorized", { status: 401 })

  const { id } = await ctx.params
  const db = getDb()
  const [item] = await db
    .select({
      id: libraryItems.id,
      status: libraryItems.status,
      kind: libraryItems.kind,
      fileKey: libraryItems.fileKey,
    })
    .from(libraryItems)
    .where(eq(libraryItems.id, id))
    .limit(1)
  if (!item || item.kind !== "FILE" || !item.fileKey) return new Response("Not found", { status: 404 })

  if (!(await canAccessLibraryItem(user, item))) return new Response("Forbidden", { status: 403 })

  const object = await getObject(item.fileKey)
  if (!object) return new Response("Not found", { status: 404 })

  return objectResponse(request, object, {
    cacheControl: "private, no-store",
    extraHeaders: { "X-Robots-Tag": "noindex, nofollow", "X-Frame-Options": "SAMEORIGIN" },
  })
}
