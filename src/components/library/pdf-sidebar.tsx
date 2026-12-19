"use client"

import * as React from "react"
import { ChevronRight, X } from "lucide-react"
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export type OutlineNode = {
  id: string
  title: string
  page: number | null
  items: OutlineNode[]
}

type RawOutlineItem = {
  title: string
  dest: string | unknown[] | null
  items: RawOutlineItem[]
}

async function destToPage(doc: PDFDocumentProxy, dest: RawOutlineItem["dest"]) {
  try {
    const explicit = typeof dest === "string" ? await doc.getDestination(dest) : dest
    if (!Array.isArray(explicit) || explicit.length === 0) return null
    const ref = explicit[0]
    if (typeof ref === "number") return ref + 1
    if (ref && typeof ref === "object") {
      return (await doc.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0])) + 1
    }
  } catch {
    // broken destination: show the entry without a page
  }
  return null
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

/** Some PDFs store bookmark titles with HTML entities (e.g. `&#xA0;`). */
function cleanTitle(title: string | undefined) {
  return (title ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\s+/g, " ")
    .trim()
}

/** Reads the PDF's bookmarks (table of contents) and resolves each to a page number. */
export async function loadOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
  let raw: RawOutlineItem[] | null = null
  try {
    raw = (await doc.getOutline()) as RawOutlineItem[] | null
  } catch {
    return []
  }
  if (!raw) return []

  const build = (items: RawOutlineItem[], parent: string): Promise<OutlineNode[]> =>
    Promise.all(
      items.map(async (item, index) => {
        const id = parent ? `${parent}/${index}` : String(index)
        return {
          id,
          title: cleanTitle(item.title) || "Untitled",
          page: await destToPage(doc, item.dest),
          items: await build(item.items ?? [], id),
        }
      })
    )
  return build(raw, "")
}

/** The id of the last outline entry (in reading order) starting at or before `page`. */
function activeOutlineId(nodes: OutlineNode[], page: number): string | null {
  let active: string | null = null
  const walk = (list: OutlineNode[]) => {
    for (const node of list) {
      if (node.page !== null && node.page <= page) active = node.id
      walk(node.items)
    }
  }
  walk(nodes)
  return active
}

export function PdfSidebar({
  doc,
  pageSize,
  outline,
  noun = "book",
  tab,
  onTabChange,
  currentPage,
  onSelectPage,
  onClose,
}: {
  doc: PDFDocumentProxy
  pageSize: { width: number; height: number }
  outline: OutlineNode[]
  noun?: string
  tab: "contents" | "pages"
  onTabChange: (tab: "contents" | "pages") => void
  currentPage: number
  onSelectPage: (page: number) => void
  onClose: () => void
}) {
  return (
    <aside className="absolute inset-y-0 left-0 z-20 flex w-72 max-w-[85%] flex-col border-r bg-background shadow-lg md:static md:max-w-none md:shadow-none lg:w-72">
      <div className="flex items-center gap-1 border-b p-1.5">
        <div className="grid flex-1 grid-cols-2 rounded-md bg-muted p-0.5 text-xs font-medium">
          {(["contents", "pages"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onTabChange(value)}
              aria-pressed={tab === value}
              className={cn(
                "rounded px-2 py-1.5 text-muted-foreground transition-colors md:py-1",
                tab === value && "bg-background text-foreground shadow-sm"
              )}
            >
              {value === "contents" ? "Contents" : "Pages"}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-9 sm:size-7"
          aria-label="Close sidebar"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>

      {tab === "contents" ? (
        <OutlinePanel
          outline={outline}
          noun={noun}
          currentPage={currentPage}
          onSelectPage={onSelectPage}
        />
      ) : (
        <ThumbnailPanel
          doc={doc}
          pageSize={pageSize}
          currentPage={currentPage}
          onSelectPage={onSelectPage}
        />
      )}
    </aside>
  )
}

function OutlinePanel({
  outline,
  noun,
  currentPage,
  onSelectPage,
}: {
  outline: OutlineNode[]
  noun: string
  currentPage: number
  onSelectPage: (page: number) => void
}) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  // Explicit open/closed choices; untouched sections open when they hold the current one.
  const [toggled, setToggled] = React.useState<Record<string, boolean>>({})
  const activeId = React.useMemo(() => activeOutlineId(outline, currentPage), [outline, currentPage])

  React.useEffect(() => {
    if (!activeId) return
    containerRef.current
      ?.querySelector(`[data-outline-id="${activeId}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [activeId])

  if (outline.length === 0) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        This {noun} has no table of contents. Use the Pages tab to browse.
      </p>
    )
  }

  const renderNodes = (nodes: OutlineNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      const hasChildren = node.items.length > 0
      const containsActive = activeId?.startsWith(`${node.id}/`) ?? false
      const open = toggled[node.id] ?? containsActive
      const active = node.id === activeId
      return (
        <li key={node.id}>
          <div
            data-outline-id={node.id}
            className={cn(
              "group flex items-center gap-0.5 rounded-md pr-2 text-sm hover:bg-muted",
              active && "bg-primary/10 font-medium text-foreground"
            )}
            style={{ paddingLeft: depth * 12 }}
          >
            {hasChildren ? (
              <button
                type="button"
                aria-label={open ? `Collapse ${node.title}` : `Expand ${node.title}`}
                aria-expanded={open}
                onClick={() => setToggled((prev) => ({ ...prev, [node.id]: !open }))}
                className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              >
                <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
              </button>
            ) : (
              <span className="size-6 shrink-0" />
            )}
            <button
              type="button"
              disabled={node.page === null}
              onClick={() => node.page !== null && onSelectPage(node.page)}
              title={node.title}
              className={cn(
                "flex min-w-0 flex-1 items-baseline gap-2 py-1.5 text-left",
                !active && "text-muted-foreground group-hover:text-foreground"
              )}
            >
              <span className="min-w-0 flex-1 truncate">{node.title}</span>
              {node.page !== null ? (
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {node.page}
                </span>
              ) : null}
            </button>
          </div>
          {hasChildren && open ? <ul>{renderNodes(node.items, depth + 1)}</ul> : null}
        </li>
      )
    })

  return (
    <div ref={containerRef} className="flex-1 overflow-y-auto overscroll-contain p-1.5">
      <ul>{renderNodes(outline, 0)}</ul>
    </div>
  )
}

const THUMB_WIDTH = 112

function ThumbnailPanel({
  doc,
  pageSize,
  currentPage,
  onSelectPage,
}: {
  doc: PDFDocumentProxy
  pageSize: { width: number; height: number }
  currentPage: number
  onSelectPage: (page: number) => void
}) {
  const containerRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    containerRef.current
      ?.querySelector(`[data-thumb="${currentPage}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [currentPage])

  return (
    <div ref={containerRef} className="flex-1 overflow-y-auto overscroll-contain py-3">
      <div className="flex flex-col items-center gap-3">
        {Array.from({ length: doc.numPages }, (_, index) => (
          <Thumbnail
            key={index}
            doc={doc}
            pageNumber={index + 1}
            height={(THUMB_WIDTH * pageSize.height) / pageSize.width}
            active={currentPage === index + 1}
            onSelect={onSelectPage}
            root={containerRef}
          />
        ))}
      </div>
    </div>
  )
}

function Thumbnail({
  doc,
  pageNumber,
  height,
  active,
  onSelect,
  root,
}: {
  doc: PDFDocumentProxy
  pageNumber: number
  height: number
  active: boolean
  onSelect: (page: number) => void
  root: React.RefObject<HTMLDivElement | null>
}) {
  const buttonRef = React.useRef<HTMLButtonElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const [near, setNear] = React.useState(false)
  const [drawn, setDrawn] = React.useState(false)

  React.useEffect(() => {
    const el = buttonRef.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: root.current,
      rootMargin: "100% 0px",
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
        const viewport = page.getViewport({ scale: THUMB_WIDTH / unscaled.width })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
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
        if (!cancelled) setDrawn(true)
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
  }, [doc, pageNumber, near])

  return (
    <button
      ref={buttonRef}
      type="button"
      data-thumb={pageNumber}
      onClick={() => onSelect(pageNumber)}
      aria-label={`Go to page ${pageNumber}`}
      aria-current={active ? "page" : undefined}
      className="flex flex-col items-center gap-1 rounded-md p-1 hover:bg-muted"
    >
      <span
        className={cn(
          "relative block overflow-hidden rounded-sm bg-white shadow-sm ring-offset-2 ring-offset-background",
          active ? "ring-2 ring-primary" : "ring-1 ring-border"
        )}
        style={{ width: THUMB_WIDTH, height }}
      >
        <canvas ref={canvasRef} className="block size-full" />
        {!(near && drawn) ? (
          <span className="absolute inset-0 flex items-center justify-center text-[10px] text-neutral-400">
            {pageNumber}
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          "text-xs tabular-nums",
          active ? "font-medium text-foreground" : "text-muted-foreground"
        )}
      >
        {pageNumber}
      </span>
    </button>
  )
}
