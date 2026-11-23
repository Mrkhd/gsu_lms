"use client"

/** Loads pdf.js in the browser with its worker configured (once). */
export async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist")
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString()
  }
  return pdfjs
}

/**
 * Renders the first page of a PDF to a JPEG, for use as a library cover.
 * `source` is a local file (just picked by the admin) or a same-origin URL.
 */
export async function renderFirstPageCover(source: File | string, width = 600): Promise<Blob> {
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument(
    typeof source === "string"
      ? { url: source, disableAutoFetch: true, isEvalSupported: false }
      : { data: new Uint8Array(await source.arrayBuffer()), isEvalSupported: false }
  )
  try {
    const doc = await task.promise
    const page = await doc.getPage(1)
    const unscaled = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: width / unscaled.width })
    const canvas = document.createElement("canvas")
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Canvas is not available")
    // JPEG has no transparency: start from white like a printed page.
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: context, viewport }).promise
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not create the cover image"))),
        "image/jpeg",
        0.85
      )
    )
  } finally {
    void task.destroy()
  }
}
