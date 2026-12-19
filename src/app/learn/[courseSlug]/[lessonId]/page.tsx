import Link from "next/link"
import { notFound } from "next/navigation"
import { Lock } from "lucide-react"

import { AccessBlocked } from "@/components/learn/access-blocked"
import { LearningExperience } from "@/components/learn/learning-experience"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { requireUser } from "@/lib/auth/server"
import { formatDate, formatShortDate, fullName } from "@/lib/format"
import { loadLearningShell } from "@/lib/learning-shell"

function LockedBlock({
  title,
  message,
  courseSlug,
  actionHref,
  actionLabel,
}: {
  title: string
  message: string
  courseSlug: string
  actionHref?: string
  actionLabel?: string
}) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-20">
      <Card>
        <CardHeader>
          <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Lock className="size-5" />
          </div>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{message}</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href={`/courses/${courseSlug}`}>Back to course</Link>
            </Button>
            {actionHref ? (
              <Button asChild>
                <Link href={actionHref}>{actionLabel ?? "Continue"}</Link>
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ courseSlug: string }>
}) {
  const { courseSlug } = await params
  return { title: `Learning · ${courseSlug}` }
}

export default async function LessonPage({
  params,
}: {
  params: Promise<{ courseSlug: string; lessonId: string }>
}) {
  const { courseSlug, lessonId } = await params
  const user = await requireUser()
  const shell = await loadLearningShell(user, courseSlug)
  if (!shell) notFound()
  const { data, access, isStudent, now, weekAccess } = shell

  if (!access.hasAccess) {
    return (
      <AccessBlocked
        course={{ slug: data.course.slug, title: data.course.title }}
        reason={access.reason === "ACTIVE" ? "NONE" : access.reason}
        expiresAt={access.enrollment?.expiresAt ?? null}
        prerequisite={
          access.prerequisite
            ? { title: access.prerequisite.title, slug: access.prerequisite.slug }
            : null
        }
      />
    )
  }

  const currentLesson = data.lessons.find((lesson) => lesson.id === lessonId)
  if (!currentLesson) notFound()

  const currentSection = data.course.sections.find(
    (section) => section.id === currentLesson.sectionId
  )
  const currentAccess = weekAccess(
    currentSection?.title ?? "",
    currentSection?.availableAt ?? null
  )
  const lessonRelease = currentLesson.availableAt ?? null
  const lessonLocked = isStudent && !!lessonRelease && lessonRelease.getTime() > now

  if (currentAccess.locked) {
    if (currentAccess.reason === "time" && currentAccess.releaseAt) {
      return (
        <LockedBlock
          title="Scheduled material"
          message={`“${currentSection?.title ?? currentLesson.title}” unlocks on ${formatDate(
            currentAccess.releaseAt,
            {
              year: "numeric",
              month: "long",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            }
          )}.`}
          courseSlug={data.course.slug}
        />
      )
    }
    return (
      <LockedBlock
        title="Complete last week's assignment"
        message={`Submit the Week ${(currentAccess.week ?? 1) - 1} assignment(s) to unlock “${
          currentSection?.title ?? currentLesson.title
        }”.`}
        courseSlug={data.course.slug}
        actionHref={`/learn/${data.course.slug}/assignments`}
        actionLabel="Go to assignments"
      />
    )
  }

  if (lessonLocked && lessonRelease) {
    return (
      <LockedBlock
        title="Scheduled material"
        message={`“${currentLesson.title}” unlocks on ${formatDate(lessonRelease, {
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })}.`}
        courseSlug={data.course.slug}
      />
    )
  }

  const watermark = `${shell.preview ? "Preview — " : ""}${fullName(user, user.email)} · ${user.email} · ${formatShortDate(new Date())}`

  return (
    <LearningExperience
      {...shell.shellProps}
      currentId={lessonId}
      watermark={watermark}
    />
  )
}
