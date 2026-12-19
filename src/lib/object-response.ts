import { isInlineType, type StoredObject } from "@/db/storage"

/**
 * Builds an inline response for a stored object, honouring single-range
 * `Range` requests (needed for video seeking and incremental PDF loading).
 */
export function objectResponse(
  request: Request,
  object: StoredObject,
  options: { cacheControl: string; extraHeaders?: Record<string, string> }
): Response {
  const total = object.size
  const baseHeaders: Record<string, string> = {
    "Content-Type": object.contentType,
    ETag: object.etag,
    "Cache-Control": options.cacheControl,
    "Accept-Ranges": "bytes",
    // Only safe media types render in the browser; anything else downloads.
    "Content-Disposition": isInlineType(object.contentType) ? "inline" : "attachment",
    "X-Content-Type-Options": "nosniff",
    // Even if a file were opened as a document, it gets no scripts and no same-origin access.
    // (PDFs are exempt: Chrome's built-in viewer refuses to render in a sandbox.)
    ...(object.contentType === "application/pdf"
      ? {}
      : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    ...options.extraHeaders,
  }

  const rangeHeader = request.headers.get("range")
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
    if (!match) {
      return new Response("Invalid range", {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      })
    }

    let start = match[1] ? Number(match[1]) : 0
    let end = match[2] ? Number(match[2]) : total - 1

    if (!match[1] && match[2]) {
      const suffix = Number(match[2])
      start = Math.max(0, total - suffix)
      end = total - 1
    }

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      return new Response("Range not satisfiable", {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      })
    }

    end = Math.min(end, total - 1)
    const chunk = object.body.subarray(start, end + 1)
    return new Response(chunk as unknown as BodyInit, {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Length": String(chunk.byteLength),
        "Content-Range": `bytes ${start}-${end}/${total}`,
      },
    })
  }

  return new Response(object.body as unknown as BodyInit, {
    headers: { ...baseHeaders, "Content-Length": String(total) },
  })
}
