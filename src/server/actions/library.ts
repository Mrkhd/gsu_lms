"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { eq, inArray } from "drizzle-orm"

import { getDb } from "@/db/client"
import { libraryItemPrograms, libraryItems, programs } from "@/db/schema"
import { deleteObject, mediaKey, objectExists, putObject } from "@/db/storage"
import type { PublishStatus } from "@/db/types"
import { requireActionRole } from "@/lib/auth/server"
import {
  LIBRARY_COVER_PREFIX,
  LIBRARY_COVER_ROUTE,
  LIBRARY_FILE_PREFIX,
  libraryItemSchema,
  type LibraryItemInput,
} from "@/lib/validations"
import {
  failure,
  formDataToObject,
  fromZodError,
  success,
  toActionError,
  type ActionState,
} from "@/lib/action-utils"

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"]

function coverKeyFromUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith(LIBRARY_COVER_ROUTE)) return null
  return url.slice(1)
}

async function safeDelete(key: string | null | undefined) {
  if (!key) return
  try {
    await deleteObject(key)
  } catch {
    // a missing or locked file must not block the database change
  }
}

function revalidateLibrary(id?: string) {
  revalidatePath("/admin/library")
  revalidatePath("/dashboard/library")
  if (id) {
    revalidatePath(`/admin/library/${id}`)
    revalidatePath(`/dashboard/library/${id}`)
  }
}

/** Uploads a library PDF (`target=file`) or cover image (`target=cover`). */
export async function uploadLibraryAssetAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState<{ key: string; url: string | null; fileName: string }>> {
  try {
    await requireActionRole("ADMIN")
    const file = formData.get("file")
    const target = formData.get("target") === "cover" ? "cover" : "file"
    if (!(file instanceof File) || file.size === 0) return failure("Choose a file to upload.")

    if (target === "file") {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
      if (!isPdf) return failure("Library books must be PDF files.")
      const key = mediaKey(LIBRARY_FILE_PREFIX.slice(0, -1), file.name)
      await putObject(key, await file.arrayBuffer(), { contentType: "application/pdf" })
      return success("Book uploaded.", { key, url: null, fileName: file.name })
    }

    if (!IMAGE_TYPES.includes(file.type)) return failure("Covers must be PNG, JPG, WEBP or GIF images.")
    const key = mediaKey(LIBRARY_COVER_PREFIX.slice(0, -1), file.name)
    await putObject(key, await file.arrayBuffer(), { contentType: file.type })
    return success("Cover uploaded.", { key, url: `/${key}`, fileName: file.name })
  } catch (error) {
    return toActionError(error)
  }
}

async function parseItem(formData: FormData) {
  const parsed = libraryItemSchema.safeParse(formDataToObject(formData))
  if (!parsed.success) return { ok: false, error: fromZodError(parsed.error) } as const

  const data = parsed.data
  if (data.kind === "FILE" && data.fileKey && !objectExists(data.fileKey)) {
    return {
      ok: false,
      error: failure("The uploaded PDF could not be found. Upload it again.", {
        fileKey: ["Upload the book's PDF"],
      }),
    } as const
  }

  const db = getDb()
  const programIds = [...new Set(data.programIds)]
  const found = await db
    .select({ id: programs.id })
    .from(programs)
    .where(inArray(programs.id, programIds))
  if (found.length !== programIds.length) {
    return { ok: false, error: failure("Choose valid programs.", { programIds: ["Choose valid programs"] }) } as const
  }

  return { ok: true, data: { ...data, programIds } } as const
}

function toRow(data: LibraryItemInput) {
  const isFile = data.kind === "FILE"
  return {
    title: data.title,
    author: data.author || null,
    description: data.description || null,
    coverUrl: data.coverUrl || null,
    kind: data.kind,
    fileKey: isFile ? data.fileKey || null : null,
    fileName: isFile ? data.fileName || null : null,
    externalUrl: isFile ? null : data.externalUrl || null,
    source: data.source || null,
    copyrightNote: data.copyrightNote || null,
    status: data.status,
  }
}

async function replacePrograms(itemId: string, programIds: string[]) {
  const db = getDb()
  await db.delete(libraryItemPrograms).where(eq(libraryItemPrograms.itemId, itemId))
  await db.insert(libraryItemPrograms).values(programIds.map((programId) => ({ itemId, programId })))
}

export async function createLibraryItemAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  let createdId: string
  try {
    const admin = await requireActionRole("ADMIN")
    const result = await parseItem(formData)
    if (!result.ok) return result.error

    const db = getDb()
    const [created] = await db
      .insert(libraryItems)
      .values({ ...toRow(result.data), createdBy: admin.id })
      .returning({ id: libraryItems.id })
    createdId = created.id
    await replacePrograms(createdId, result.data.programIds)
    revalidateLibrary()
  } catch (error) {
    return toActionError(error)
  }
  redirect(`/admin/library/${createdId}`)
}

export async function updateLibraryItemAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await requireActionRole("ADMIN")
    const id = String(formData.get("id") ?? "")
    if (!id) return failure("Missing library item id.")
    const result = await parseItem(formData)
    if (!result.ok) return result.error

    const db = getDb()
    const [existing] = await db.select().from(libraryItems).where(eq(libraryItems.id, id)).limit(1)
    if (!existing) return failure("Library item not found.")

    const row = toRow(result.data)
    await db
      .update(libraryItems)
      .set({ ...row, updatedAt: new Date() })
      .where(eq(libraryItems.id, id))
    await replacePrograms(id, result.data.programIds)

    // Remove files that are no longer referenced.
    if (existing.fileKey && existing.fileKey !== row.fileKey) await safeDelete(existing.fileKey)
    const oldCover = coverKeyFromUrl(existing.coverUrl)
    if (oldCover && oldCover !== coverKeyFromUrl(row.coverUrl)) await safeDelete(oldCover)

    revalidateLibrary(id)
    return success("Library item saved.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function setLibraryItemStatusAction(
  id: string,
  status: PublishStatus
): Promise<ActionState> {
  try {
    await requireActionRole("ADMIN")
    const db = getDb()
    await db.update(libraryItems).set({ status, updatedAt: new Date() }).where(eq(libraryItems.id, id))
    revalidateLibrary(id)
    return success(status === "PUBLISHED" ? "Item published." : "Item updated.")
  } catch (error) {
    return toActionError(error)
  }
}

export async function deleteLibraryItemAction(id: string): Promise<ActionState> {
  try {
    await requireActionRole("ADMIN")
    const db = getDb()
    const [existing] = await db.select().from(libraryItems).where(eq(libraryItems.id, id)).limit(1)
    if (!existing) return failure("Library item not found.")
    await db.delete(libraryItems).where(eq(libraryItems.id, id))
    await safeDelete(existing.fileKey)
    await safeDelete(coverKeyFromUrl(existing.coverUrl))
    revalidateLibrary()
  } catch (error) {
    return toActionError(error)
  }
  redirect("/admin/library")
}
