import { Library } from "lucide-react"

import { TableFilters } from "@/components/admin/table-filters"
import { PageHeader } from "@/components/dashboard-shell"
import { EmptyState } from "@/components/empty-state"
import { LibraryCard } from "@/components/library-card"
import { requireUser } from "@/lib/auth/server"
import { getLibraryForUser } from "@/lib/queries"

export const metadata = { title: "E-Library" }

export default async function StudentLibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireUser()
  const params = await searchParams
  const search = typeof params.q === "string" ? params.q : undefined
  const programId = typeof params.program === "string" ? params.program : undefined

  const { programs, items } = await getLibraryForUser(user, { search, programId })
  const noPrograms = user.role === "STUDENT" && programs.length === 0

  return (
    <div>
      <PageHeader
        title="E-Library"
        description="Course books and resources for your program."
      />

      {noPrograms ? (
        <EmptyState
          icon={Library}
          title="No library access yet"
          description="The e-library opens once you have an active semester in a program."
        />
      ) : (
        <>
          <TableFilters
            basePath="/dashboard/library"
            searchPlaceholder="Search title or author"
            selects={
              programs.length > 1
                ? [
                    {
                      key: "program",
                      placeholder: "All my programs",
                      options: programs.map((program) => ({
                        value: program.id,
                        label: program.title,
                      })),
                    },
                  ]
                : []
            }
          />
          {items.length > 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {items.map((item) => (
                <LibraryCard key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Library}
              title={search || programId ? "No matching items" : "Nothing here yet"}
              description={
                search || programId
                  ? "Try a different search."
                  : "Books for your program will appear here once they are added."
              }
            />
          )}
        </>
      )}
    </div>
  )
}
