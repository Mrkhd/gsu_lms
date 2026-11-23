"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Controller, useForm } from "react-hook-form"
import { ExternalLink, FileImage, FileText, Loader2, Search, Upload, X } from "lucide-react"
import { toast } from "sonner"

import { FormError } from "@/components/form-error"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { idleState, type ActionState } from "@/lib/action-utils"
import { renderFirstPageCover } from "@/lib/pdfjs"
import { cn } from "@/lib/utils"
import {
  createLibraryItemAction,
  updateLibraryItemAction,
  uploadLibraryAssetAction,
} from "@/server/actions/library"

export type LibraryItemFormValues = {
  title: string
  author: string
  description: string
  coverUrl: string
  kind: "FILE" | "EXTERNAL"
  fileKey: string
  fileName: string
  externalUrl: string
  source: string
  copyrightNote: string
  status: string
  programIds: string[]
}

/** Matches `serverActions.bodySizeLimit` / `proxyClientMaxBodySize` in next.config.ts (minus form overhead). */
const MAX_UPLOAD_BYTES = 99 * 1024 * 1024

const FIELDS: (keyof LibraryItemFormValues)[] = [
  "title",
  "author",
  "description",
  "coverUrl",
  "kind",
  "fileKey",
  "fileName",
  "externalUrl",
  "source",
  "copyrightNote",
  "status",
]

function AssetUpload({
  target,
  accept,
  label,
  onUploaded,
}: {
  target: "file" | "cover"
  accept: string
  label: string
  onUploaded: (data: { key: string; url: string | null; fileName: string }, file: File) => void
}) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [pending, startTransition] = React.useTransition()

  const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error("This file is larger than 100 MB. Compress it or split it before uploading.")
      if (inputRef.current) inputRef.current.value = ""
      return
    }
    const formData = new FormData()
    formData.set("file", file)
    formData.set("target", target)
    startTransition(async () => {
      const result = await uploadLibraryAssetAction(idleState, formData)
      if (result.status === "error") toast.error(result.message)
      if (result.status === "success" && result.data) {
        toast.success(result.message)
        onUploaded(result.data, file)
      }
      if (inputRef.current) inputRef.current.value = ""
    })
  }

  return (
    <>
      <input ref={inputRef} type="file" hidden accept={accept} onChange={onChange} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => inputRef.current?.click()}
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Upload />}
        {pending ? "Uploading…" : label}
      </Button>
    </>
  )
}

export function LibraryItemForm({
  mode,
  itemId,
  defaultValues,
  programs,
}: {
  mode: "create" | "edit"
  itemId?: string
  defaultValues: LibraryItemFormValues
  programs: { id: string; title: string; status: string }[]
}) {
  const form = useForm<LibraryItemFormValues>({ defaultValues })
  const router = useRouter()
  const [state, setState] = React.useState<ActionState>(idleState)
  const [pending, startTransition] = React.useTransition()
  const [programQuery, setProgramQuery] = React.useState("")
  // The PDF picked in this session (lets us draw its first page without a download).
  const [localPdf, setLocalPdf] = React.useState<File | null>(null)
  // True while the cover is one we generated, so a new PDF may replace it.
  const [coverIsAuto, setCoverIsAuto] = React.useState(false)
  const [generatingCover, startCoverTransition] = React.useTransition()

  const kind = form.watch("kind")
  const fileName = form.watch("fileName")
  const fileKey = form.watch("fileKey")
  const coverUrl = form.watch("coverUrl")
  const selected = form.watch("programIds")
  const filteredPrograms = programs.filter((program) =>
    program.title.toLowerCase().includes(programQuery.trim().toLowerCase())
  )

  const savedPdfUrl =
    itemId && defaultValues.kind === "FILE" && defaultValues.fileKey && fileKey === defaultValues.fileKey
      ? `/library/${itemId}/file`
      : null
  const coverSource = localPdf ?? savedPdfUrl

  const generateCover = (source: File | string, { quiet = false } = {}) => {
    startCoverTransition(async () => {
      try {
        const blob = await renderFirstPageCover(source)
        const formData = new FormData()
        formData.set("file", new File([blob], "cover.jpg", { type: "image/jpeg" }))
        formData.set("target", "cover")
        const result = await uploadLibraryAssetAction(idleState, formData)
        if (result.status !== "success" || !result.data?.url) {
          throw new Error(result.status === "error" ? result.message : "Upload failed")
        }
        form.setValue("coverUrl", result.data.url, { shouldDirty: true })
        setCoverIsAuto(true)
        if (!quiet) toast.success("Cover created from the first page.")
      } catch {
        toast.error("Couldn't create a cover from the first page. You can upload one instead.")
      }
    })
  }

  const onSubmit = form.handleSubmit((values) => {
    const formData = new FormData()
    for (const key of FIELDS) formData.set(key, String(values[key] ?? ""))
    values.programIds.forEach((id) => formData.append("programIds", id))
    if (itemId) formData.set("id", itemId)

    startTransition(async () => {
      const result =
        mode === "create"
          ? await createLibraryItemAction(idleState, formData)
          : await updateLibraryItemAction(idleState, formData)
      setState(result)
      if (result.status === "success") {
        toast.success(result.message)
        router.refresh()
      }
      if (result.status === "error" && result.fieldErrors) {
        for (const [field, messages] of Object.entries(result.fieldErrors)) {
          form.setError(field as keyof LibraryItemFormValues, { message: messages[0] })
        }
      }
    })
  })

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-6">
        <FormError state={state} />

        <Card>
          <CardHeader>
            <CardTitle>Book details</CardTitle>
            <CardDescription>What students see in the e-library.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Title</FormLabel>
                    <FormControl>
                      <Input placeholder="Principles of Epidemiology" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="author"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Author(s)</FormLabel>
                    <FormControl>
                      <Input placeholder="Optional" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea rows={4} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="coverUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Cover image</FormLabel>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                    {generatingCover ? (
                      <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded-md border bg-muted">
                        <Loader2 className="size-4 animate-spin text-muted-foreground" />
                      </div>
                    ) : coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coverUrl}
                        alt="Cover preview"
                        className="h-28 w-20 shrink-0 rounded-md border object-cover"
                      />
                    ) : null}
                    <div className="flex flex-1 flex-col gap-2">
                      <FormControl>
                        <Input
                          placeholder="https://… or upload an image"
                          {...field}
                          onChange={(event) => {
                            setCoverIsAuto(false)
                            field.onChange(event)
                          }}
                        />
                      </FormControl>
                      <div className="flex flex-wrap gap-2">
                        {kind === "FILE" ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!coverSource || generatingCover}
                            title={coverSource ? undefined : "Upload the book's PDF first"}
                            onClick={() => coverSource && generateCover(coverSource)}
                          >
                            {generatingCover ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <FileImage />
                            )}
                            Use first page
                          </Button>
                        ) : null}
                        <AssetUpload
                          target="cover"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          label="Upload cover"
                          onUploaded={(data) => {
                            setCoverIsAuto(false)
                            form.setValue("coverUrl", data.url ?? "", { shouldDirty: true })
                          }}
                        />
                        {coverUrl ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setCoverIsAuto(false)
                              form.setValue("coverUrl", "", { shouldDirty: true })
                            }}
                          >
                            <X />
                            Remove
                          </Button>
                        ) : null}
                      </div>
                      {kind === "FILE" ? (
                        <FormDescription>
                          Leave empty and the book&apos;s first page becomes the cover when you
                          upload the PDF.
                        </FormDescription>
                      ) : null}
                    </div>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Content</CardTitle>
            <CardDescription>
              Host the PDF here only if GSU holds the rights. Otherwise, link to where it is
              published.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Controller
              control={form.control}
              name="kind"
              render={({ field }) => (
                <RadioGroup
                  value={field.value}
                  onValueChange={field.onChange}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  {[
                    {
                      value: "FILE",
                      icon: FileText,
                      title: "Hosted PDF",
                      text: "Students read it inside the platform. GSU holds the rights.",
                    },
                    {
                      value: "EXTERNAL",
                      icon: ExternalLink,
                      title: "External link",
                      text: "Opens the publisher's or open-access site in a new tab.",
                    },
                  ].map((option) => (
                    <label
                      key={option.value}
                      className={cn(
                        "flex cursor-pointer gap-3 rounded-lg border p-3 hover:bg-muted",
                        field.value === option.value && "border-primary bg-primary/5"
                      )}
                    >
                      <RadioGroupItem value={option.value} className="mt-0.5" />
                      <div>
                        <p className="flex items-center gap-1.5 text-sm font-medium">
                          <option.icon className="size-4" />
                          {option.title}
                        </p>
                        <p className="text-xs text-muted-foreground">{option.text}</p>
                      </div>
                    </label>
                  ))}
                </RadioGroup>
              )}
            />

            {kind === "FILE" ? (
              <FormField
                control={form.control}
                name="fileKey"
                render={() => (
                  <FormItem>
                    <FormLabel>Book PDF</FormLabel>
                    <div className="flex flex-wrap items-center gap-3">
                      <AssetUpload
                        target="file"
                        accept="application/pdf,.pdf"
                        label={fileKey ? "Replace PDF" : "Upload PDF"}
                        onUploaded={(data, file) => {
                          form.setValue("fileKey", data.key, { shouldDirty: true })
                          form.setValue("fileName", data.fileName, { shouldDirty: true })
                          form.clearErrors("fileKey")
                          setLocalPdf(file)
                          // Use the first page as the cover unless one was chosen by hand.
                          if (!form.getValues("coverUrl") || coverIsAuto) {
                            generateCover(file, { quiet: true })
                          }
                        }}
                      />
                      {fileKey ? (
                        <span className="flex items-center gap-1.5 text-sm">
                          <FileText className="size-4 text-muted-foreground" />
                          {fileName || "Uploaded PDF"}
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">No file uploaded yet</span>
                      )}
                    </div>
                    <FormDescription>
                      Students can read the book online but get no download link.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <FormField
                control={form.control}
                name="externalUrl"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>External link</FormLabel>
                    <FormControl>
                      <Input placeholder="https://publisher.example/book" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="source"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Source</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Open access, WHO, Publisher site" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="copyrightNote"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Copyright note</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. © 2024 Publisher. Licensed to GSU." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Programs</CardTitle>
            <CardDescription>
              Only students with an active semester in one of these programs can see this item.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={programQuery}
                onChange={(event) => setProgramQuery(event.target.value)}
                placeholder="Search programs"
                className="pl-8"
                aria-label="Search programs"
              />
            </div>
            <Controller
              control={form.control}
              name="programIds"
              render={({ field }) => (
                <div className="max-h-72 overflow-y-auto rounded-lg border">
                  <div className="divide-y">
                    {filteredPrograms.map((program) => (
                      <label
                        key={program.id}
                        className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted"
                      >
                        <Checkbox
                          checked={field.value.includes(program.id)}
                          onCheckedChange={(value) => {
                            form.clearErrors("programIds")
                            field.onChange(
                              value
                                ? [...field.value, program.id]
                                : field.value.filter((id) => id !== program.id)
                            )
                          }}
                        />
                        <span className="flex-1 text-sm">{program.title}</span>
                        {program.status !== "PUBLISHED" ? (
                          <Badge variant="outline">{program.status.toLowerCase()}</Badge>
                        ) : null}
                      </label>
                    ))}
                    {filteredPrograms.length === 0 ? (
                      <p className="p-4 text-sm text-muted-foreground">
                        {programs.length === 0 ? "No programs yet." : "No programs match your search."}
                      </p>
                    ) : null}
                  </div>
                </div>
              )}
            />
            {form.formState.errors.programIds ? (
              <p className="mt-2 text-sm text-destructive">
                {form.formState.errors.programIds.message}
              </p>
            ) : null}
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Badge variant="secondary">{selected.length} selected</Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Visibility</CardTitle>
          </CardHeader>
          <CardContent className="max-w-xs">
            <FormField
              control={form.control}
              name="status"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Status</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="DRAFT">Draft</SelectItem>
                      <SelectItem value="PUBLISHED">Published</SelectItem>
                      <SelectItem value="ARCHIVED">Archived</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" />}
          {mode === "create" ? "Add to library" : "Save changes"}
        </Button>
      </form>
    </Form>
  )
}
