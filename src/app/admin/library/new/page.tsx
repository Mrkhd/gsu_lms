import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import { LibraryItemForm } from "@/components/admin/library-item-form"
import { PageHeader } from "@/components/dashboard-shell"
import { Button } from "@/components/ui/button"
import { requireAdmin } from "@/lib/auth/server"
import { getLibraryProgramOptions } from "@/lib/queries"

export const metadata = { title: "Add library item" }

export default async function NewLibraryItemPage() {
  await requireAdmin()
  const programs = await getLibraryProgramOptions()

  return (
    <div>
      <Button asChild variant="ghost" size="sm" className="mb-3">
        <Link href="/admin/library">
          <ArrowLeft />
          Back to e-library
        </Link>
      </Button>
      <PageHeader
        title="Add library item"
        description="Upload a book GSU holds the rights to, or link to one hosted elsewhere."
      />
      <LibraryItemForm
        mode="create"
        defaultValues={{
          title: "",
          author: "",
          description: "",
          coverUrl: "",
          kind: "FILE",
          fileKey: "",
          fileName: "",
          externalUrl: "",
          source: "",
          copyrightNote: "",
          status: "DRAFT",
          programIds: [],
        }}
        programs={programs}
      />
    </div>
  )
}
