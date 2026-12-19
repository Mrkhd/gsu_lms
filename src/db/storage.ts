import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, extname, normalize, resolve, sep } from "node:path"

export type UploadBody = ArrayBuffer | ArrayBufferView | string | Blob

/**
 * The only file types the app stores and serves, keyed by extension. The type is always
 * derived from the extension on the server, never from what the uploading browser claims,
 * so an uploaded .html/.svg/.js file can never be served as something a browser executes.
 */
const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".txt": "text/plain",
  ".zip": "application/zip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
}

/** Extensions accepted for upload (see CONTENT_TYPES). */
export const UPLOAD_EXTENSIONS = Object.keys(CONTENT_TYPES)

/** Types a browser may display inline; everything else is served as a download. */
const INLINE_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
])

export function contentTypeFor(fileName: string): string | null {
  return CONTENT_TYPES[extname(fileName).toLowerCase()] ?? null
}

export function isInlineType(contentType: string): boolean {
  return INLINE_TYPES.has(contentType)
}

export function resolveMediaDir(): string {
  return resolve(process.env.MEDIA_DIR ?? "./data/media")
}

function resolveKeyPath(key: string) {
  const base = resolveMediaDir()
  const safeKey = normalize(key).replace(/^([.]{1,2}[/\\])+/, "")
  const target = resolve(base, safeKey)
  if (target !== base && !target.startsWith(base + sep)) {
    throw new Error("Invalid media key")
  }
  return target
}

function metaPath(filePath: string) {
  return `${filePath}.meta.json`
}

async function toBuffer(body: UploadBody): Promise<Buffer> {
  if (typeof body === "string") return Buffer.from(body)
  if (body instanceof ArrayBuffer) return Buffer.from(body)
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  }
  return Buffer.from(await body.arrayBuffer())
}

/**
 * Stores an object on disk and returns its key. The stored type comes from the key's
 * extension; keys with an extension outside CONTENT_TYPES are rejected.
 */
export async function putObject(key: string, body: UploadBody): Promise<string> {
  const contentType = contentTypeFor(key)
  if (!contentType) throw new Error(`Unsupported file type: ${extname(key) || "no extension"}`)
  const filePath = resolveKeyPath(key)
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, await toBuffer(body))
  writeFileSync(metaPath(filePath), JSON.stringify({ contentType }))
  return key
}

export function objectExists(key: string): boolean {
  return existsSync(resolveKeyPath(key))
}

export async function deleteObject(key: string): Promise<void> {
  const filePath = resolveKeyPath(key)
  for (const target of [filePath, metaPath(filePath)]) {
    try {
      unlinkSync(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
  }
}

export type StoredObject = {
  body: Uint8Array
  contentType: string
  etag: string
  size: number
}

export async function getObject(key: string): Promise<StoredObject | null> {
  const filePath = resolveKeyPath(key)
  if (!existsSync(filePath)) return null

  const stats = statSync(filePath)
  const body = readFileSync(filePath)

  // Always from the extension: older uploads stored the browser-supplied type in the
  // sidecar, which could be text/html, so the sidecar is no longer trusted.
  const contentType = contentTypeFor(filePath) ?? "application/octet-stream"

  return {
    body,
    contentType,
    etag: `"${stats.size}-${Math.floor(stats.mtimeMs)}"`,
    size: stats.size,
  }
}

/** Builds a stable, collision-resistant key such as `lessons/<uuid>-intro.mp4`. */
export function mediaKey(prefix: string, filename: string): string {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_")
  return `${prefix}/${crypto.randomUUID()}-${safe}`
}

/** URL served by the authenticated media route (`/media/[...key]`). */
export function mediaUrl(key: string): string {
  return `/media/${key}`
}
