import Link from "next/link"
import { BookOpen, ExternalLink } from "lucide-react"

import { Thumbnail } from "@/components/thumbnail"
import { Badge } from "@/components/ui/badge"
import type { LibraryListItem } from "@/lib/queries"

export function externalHost(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return null
  }
}

export function LibraryCard({ item }: { item: LibraryListItem }) {
  const host = item.kind === "EXTERNAL" ? externalHost(item.externalUrl) : null

  return (
    <Link
      href={`/dashboard/library/${item.id}`}
      className="group flex flex-col overflow-hidden rounded-xl border bg-card transition hover:border-primary/40 hover:shadow-sm"
    >
      <Thumbnail
        src={item.coverUrl}
        alt={item.title}
        seed={item.id}
        className="aspect-[3/4] w-full"
        imgClassName="transition group-hover:scale-[1.02]"
      />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div>
          <h3 className="line-clamp-2 text-sm leading-snug font-medium">{item.title}</h3>
          {item.author ? (
            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{item.author}</p>
          ) : null}
        </div>
        <div className="mt-auto flex flex-wrap gap-1.5">
          {item.kind === "FILE" ? (
            <Badge variant="secondary">
              <BookOpen />
              Read online
            </Badge>
          ) : (
            <Badge variant="outline" title={host ?? undefined}>
              <ExternalLink />
              {host ? `External · ${host}` : "External"}
            </Badge>
          )}
        </div>
      </div>
    </Link>
  )
}
