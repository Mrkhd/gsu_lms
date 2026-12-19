"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  Maximize,
  Minimize,
  MoveHorizontal,
  PanelLeft,
  ShieldAlert,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { toast } from "sonner"
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist"

import { PdfSidebar, loadOutline, type OutlineNode } from "@/components/library/pdf-sidebar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { loadPdfjs } from "@/lib/pdfjs"
import { cn } from "@/lib/utils"

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3]
const PAGE_GAP = 16
const SIDE_PADDING = 32

type Size = { width: number; height: number }

/**
 * Read-only PDF reader for the e-library.
 *
 * Pages are drawn onto canvases (no text layer, no browser PDF viewer), so there
 * is no download/print/select UI. Each page carries a faint watermark and a
 * margin footer with the reader's identity, drawn into the canvas pixels. This
 * deters casual copying; it cannot stop screenshots.
 */
export type PdfViewerInfo = {
  author?: string | null
  source?: string | null
  description?: string | null
  copyrightNote?: string | null
}

export function PdfViewer({
  src,
  title,
  watermark,
  backHref,
  info,
  embedded = false,
  noun = "book",
}: {
  src: string
  title: string
  watermark: string
  backHref?: string
  info?: PdfViewerInfo
  /** Fill the parent's height instead of measuring the viewport (for use inside a lesson). */
  embedded?: boolean
  /** What the protected document is called in messages ("book", "document", …). */
  noun?: string
}) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  // Height that fills the window below the reader's top edge (null until measured).
  const [fillHeight, setFillHeight] = React.useState<number | null>(null)

  React.useEffect(() => {
    if (embedded) return
    const measure = () => {
      const el = rootRef.current
      if (!el || document.fullscreenElement) return
      const top = el.getBoundingClientRect().top + window.scrollY
      const bottomGap = window.innerWidth >= 768 ? 24 : 16
      setFillHeight(Math.max(360, Math.floor(window.innerHeight - top - bottomGap)))
    }
    const frame = requestAnimationFrame(measure)
    window.addEventListener("resize", measure)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", measure)
    }
  }, [embedded])
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const pageRefs = React.useRef<(HTMLDivElement | null)[]>([])

  const [doc, setDoc] = React.useState<PDFDocumentProxy | null>(null)
  const [baseSize, setBaseSize] = React.useState<Size | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [containerWidth, setContainerWidth] = React.useState(0)
  const [fitWidth, setFitWidth] = React.useState(true)
  const [manualScale, setManualScale] = React.useState(1)
  const [currentPage, setCurrentPage] = React.useState(1)
  // Text typed into the page box; null while not editing.
  const [pageDraft, setPageDraft] = React.useState<string | null>(null)
  const [fullscreen, setFullscreen] = React.useState(false)
  // Overlay fullscreen for browsers (notably iOS Safari) without the Fullscreen API.
  const [fallbackFullscreen, setFallbackFullscreen] = React.useState(false)
  const isFullscreen = fullscreen || fallbackFullscreen
  const [sidebarOpen, setSidebarOpen] = React.useState(false)
  const [infoOpen, setInfoOpen] = React.useState(false)
  const [sidebarTab, setSidebarTab] = React.useState<"contents" | "pages">("pages")
  const [outline, setOutline] = React.useState<OutlineNode[]>([])
  const currentPageRef = React.useRef(1)

  const numPages = doc?.numPages ?? 0
  // Phones get tighter page margins and gaps so the page fills more of the screen.
  const compact = containerWidth > 0 && containerWidth < 640
  const pageGap = compact ? 10 : PAGE_GAP
  const sidePadding = compact ? 10 : SIDE_PADDING

  // Load the document (range requests: only the pages being read are fetched).
  React.useEffect(() => {
    let cancelled = false
    let destroy: (() => void) | undefined

    ;(async () => {
      try {
        const pdfjs = await loadPdfjs()
        const task = pdfjs.getDocument({
          url: src,
          disableAutoFetch: true,
          rangeChunkSize: 256 * 1024,
          isEvalSupported: false,
        })
        destroy = () => void task.destroy()
        const loaded = await task.promise
        if (cancelled) return
        const first = await loaded.getPage(1)
        const viewport = first.getViewport({ scale: 1 })
        if (cancelled) return
        setBaseSize({ width: viewport.width, height: viewport.height })
        setDoc(loaded)

        // Like Chrome: open the sidebar on wide screens, on the book's contents if it has any.
        const items = await loadOutline(loaded)
        if (cancelled) return
        setOutline(items)
        setSidebarTab(items.length > 0 ? "contents" : "pages")
        // Embedded readers sit beside the course outline, so start closed there.
        setSidebarOpen(!embedded && window.matchMedia("(min-width: 1024px)").matches)
      } catch (err) {
        if (cancelled) return
        const status = (err as { status?: number })?.status
        setError(
          status === 403
            ? `You no longer have access to this ${noun}.`
            : `This ${noun} could not be loaded. Please try again later.`
        )
      }
    })()

    return () => {
      cancelled = true
      destroy?.()
    }
  }, [src, noun, embedded])

  // Track the available width for "fit width".
  React.useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fitScale =
    baseSize && containerWidth
      ? Math.max(0.25, Math.min(3, (containerWidth - sidePadding) / baseSize.width))
      : 1
  const scale = fitWidth ? fitScale : manualScale

  // Current page = the page occupying the middle of the viewport.
  const onScroll = React.useCallback(() => {
    const container = scrollRef.current
    if (!container) return
    const middle = container.scrollTop + container.clientHeight / 2
    let page = 1
    for (let i = 0; i < pageRefs.current.length; i++) {
      const el = pageRefs.current[i]
      if (el && el.offsetTop <= middle) page = i + 1
    }
    currentPageRef.current = page
    setCurrentPage(page)
  }, [])

  const goToPage = React.useCallback(
    (page: number) => {
      if (!numPages) return
      const target = Math.min(Math.max(1, page), numPages)
      const el = pageRefs.current[target - 1]
      if (el && scrollRef.current) {
        scrollRef.current.scrollTo({ top: el.offsetTop - pageGap / 2 })
      }
      currentPageRef.current = target
      setCurrentPage(target)
    },
    [numPages, pageGap]
  )

  // Keep the reading position whenever the page size changes (zoom, fit width,
  // sidebar opening/closing, window resize).
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => goToPage(currentPageRef.current))
    return () => cancelAnimationFrame(frame)
  }, [scale, goToPage])

  const changeScale = (next: { fit: boolean; scale?: number }) => {
    setFitWidth(next.fit)
    if (next.scale !== undefined) setManualScale(next.scale)
  }

  const selectFromSidebar = (page: number) => {
    goToPage(page)
    if (window.matchMedia("(max-width: 767px)").matches) setSidebarOpen(false)
  }

  const zoom = (direction: 1 | -1) => {
    const current = scale
    const next =
      direction === 1
        ? (ZOOM_STEPS.find((step) => step > current + 0.01) ?? ZOOM_STEPS.at(-1)!)
        : ([...ZOOM_STEPS].reverse().find((step) => step < current - 0.01) ?? ZOOM_STEPS[0])
    changeScale({ fit: false, scale: next })
  }

  const toggleFullscreen = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {})
      return
    }
    if (fallbackFullscreen) {
      setFallbackFullscreen(false)
      return
    }
    const el = rootRef.current
    if (el && document.fullscreenEnabled && typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen()
        return
      } catch {
        // Not allowed (e.g. iOS Safari): fall through to the CSS overlay.
      }
    }
    setFallbackFullscreen(true)
  }

  React.useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current)
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  // Lock page scrolling while the CSS fullscreen overlay is open.
  React.useEffect(() => {
    if (!fallbackFullscreen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = previous
    }
  }, [fallbackFullscreen])

  // Block the save/print shortcuts while the reader is open.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      if (key === "escape") {
        setInfoOpen(false)
        setFallbackFullscreen(false)
      }
      if ((event.ctrlKey || event.metaKey) && (key === "s" || key === "p")) {
        event.preventDefault()
        toast.info(`Downloading and printing are disabled for this ${noun}.`)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [noun])

  const onReaderKeyDown = (event: React.KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement) return
    if (event.key === "ArrowRight" || (event.key === "ArrowDown" && event.altKey)) {
      event.preventDefault()
      goToPage(currentPage + 1)
    } else if (event.key === "ArrowLeft" || (event.key === "ArrowUp" && event.altKey)) {
      event.preventDefault()
      goToPage(currentPage - 1)
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault()
      zoom(1)
    } else if (event.key === "-") {
      event.preventDefault()
      zoom(-1)
    }
  }

  return (
    <div
      ref={rootRef}
      data-protected-content
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      className={cn(
        "flex flex-col overflow-hidden bg-muted select-none",
        isFullscreen
          ? "h-dvh w-screen"
          : embedded
            ? "h-full min-h-0"
            : "h-[calc(100dvh-7rem)] min-h-[360px] rounded-xl border",
        fallbackFullscreen && "fixed inset-0 z-50"
      )}
      style={!embedded && !isFullscreen && fillHeight ? { height: fillHeight } : undefined}
    >
      {/* Toolbar */}
      <div className="relative z-30 flex flex-wrap items-center gap-x-1 gap-y-1.5 border-b bg-background px-1.5 py-1.5 sm:flex-nowrap sm:px-2 sm:py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5">
          {backHref ? (
            <Button asChild variant="ghost" size="icon" className="size-9 sm:size-7">
              <Link href={backHref} aria-label="Back to e-library" title="Back to e-library">
                <ArrowLeft />
              </Link>
            </Button>
          ) : null}
          <Button
            variant={sidebarOpen ? "secondary" : "ghost"}
            size="icon"
            className="size-9 sm:size-7"
            aria-label={sidebarOpen ? "Hide sidebar" : "Show contents and pages"}
            aria-pressed={sidebarOpen}
            title={sidebarOpen ? "Hide sidebar" : "Contents and pages"}
            disabled={!doc}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <PanelLeft />
          </Button>
          <h1
            className="min-w-0 flex-1 truncate px-1 text-start text-sm font-medium sm:text-center"
            title={title}
          >
            {title}
          </h1>
          <Button
            variant={infoOpen ? "secondary" : "ghost"}
            size="icon"
            className="size-9 sm:size-7"
            aria-label={`About this ${noun}`}
            aria-expanded={infoOpen}
            title={`About this ${noun}`}
            onClick={() => setInfoOpen((open) => !open)}
          >
            <Info />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-9 sm:size-7"
            aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
            title={isFullscreen ? "Exit full screen" : "Full screen"}
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen ? <Minimize /> : <Maximize />}
          </Button>
        </div>

        {infoOpen ? (
          <div
            role="dialog"
            aria-label={`About this ${noun}`}
            className="absolute top-full right-2 z-30 mt-1 w-80 max-w-[calc(100%-1rem)] space-y-2 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-md"
          >
            <p className="font-medium leading-snug">{title}</p>
            {info?.author ? <p className="text-muted-foreground">{info.author}</p> : null}
            {info?.source ? <p className="text-xs text-muted-foreground">{info.source}</p> : null}
            {info?.description ? (
              <p className="max-h-48 overflow-y-auto whitespace-pre-line text-muted-foreground">
                {info.description}
              </p>
            ) : null}
            {info?.copyrightNote ? (
              <p className="text-xs text-muted-foreground">{info.copyrightNote}</p>
            ) : null}
            <p className="flex gap-1.5 border-t pt-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              For your personal study only. Pages are marked with your name; do not copy or
              share this {noun}.
            </p>
          </div>
        ) : null}

        <div className="order-last flex w-full items-center justify-between gap-1 border-t pt-1.5 sm:order-none sm:w-auto sm:border-t-0 sm:border-l sm:pl-1.5 sm:pt-0">
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="size-9 sm:size-7"
              aria-label="Previous page"
              disabled={!numPages || currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
            >
              <ChevronLeft />
            </Button>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                const value = Number(pageDraft)
                if (pageDraft && Number.isFinite(value)) goToPage(value)
                setPageDraft(null)
              }}
              className="flex items-center gap-1 text-sm"
            >
              <Input
                value={pageDraft ?? String(currentPage)}
                onChange={(event) => setPageDraft(event.target.value.replace(/\D/g, ""))}
                onBlur={() => setPageDraft(null)}
                inputMode="numeric"
                aria-label="Page number"
                className="h-9 w-11 px-1 text-center text-base tabular-nums sm:h-7 sm:w-12 sm:text-sm"
                disabled={!numPages}
              />
              <span className="text-xs text-muted-foreground tabular-nums sm:text-sm">
                / {numPages || "–"}
              </span>
            </form>
            <Button
              variant="ghost"
              size="icon"
              className="size-9 sm:size-7"
              aria-label="Next page"
              disabled={!numPages || currentPage >= numPages}
              onClick={() => goToPage(currentPage + 1)}
            >
              <ChevronRight />
            </Button>
          </div>

          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="size-9 sm:size-7"
              aria-label="Zoom out"
              disabled={!doc}
              onClick={() => zoom(-1)}
            >
              <ZoomOut />
            </Button>
            <span className="w-9 text-center text-xs text-muted-foreground tabular-nums sm:w-12 sm:text-sm">
              {Math.round(scale * 100)}%
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="size-9 sm:size-7"
              aria-label="Zoom in"
              disabled={!doc}
              onClick={() => zoom(1)}
            >
              <ZoomIn />
            </Button>
            <Button
              variant={fitWidth ? "secondary" : "ghost"}
              size="icon"
              className="size-9 sm:size-7"
              aria-label="Fit to width"
              aria-pressed={fitWidth}
              title="Fit to width"
              disabled={!doc}
              onClick={() => changeScale({ fit: true })}
            >
              <MoveHorizontal />
            </Button>
          </div>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1">
      {doc && baseSize && sidebarOpen ? (
        <>
          <button
            type="button"
            aria-label="Close sidebar"
            className="absolute inset-0 z-10 bg-black/40 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <PdfSidebar
            doc={doc}
            pageSize={baseSize}
            noun={noun}
            outline={outline}
            tab={sidebarTab}
            onTabChange={setSidebarTab}
            currentPage={currentPage}
            onSelectPage={selectFromSidebar}
            onClose={() => setSidebarOpen(false)}
          />
        </>
      ) : null}

      {/* Pages */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onKeyDown={onReaderKeyDown}
        tabIndex={0}
        aria-label={`${title} — reader`}
        className="relative min-w-0 flex-1 overflow-auto overscroll-contain outline-none"
      >
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <ShieldAlert className="size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{error}</p>
          </div>
        ) : !doc || !baseSize ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Opening {noun}…
          </div>
        ) : (
          <div
            className="flex flex-col items-center"
            style={{ gap: pageGap, padding: `${pageGap}px ${sidePadding / 2}px` }}
          >
            {Array.from({ length: numPages }, (_, index) => (
              <PdfPage
                key={index}
                ref={(el) => {
                  pageRefs.current[index] = el
                }}
                doc={doc}
                pageNumber={index + 1}
                scale={scale}
                fallbackSize={baseSize}
                watermark={watermark}
                root={scrollRef}
              />
            ))}
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

function drawWatermark(canvas: HTMLCanvasElement, text: string, pixelScale: number) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)

  // 1) A few large, very faint diagonal marks: enough to identify a leaked
  //    screenshot without muddying the text underneath.
  const fontSize = Math.max(12, 18 * pixelScale)
  ctx.font = `500 ${fontSize}px system-ui, sans-serif`
  ctx.fillStyle = "rgba(128, 128, 128, 0.07)"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  const stepX = ctx.measureText(text).width + 240 * pixelScale
  const stepY = 300 * pixelScale
  const diagonal = Math.hypot(canvas.width, canvas.height)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(-Math.PI / 6)
  let row = 0
  for (let y = -diagonal / 2; y < diagonal / 2; y += stepY, row++) {
    const offset = row % 2 ? stepX / 2 : 0
    for (let x = -diagonal / 2 - offset; x < diagonal / 2 + stepX; x += stepX) {
      ctx.fillText(text, x, y)
    }
  }

  // 2) A small, readable line in the bottom margin.
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const footerSize = Math.max(8, 7 * pixelScale)
  ctx.font = `${footerSize}px system-ui, sans-serif`
  ctx.fillStyle = "rgba(110, 110, 110, 0.55)"
  ctx.textAlign = "right"
  ctx.textBaseline = "alphabetic"
  ctx.fillText(`Licensed to ${text}`, canvas.width - 10 * pixelScale, canvas.height - 8 * pixelScale)
  ctx.restore()
}

const PdfPage = React.forwardRef<
  HTMLDivElement,
  {
    doc: PDFDocumentProxy
    pageNumber: number
    scale: number
    fallbackSize: Size
    watermark: string
    root: React.RefObject<HTMLDivElement | null>
  }
>(function PdfPage({ doc, pageNumber, scale, fallbackSize, watermark, root }, forwardedRef) {
  const wrapperRef = React.useRef<HTMLDivElement | null>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  // Unscaled page size (PDF points); falls back to page 1's size until loaded.
  const [base, setBase] = React.useState<Size>(fallbackSize)
  const [near, setNear] = React.useState(false)
  // Scale the canvas was last drawn at; the page number shows until it matches.
  const [renderedScale, setRenderedScale] = React.useState<number | null>(null)
  const rendered = near && renderedScale === scale

  const setRefs = (el: HTMLDivElement | null) => {
    wrapperRef.current = el
    if (typeof forwardedRef === "function") forwardedRef(el)
    else if (forwardedRef) forwardedRef.current = el
  }

  // Only render pages close to the viewport; release the rest to save memory.
  React.useEffect(() => {
    const el = wrapperRef.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: root.current,
      rootMargin: "150% 0px",
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [root])

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!near) {
      canvas.width = 0
      canvas.height = 0
      return
    }

    let cancelled = false
    let task: RenderTask | null = null
    ;(async () => {
      try {
        const page = await doc.getPage(pageNumber)
        if (cancelled) return
        const unscaled = page.getViewport({ scale: 1 })
        setBase({ width: unscaled.width, height: unscaled.height })
        const viewport = page.getViewport({ scale })
        // Render a little above the screen density so text stays crisp on 1x screens.
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 3)
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        const context = canvas.getContext("2d")
        if (!context) return
        task = page.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        })
        await task.promise
        if (cancelled) return
        drawWatermark(canvas, watermark, scale * dpr)
        setRenderedScale(scale)
      } catch (error) {
        if ((error as { name?: string })?.name !== "RenderingCancelledException") {
          console.error(error)
        }
      }
    })()

    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, pageNumber, scale, near, watermark])

  return (
    <div
      ref={setRefs}
      data-page={pageNumber}
      className="relative shrink-0 bg-white shadow-sm"
      style={{ width: base.width * scale, height: base.height * scale }}
      aria-label={`Page ${pageNumber}`}
    >
      <canvas ref={canvasRef} className="block size-full" />
      {!rendered ? (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-neutral-400">
          {pageNumber}
        </div>
      ) : null}
    </div>
  )
})
