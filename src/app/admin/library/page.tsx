import Link from "next/link"
import { ExternalLink, FileText, Library, Plus } from "lucide-react"

import { ActionButton } from "@/components/action-button"
import { ExportButton } from "@/components/admin/export-button"
import { STATUS_OPTIONS, TableFilters } from "@/components/admin/table-filters"
import { PageHeader } from "@/components/dashboard-shell"
import { EmptyState } from "@/components/empty-state"
import { StatusBadge } from "@/components/status-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { LibraryItemKind, PublishStatus } from "@/db/types"
import { requireAdmin } from "@/lib/auth/server"
import { formatShortDate } from "@/lib/format"
import { getAdminLibraryItems, getLibraryProgramOptions } from "@/lib/queries"
import { deleteLibraryItemAction, setLibraryItemStatusAction } from "@/server/actions/library"

export const metadata = { title: "E-Library" }

const KIND_OPTIONS = [
  { value: "FILE", label: "Hosted PDF" },
  { value: "EXTERNAL", label: "External link" },
]

export default async function AdminLibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireAdmin()
  const params = await searchParams
  const search = typeof params.q === "string" ? params.q : undefined
  const status =
    typeof params.status === "string" && ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(params.status)
      ? (params.status as PublishStatus)
      : undefined
  const kind =
    typeof params.kind === "string" && ["FILE", "EXTERNAL"].includes(params.kind)
      ? (params.kind as LibraryItemKind)
      : undefined
  const programId = typeof params.program === "string" ? params.program : undefined

  const [items, programs] = await Promise.all([
    getAdminLibraryItems({ search, status, kind, programId }),
    getLibraryProgramOptions(),
  ])
  const filtered = Boolean(search || status || kind || programId)

  return (
    <div>
      <PageHeader
        title="E-Library"
        description="Course books and resources. Students only see items linked to their programs."
        actions={
          <div className="flex items-center gap-2">
            <ExportButton type="library" />
            <Button asChild size="sm">
              <Link href="/admin/library/new">
                <Plus />
                Add item
              </Link>
            </Button>
          </div>
        }
      />

      <TableFilters
        basePath="/admin/library"
        searchPlaceholder="Search title or author"
        selects={[
          { key: "status", placeholder: "All statuses", options: STATUS_OPTIONS },
          { key: "kind", placeholder: "All types", options: KIND_OPTIONS },
          {
            key: "program",
            placeholder: "All programs",
            options: programs.map((program) => ({ value: program.id, label: program.title })),
          },
        ]}
      />

      {items.length > 0 ? (
        <div className="overflow-hidden rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Programs</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="max-w-64 overflow-hidden">
                    <Link
                      href={`/admin/library/${item.id}`}
                      className="block truncate font-medium hover:underline"
                    >
                      {item.title}
                    </Link>
                    {item.author ? (
                      <p className="truncate text-xs text-muted-foreground">{item.author}</p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {item.kind === "FILE" ? (
                      <Badge variant="secondary">
                        <FileText />
                        Hosted PDF
                      </Badge>
                    ) : (
                      <Badge variant="outline">
                        <ExternalLink />
                        External
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="max-w-64">
                    <p
                      className="truncate text-sm"
                      title={item.programs.map((program) => program.title).join(", ")}
                    >
                      {item.programs.length === 1
                        ? item.programs[0].title
                        : `${item.programs.length} programs`}
                    </p>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={item.status} />
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {formatShortDate(item.updatedAt)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button asChild variant="ghost" size="sm">
                        <a
                          href={
                            item.kind === "FILE" ? `/library/${item.id}/file` : (item.externalUrl ?? "#")
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Preview
                        </a>
                      </Button>
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/admin/library/${item.id}`}>Edit</Link>
                      </Button>
                      <ActionButton
                        variant="ghost"
                        size="sm"
                        action={setLibraryItemStatusAction.bind(
                          null,
                          item.id,
                          item.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED"
                        )}
                      >
                        {item.status === "PUBLISHED" ? "Unpublish" : "Publish"}
                      </ActionButton>
                      <ActionButton
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        action={deleteLibraryItemAction.bind(null, item.id)}
                        confirm={{
                          title: "Delete this library item?",
                          description:
                            "Students lose access, and any uploaded PDF and cover are permanently deleted.",
                          confirmLabel: "Delete item",
                        }}
                      >
                        Delete
                      </ActionButton>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={Library}
          title={filtered ? "No matching items" : "The library is empty"}
          description="Add course books as hosted PDFs or as links to external sources."
          action={
            <Button asChild>
              <Link href="/admin/library/new">Add item</Link>
            </Button>
          }
        />
      )}
    </div>
  )
}
