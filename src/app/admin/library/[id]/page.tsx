import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { ActionButton } from "@/components/action-button"
import { LibraryItemForm } from "@/components/admin/library-item-form"
import { PageHeader } from "@/components/dashboard-shell"
import { StatusBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { requireAdmin } from "@/lib/auth/server"
import { getLibraryItemForEdit, getLibraryProgramOptions } from "@/lib/queries"
import { setLibraryItemStatusAction } from "@/server/actions/library"

export const metadata = { title: "Edit library item" }

export default async function EditLibraryItemPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin()
  const { id } = await params
  const [item, programs] = await Promise.all([getLibraryItemForEdit(id), getLibraryProgramOptions()])
  if (!item) notFound()

  return (
    <div>
      <Button asChild variant="ghost" size="sm" className="mb-3">
        <Link href="/admin/library">
          <ArrowLeft />
          Back to e-library
        </Link>
      </Button>
      <PageHeader
        title={item.title}
        description="Update the item, its content and which programs can use it."
        actions={
          <>
            <StatusBadge status={item.status} />
            <ActionButton
              size="sm"
              variant="outline"
              action={setLibraryItemStatusAction.bind(
                null,
                item.id,
                item.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED"
              )}
            >
              {item.status === "PUBLISHED" ? "Unpublish" : "Publish"}
            </ActionButton>
          </>
        }
      />
      <LibraryItemForm
        key={item.updatedAt.getTime()}
        mode="edit"
        itemId={item.id}
        defaultValues={{
          title: item.title,
          author: item.author ?? "",
          description: item.description ?? "",
          coverUrl: item.coverUrl ?? "",
          kind: item.kind,
          fileKey: item.fileKey ?? "",
          fileName: item.fileName ?? "",
          externalUrl: item.externalUrl ?? "",
          source: item.source ?? "",
          copyrightNote: item.copyrightNote ?? "",
          status: item.status,
          programIds: item.programIds,
        }}
        programs={programs}
      />
    </div>
  )
}
