"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Eye,
  FileText,
  Home,
  Lock,
  Menu,
  MessageSquare,
  PlayCircle,
} from "lucide-react"
import { toast } from "sonner"

import { PdfViewer } from "@/components/library/pdf-viewer"
import { VideoPlayer as ThemedVideoPlayer } from "@/components/learn/video-player"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"
import { formatDate, formatDuration } from "@/lib/format"
import { getVideoEmbed } from "@/lib/video"
import { markLessonViewedAction, toggleLessonCompleteAction } from "@/server/actions/progress"

export type LearningLesson = {
  id: string
  title: string
  type: string
  videoUrl: string | null
  content: string | null
  pdfUrl: string | null
  durationMinutes: number | null
  isPreview: boolean
  availableAt: string | null
  locked: boolean
  sectionId: string
  sectionTitle: string
  completed: boolean
}

/** Set when an instructor/admin is previewing the course as a student. */
export type LearningPreview = {
  editorHref: string
  /** Course publish status, so the banner can say when students can't open the course yet. */
  status: string
}

export type LearningSection = {
  id: string
  title: string
  availableAt: string | null
  locked: boolean
  lockReason: "time" | "assignment" | null
  releaseAt: string | null
  week: number | null
  assignments: LearningAssignment[]
  lessons: LearningLesson[]
}

export type LearningAssignment = { id: string; title: string; submitted: boolean; locked: boolean }

/** A step in the course outline: lessons, then that week's assignments, in sidebar order. */
export type LearningActivity = {
  kind: "lesson" | "assignment"
  id: string
  title: string
  href: string
  locked: boolean
}

export function courseActivities(courseSlug: string, sections: LearningSection[]): LearningActivity[] {
  return sections.flatMap((section) => [
    ...section.lessons.map((lesson) => ({
      kind: "lesson" as const,
      id: lesson.id,
      title: lesson.title,
      href: `/learn/${courseSlug}/${lesson.id}`,
      locked: lesson.locked,
    })),
    ...section.assignments.map((assignment) => ({
      kind: "assignment" as const,
      id: assignment.id,
      title: assignment.title,
      href: `/learn/${courseSlug}/assignments/${assignment.id}`,
      locked: assignment.locked,
    })),
  ])
}

export function LearningExperience({
  course,
  sections,
  currentId,
  progress,
  completed,
  total,
  expiresAt,
  daysLeft,
  preview,
  watermark = "GSU Postgraduate",
  children,
}: {
  course: { id: string; slug: string; title: string }
  sections: LearningSection[]
  /** The lesson or assignment being shown. */
  currentId: string
  progress: number
  completed: number
  total: number
  expiresAt: string | null
  daysLeft: number | null
  preview?: LearningPreview
  /** Identity stamped on protected lesson PDF pages. */
  watermark?: string
  /** Non-lesson content (an assignment) to show instead of a lesson. */
  children?: React.ReactNode
}) {
  const router = useRouter()
  // In preview, "Mark complete" only changes this page so instructors can see the states.
  const [previewDone, setPreviewDone] = React.useState<Set<string>>(() => new Set())
  const lessons = React.useMemo(() => sections.flatMap((section) => section.lessons), [sections])
  const activities = React.useMemo(
    () => courseActivities(course.slug, sections),
    [course.slug, sections]
  )
  const activityIndex = activities.findIndex((activity) => activity.id === currentId)
  const prev = activityIndex > 0 ? activities[activityIndex - 1] : null
  const next = activityIndex >= 0 && activityIndex < activities.length - 1 ? activities[activityIndex + 1] : null
  const current = children ? undefined : (lessons.find((lesson) => lesson.id === currentId) ?? lessons[0])

  React.useEffect(() => {
    if (current && !preview) void markLessonViewedAction(current.id)
  }, [current, preview])

  const isDone = (lesson: LearningLesson) =>
    preview ? previewDone.has(lesson.id) : lesson.completed

  const onToggleComplete = () => {
    if (!current) return
    if (preview) {
      setPreviewDone((done) => {
        const next = new Set(done)
        if (next.has(current.id)) next.delete(current.id)
        else next.add(current.id)
        return next
      })
      toast.info("Preview — progress isn't saved.")
      return
    }
    const target = !current.completed
    void toggleLessonCompleteAction(current.id, target).then((result) => {
      if (result.status === "error") {
        toast.error(result.message)
        return
      }
      toast.success(target ? "Lesson completed" : "Marked as incomplete")
      router.refresh()
    })
  }

  const previewCompleted = previewDone.size
  const shownProgress = preview
    ? total
      ? Math.round((previewCompleted / total) * 100)
      : 0
    : progress
  const currentDone = current ? isDone(current) : false
  const homeHref = preview ? preview.editorHref : "/dashboard"

  const sidebar = (
    <LessonSidebar
      preview={preview}
      isDone={isDone}
      sections={sections}
      currentId={currentId}
      progress={shownProgress}
      completed={preview ? previewCompleted : completed}
      total={total}
      courseSlug={course.slug}
    />
  )

  const controls = current ? (
    <>
      <Button
        variant="outline"
        disabled={!prev}
        onClick={() => prev && router.push(prev.href)}
        aria-label="Previous activity"
        className="min-w-0 px-2 sm:px-2.5"
      >
        <ChevronLeft />
        <span className="hidden sm:inline">Previous</span>
      </Button>
      <Button
        variant={currentDone ? "secondary" : "default"}
        onClick={onToggleComplete}
        className="min-w-0 px-2 sm:px-2.5"
      >
        {currentDone ? <CircleCheck /> : <Check />}
        <span className="sm:hidden">{currentDone ? "Done" : "Complete"}</span>
        <span className="hidden sm:inline">{currentDone ? "Completed" : "Mark complete"}</span>
      </Button>
      <Button
        variant="outline"
        disabled={!next}
        onClick={() => next && router.push(next.href)}
        aria-label="Next activity"
        className="min-w-0 px-2 sm:px-2.5"
      >
        <span className="hidden sm:inline">Next</span>
        <ChevronRight />
      </Button>
    </>
  ) : null

  return (
    <div className="flex h-svh flex-col overflow-hidden">
      {preview ? <PreviewBanner preview={preview} /> : null}
      <header className="z-30 shrink-0 border-b bg-background/80 backdrop-blur">
        <div className="flex h-14 items-center gap-3 px-3 sm:px-4">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Course content">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-80 p-0">
              <SheetHeader className="sr-only">
                <SheetTitle>Course content</SheetTitle>
              </SheetHeader>
              <div className="h-full overflow-y-auto">{sidebar}</div>
            </SheetContent>
          </Sheet>
          <Button
            asChild
            variant="ghost"
            size="icon"
            aria-label={preview ? "Back to editor" : "Go to dashboard"}
          >
            <Link href={homeHref}>
              <Home className="size-4" />
            </Link>
          </Button>
          <Link
            href={preview ? preview.editorHref : `/courses/${course.slug}`}
            className="truncate font-heading text-sm font-semibold hover:underline sm:text-base"
          >
            {course.title}
          </Link>
          {preview ? null : (
            <>
              <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link href={`/learn/${course.slug}/assignments`}>Assignments</Link>
              </Button>
              <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link href={`/learn/${course.slug}/chat`}>Chat</Link>
              </Button>
            </>
          )}
          <div className="ml-auto flex items-center gap-3">
            {preview ? (
              <Badge variant="secondary">
                <Eye />
                Student view
              </Badge>
            ) : expiresAt ? (
              <Badge variant={daysLeft !== null && daysLeft <= 7 ? "destructive" : "secondary"}>
                {daysLeft !== null ? `${daysLeft} days left` : formatDate(expiresAt)}
              </Badge>
            ) : (
              <Badge variant="secondary">Lifetime access</Badge>
            )}
            <span className="hidden text-sm font-medium text-muted-foreground sm:inline">
              {shownProgress}% complete
            </span>
          </div>
        </div>
        <Progress value={shownProgress} className="h-0.5 rounded-none" />
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-80 shrink-0 overflow-y-auto border-r lg:block">{sidebar}</aside>
        <main className="min-w-0 flex-1 overflow-y-auto">
          {children ? (
            <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
              {children}
              <ActivityNav prev={prev} next={next} activities={activities} currentId={currentId} />
            </div>
          ) : current ? (
            current.type === "PDF" && current.pdfUrl ? (
              <div className="flex h-full flex-col">
                <div className="min-h-0 flex-1 overflow-hidden">
                  <LessonBody lesson={current} watermark={watermark} />
                </div>
                <div className="flex items-center justify-between gap-2 border-t bg-background p-2">
                  {controls}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
                <LessonBody lesson={current} watermark={watermark} />
                <div className="flex items-center justify-between gap-2 border-t pt-4">
                  {controls}
                </div>
              </div>
            )
          ) : (
            <div className="mx-auto max-w-4xl p-4 sm:p-6">
              <p className="text-muted-foreground">This course has no lessons yet.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

function LessonSidebar({
  preview,
  isDone,
  sections,
  currentId,
  progress,
  completed,
  total,
  courseSlug,
}: {
  sections: LearningSection[]
  currentId: string
  progress: number
  completed: number
  total: number
  courseSlug: string
  preview?: LearningPreview
  isDone: (lesson: LearningLesson) => boolean
}) {
  return (
    <div className="space-y-4 p-4">
      {preview ? (
        <Link
          href={preview.editorHref}
          className="flex items-center justify-center gap-2 rounded-md border px-2 py-2 text-xs font-medium transition-colors hover:bg-muted"
        >
          <ArrowLeft className="size-4" />
          Back to editor
        </Link>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <Link
            href="/dashboard"
            className="flex flex-col items-center gap-1 rounded-md border px-2 py-2 text-xs font-medium transition-colors hover:bg-muted"
          >
            <Home className="size-4" />
            Home
          </Link>
          <Link
            href={`/learn/${courseSlug}/assignments`}
            className="flex flex-col items-center gap-1 rounded-md border px-2 py-2 text-xs font-medium transition-colors hover:bg-muted"
          >
            <ClipboardList className="size-4" />
            Assignments
          </Link>
          <Link
            href={`/learn/${courseSlug}/chat`}
            className="flex flex-col items-center gap-1 rounded-md border px-2 py-2 text-xs font-medium transition-colors hover:bg-muted"
          >
            <MessageSquare className="size-4" />
            Chat
          </Link>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">Course content</span>
          <span className="text-muted-foreground">
            {completed}/{total}
          </span>
        </div>
        <Progress value={progress} />
      </div>

      <div className="space-y-4">
        {sections.map((section) => (
          <div key={section.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {section.title}
              </p>
              {section.locked ? (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Lock className="size-3" />
                  {section.lockReason === "time" && section.releaseAt
                    ? formatDate(section.releaseAt, {
                        month: "short",
                        day: "numeric",
                      })
                    : "Assignment due"}
                </span>
              ) : null}
            </div>
            <ul className="space-y-0.5">
              {section.lessons.map((lesson) => {
                const active = lesson.id === currentId
                const locked = lesson.locked
                return (
                  <li key={lesson.id}>
                    <Link
                      href={`/learn/${courseSlug}/${lesson.id}`}
                      className={cn(
                        "flex items-center gap-2 rounded-md px-2 py-2 text-sm transition-colors",
                        active
                          ? "bg-primary/10 font-medium text-primary"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {locked ? (
                        <Lock className="size-4 shrink-0 text-muted-foreground" />
                      ) : isDone(lesson) ? (
                        <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : lesson.type === "VIDEO" ? (
                        <PlayCircle className="size-4 shrink-0" />
                      ) : (
                        <FileText className="size-4 shrink-0" />
                      )}
                      <span className="line-clamp-2 flex-1">{lesson.title}</span>
                      {locked && lesson.availableAt ? (
                        <span className="text-xs text-muted-foreground">
                          {formatDate(lesson.availableAt, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      ) : lesson.durationMinutes ? (
                        <span className="text-xs">{formatDuration(lesson.durationMinutes)}</span>
                      ) : null}
                    </Link>
                  </li>
                )
              })}
            </ul>
            {section.assignments.length > 0 ? (
              <ul className="mt-1 space-y-0.5 border-t pt-1">
                {section.assignments.map((assignment) => (
                  <li key={assignment.id}>
                    <Link
                      href={`/learn/${courseSlug}/assignments/${assignment.id}`}
                      className={cn(
                        "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
                        assignment.id === currentId
                          ? "bg-primary/10 font-medium text-primary"
                          : assignment.locked
                            ? "text-muted-foreground/60 hover:bg-muted"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {assignment.locked ? (
                        <Lock className="size-4 shrink-0" />
                      ) : (
                        <ClipboardList className="size-4 shrink-0" />
                      )}
                      <span className="line-clamp-2 flex-1">{assignment.title}</span>
                      {assignment.submitted ? (
                        <CircleCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Previous / next activity across lessons and assignments, plus a jump menu. */
function ActivityNav({
  prev,
  next,
  activities,
  currentId,
}: {
  prev: LearningActivity | null
  next: LearningActivity | null
  activities: LearningActivity[]
  currentId: string
}) {
  const router = useRouter()
  return (
    <nav className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
      {prev ? (
        <Link
          href={prev.href}
          className="group flex min-w-0 items-center gap-2 rounded-md p-2 transition-colors hover:bg-muted"
        >
          <ChevronLeft className="size-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">Previous activity</span>
            <span className="line-clamp-2 text-sm font-medium text-primary group-hover:underline">
              {prev.title}
            </span>
          </span>
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}
      <select
        aria-label="Jump to activity"
        value={currentId}
        onChange={(event) => {
          const target = activities.find((activity) => activity.id === event.target.value)
          if (target) router.push(target.href)
        }}
        className="h-9 w-full rounded-md border bg-background px-2 text-sm sm:w-56"
      >
        {activities.map((activity) => (
          <option key={activity.id} value={activity.id}>
            {activity.kind === "assignment" ? `Assignment: ${activity.title}` : activity.title}
          </option>
        ))}
      </select>
      {next ? (
        <Link
          href={next.href}
          className="group flex min-w-0 items-center justify-end gap-2 rounded-md p-2 text-right transition-colors hover:bg-muted"
        >
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">Next activity</span>
            <span className="line-clamp-2 text-sm font-medium text-primary group-hover:underline">
              {next.title}
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}
    </nav>
  )
}

function PreviewBanner({ preview }: { preview: LearningPreview }) {
  const draft = preview.status !== "PUBLISHED"
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm sm:px-4">
      <Eye className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <span className="font-medium text-foreground">Student view preview</span>
      <span className="text-muted-foreground">
        {draft
          ? "This course isn't published, so students can't open it yet."
          : "This is how enrolled students see the course."}{" "}
        Weekly locks are lifted for you and progress isn&apos;t saved.
      </span>
      <Button asChild size="sm" variant="outline" className="ms-auto h-7">
        <Link href={preview.editorHref}>
          <ArrowLeft />
          Back to editor
        </Link>
      </Button>
    </div>
  )
}

function LessonBody({ lesson, watermark }: { lesson: LearningLesson; watermark: string }) {
  if (lesson.type === "PDF" && lesson.pdfUrl) {
    return (
      <PdfViewer
        src={lesson.pdfUrl}
        title={lesson.title}
        watermark={watermark}
        embedded
        noun="document"
        info={{ source: lesson.sectionTitle }}
      />
    )
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <Badge variant="outline">{lesson.type.toLowerCase()}</Badge>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{lesson.title}</h1>
      </div>

      {lesson.type === "VIDEO" ? <VideoPlayer url={lesson.videoUrl} title={lesson.title} /> : null}

      {lesson.type === "TEXT" ? (
        <div className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
          {lesson.content || "No content yet."}
        </div>
      ) : null}

      {lesson.type === "DOCUMENT" && lesson.pdfUrl ? (
        <div className="space-y-3 rounded-xl border p-6">
          <p className="flex items-center gap-2 text-sm font-medium">
            <FileText className="size-4" />
            Lesson document
          </p>
          <p className="text-sm text-muted-foreground">
            Open or download the document for this lesson (PDF, DOC or DOCX).
          </p>
          <Button asChild>
            <a href={lesson.pdfUrl} target="_blank" rel="noopener noreferrer">
              Open document
            </a>
          </Button>
        </div>
      ) : null}

      {lesson.type === "VIDEO" && lesson.content ? (
        <div className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
          {lesson.content}
        </div>
      ) : null}
    </div>
  )
}

function VideoPlayer({ url, title }: { url: string | null; title: string }) {
  const embed = getVideoEmbed(url)
  if (embed.kind === "none") {
    return (
      <div className="flex aspect-video items-center justify-center rounded-xl bg-muted text-sm text-muted-foreground">
        No video provided for this lesson.
      </div>
    )
  }
  if (embed.kind === "iframe") {
    return (
      <div className="overflow-hidden rounded-xl border">
        <iframe
          src={embed.src}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="aspect-video w-full"
        />
      </div>
    )
  }
  return <ThemedVideoPlayer src={embed.src} title={title} />
}
