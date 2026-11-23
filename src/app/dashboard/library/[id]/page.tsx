import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ExternalLink, ShieldCheck } from "lucide-react"

import { PdfViewer } from "@/components/library/pdf-viewer"
import { externalHost } from "@/components/library-card"
import { Thumbnail } from "@/components/thumbnail"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { canAccessLibraryItem } from "@/lib/access"
import { requireUser } from "@/lib/auth/server"
import { formatShortDate, fullName } from "@/lib/format"
import { getLibraryItem } from "@/lib/queries"

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const item = await getLibraryItem(id)
  return { title: item ? `${item.title} · E-Library` : "E-Library" }
}

export default async function LibraryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser()
  const { id } = await params
  const item = await getLibraryItem(id)

  // Items outside the student's programs look exactly like missing ones.
  if (!item || !(await canAccessLibraryItem(user, item))) notFound()

  const host = externalHost(item.externalUrl)
  const isReader = item.kind === "FILE" && item.hasFile
  const watermark = `${fullName(user, user.email)} · ${user.email} · ${formatShortDate(new Date())}`

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <Button asChild variant="ghost" size="icon-sm" className="mt-0.5 shrink-0">
          <Link href="/dashboard/library" aria-label="Back to e-library">
            <ArrowLeft />
          </Link>
        </Button>
        {!isReader ? (
          <Thumbnail
            src={item.coverUrl}
            alt={item.title}
            seed={item.id}
            className="aspect-[3/4] w-24 shrink-0 rounded-lg border"
          />
        ) : null}
        <div className="min-w-0 flex-1 space-y-1.5">
          <h1 className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl">
            {item.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {item.author ? <span>{item.author}</span> : null}
            {item.source ? <Badge variant="outline">{item.source}</Badge> : null}
            {item.kind === "EXTERNAL" && host ? (
              <Badge variant="outline">
                <ExternalLink />
                Hosted by {host}
              </Badge>
            ) : null}
          </div>
          {item.description ? (
            <details className="group max-w-3xl text-sm text-muted-foreground">
              <summary className="cursor-pointer list-none text-xs font-medium text-foreground/80 hover:underline">
                <span className="group-open:hidden">About this book</span>
                <span className="hidden group-open:inline">Hide details</span>
              </summary>
              <p className="mt-1.5 whitespace-pre-line">{item.description}</p>
              {item.copyrightNote ? <p className="mt-1.5 text-xs">{item.copyrightNote}</p> : null}
            </details>
          ) : item.copyrightNote ? (
            <p className="text-xs text-muted-foreground">{item.copyrightNote}</p>
          ) : null}
        </div>
      </div>

      {isReader ? (
        <div className="space-y-2">
          <PdfViewer src={`/library/${item.id}/file`} title={item.title} watermark={watermark} />
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 shrink-0" />
            For your personal study only. Pages are marked with your name; do not copy or share
            this book.
          </p>
        </div>
      ) : null}

      {item.kind === "EXTERNAL" && item.externalUrl ? (
        <Card>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              This resource is published outside GSU Postgraduate
              {host ? ` on ${host}` : ""}. It opens in a new tab.
            </p>
            <Button asChild>
              <a href={item.externalUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink />
                Open resource
              </a>
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
