import { z } from "zod"

import { LIBRARY_ITEM_KINDS } from "@/db/types"

export const LIBRARY_FILE_PREFIX = "library/files/"
export const LIBRARY_COVER_PREFIX = "library/covers/"
export const LIBRARY_COVER_ROUTE = "/library/covers/"

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""))

function isHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === "https:"
  } catch {
    return false
  }
}

const programIdsField = z.preprocess(
  (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
  z.array(z.string().min(1)).min(1, "Choose at least one program")
)

export const libraryItemSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200),
    author: optionalText(200),
    description: optionalText(2000),
    coverUrl: optionalText(500).refine(
      (value) => !value || value.startsWith(LIBRARY_COVER_ROUTE) || isHttpsUrl(value),
      "Use an uploaded cover or an https:// image link"
    ),
    kind: z.enum(LIBRARY_ITEM_KINDS),
    fileKey: optionalText(500),
    fileName: optionalText(255),
    externalUrl: optionalText(2000),
    source: optionalText(120),
    copyrightNote: optionalText(500),
    status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
    programIds: programIdsField,
  })
  .superRefine((item, ctx) => {
    if (item.kind === "FILE") {
      if (!item.fileKey || !item.fileKey.startsWith(LIBRARY_FILE_PREFIX)) {
        ctx.addIssue({ code: "custom", message: "Upload the book's PDF", path: ["fileKey"] })
      }
    } else if (!item.externalUrl || !isHttpsUrl(item.externalUrl)) {
      ctx.addIssue({
        code: "custom",
        message: "Enter the external https:// link",
        path: ["externalUrl"],
      })
    }
  })

export type LibraryItemInput = z.infer<typeof libraryItemSchema>
