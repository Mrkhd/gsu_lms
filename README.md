# GSU Postgraduate — Learning Platform

A standalone Learning Management System for Galmudug State University's postgraduate programs.
Degree **programs** are split into **semesters**; each semester is a package of courses that an
admin assigns to a student for a limited time. Students work through lessons and assignments on a
weekly schedule, and instructors grade work and talk to students through course chat and email.

---

## How the university model works

- A **Program** (e.g. *Master of Computer Science*) has 4 semesters by default.
- Each semester is a **semester package** (a `bundle` of courses), linked to the program through
  `program_semesters` with a semester number and title.
- An **admin assigns** a student to a program + semester (Admin → Enrollments). This creates a
  semester enrollment with an access window (`accessDurationDays`, e.g. 120 days) and one course
  enrollment per course in that semester. Unassigned semesters stay locked.
- Assigning any semester registers the student in the program (`program_enrollments`);
  `currentSemester` only ever moves forward.
- Students can sign up themselves at `/register`, but they get no course access until an admin
  assigns them a semester.

> The schema still contains `orders` / `order_items` tables (shown on the admin dashboard and
> student list), but there is currently **no checkout or payment flow** — access is granted by
> admins.

---

## Tech stack

| Concern        | Choice                                                      |
| -------------- | ----------------------------------------------------------- |
| Framework      | Next.js 16 (App Router, Server Components, Server Actions)  |
| Language       | TypeScript (strict)                                         |
| Database       | SQLite file via `better-sqlite3` + Drizzle ORM (WAL mode)   |
| File storage   | Local disk (`MEDIA_DIR`, default `./data/media`)            |
| Hosting        | Node.js server (e.g. VPS behind nginx, run by systemd)      |
| UI             | shadcn/ui + Tailwind CSS v4 + Lucide icons                  |
| Forms          | React Hook Form + Server Actions                            |
| Validation     | Zod (server-authoritative)                                  |
| Auth           | JWT session in an httpOnly cookie (`jose`) + bcrypt         |
| Email          | Resend (outgoing + inbound webhook)                         |
| Drag & drop    | `@dnd-kit` (curriculum + lesson reordering)                 |
| Charts         | Recharts via shadcn `chart`                                 |

> **Next.js 16 note:** `middleware` is now `proxy` (see `src/proxy.ts`), `params` /
> `searchParams` / `cookies()` / `headers()` are async, and `next lint` is gone. Read
> `node_modules/next/dist/docs/` before relying on older Next.js knowledge.

---

## Quick start

```bash
npm install
cp .env.example .env.local   # then set SESSION_SECRET (and Resend keys if you need email)
npm run db:setup             # apply migrations + load demo data into ./data/lms.db
npm run dev                  # http://localhost:3000
```

`npm run db:seed` **deletes the contents of almost every table** (users, enrollments, submissions,
messages, forms…) before loading demo data — never run it against a database with real data.

### Environment variables

| Variable                | Purpose                                                          |
| ----------------------- | ---------------------------------------------------------------- |
| `DATABASE_PATH`         | SQLite file (default `./data/lms.db`)                            |
| `MEDIA_DIR`             | Upload directory (default `./data/media`)                        |
| `SESSION_SECRET`        | Signs session JWTs — **required** in production (e.g. `openssl rand -base64 48`); the app refuses logins if it is missing or the example placeholder |
| `NEXT_PUBLIC_APP_URL`   | Public URL used in emails and absolute links                     |
| `RESEND_API_KEY`        | Enables outgoing email (welcome, notifications, instructor email) |
| `EMAIL_FROM`            | Sender address on a Resend-verified domain                       |
| `EMAIL_DOMAIN`          | Domain for instructor addresses (`<firstname>@EMAIL_DOMAIN`)     |
| `RESEND_WEBHOOK_SECRET` | Verifies the inbound email webhook (`/api/email/inbound`)        |

Without `RESEND_API_KEY`, email sending is skipped. Set `RESEND_WEBHOOK_SECRET` in production —
without it the inbound webhook does not check signatures.

### Demo accounts (after seeding)

| Role       | Email                 | Password      |
| ---------- | --------------------- | ------------- |
| Admin      | `admin@lms.test`      | `password123` |
| Instructor | `instructor@gsu.edu`  | `password123` |
| Student    | `student@lms.test`    | `password123` |
| Student    | `student2@lms.test`   | `password123` |

The seed creates 12 GSU postgraduate programs (4 semesters × 2 courses each), grouped into faculty
categories. `student@lms.test` is assigned **Semester 1** of *Master of Science in Public Health*
for 120 days. It also publishes a public *50% Scholarship Application* form at `/forms/scholarship`.

---

## Deployment (VPS)

```bash
npm ci
npm run build
npm run db:migrate      # applies any new files in drizzle/migrations
npm run start           # next start (port 3000 by default)
```

- Run `npm run start` under systemd with an `EnvironmentFile` holding the variables above.
- Put nginx in front and set `client_max_body_size` to at least **100m** — Server Actions accept
  uploads up to 100 MB (`next.config.ts`).
- Pass the client IP to the app, or login/sign-up rate limits will treat all visitors as one:

  ```nginx
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  ```
- Serve the site over HTTPS only: the app sends `Strict-Transport-Security`.
- Back up **`data/`**: it holds both the SQLite database (`lms.db` plus `-wal`/`-shm`) and all
  uploaded files.

---

## Features

**Public**
- `/` landing page (with the GSU brochure), `/programs`, `/courses` (search, category, sort,
  pagination), `/bundles`
- `/programs/[slug]`, `/courses/[slug]`, `/bundles/[slug]` detail pages
- `/forms/[slug]` — public forms (e.g. scholarship applications), no sign-in required
- `/register`, `/login`

**Student** (`/dashboard`, `/learn`)
- Overview, my program (semester progress), my courses (progress + access expiry), semesters,
  notifications, profile + change password
- `/learn/[courseSlug]/[lessonId]` — curriculum sidebar, video / text / PDF / DOCX lessons,
  prev/next, mark complete, resume, expiry indicator; a blocked screen when access is missing,
  expired, cancelled or locked
- `/learn/[courseSlug]/assignments` — PDF submissions, grades, rubric feedback
- `/learn/[courseSlug]/chat` — course group chat and a direct chat with the instructor

**Instructor** (`/instructor`)
- Dashboard, my courses, course builder (details + drag-and-drop curriculum, file uploads,
  release dates)
- Assignments with grading rubrics (default preset available) and per-criterion grading
- Enrolled students, email one or all students, course chat, inbox for inbound email

**Admin** (`/admin`)
- Dashboard with stats and chart
- Programs (semester builder), Courses, Semester packages, Categories, Forms (builder + responses)
- Students and Instructors: create accounts (sends a welcome email), change role, suspend, delete
- Enrollments: assign a semester, edit or revoke it, extend expired course access, lock or unlock
  a course for a student, reset progress
- CSV export on every admin table (`/admin/export/[type]`) and for form responses
- Settings

---

## Architecture

```
src/
├── app/                    # App Router routes (route groups: (marketing), (auth))
│   ├── api/                # chat polling + Resend inbound webhook
│   ├── media/[...key]/     # access-checked file serving (supports Range requests)
│   └── submissions/[id]/   # access-checked assignment file serving
├── components/
│   ├── ui/                 # shadcn/ui primitives
│   ├── admin/              # builders, dialogs, tables, grading
│   ├── learn/              # learning view, video player, assignments, blocked screen
│   ├── chat/ instructor/ auth/
│   └── ...                 # shared UI (cards, header, dashboard shell…)
├── db/
│   ├── schema.ts           # Drizzle schema (SQLite) + relations
│   ├── client.ts           # getDb(): one better-sqlite3 connection per process
│   ├── storage.ts          # disk put/get/delete + key helpers
│   ├── types.ts            # string unions used instead of enums
│   └── options.ts          # shared select-option queries
├── lib/
│   ├── env.ts              # Zod-validated environment
│   ├── auth/               # JWT session, password hashing, role guards
│   ├── access.ts           # enrollment access rules + grant/sync logic
│   ├── weeks.ts            # weekly release + assignment gating
│   ├── chat.ts             # conversations, messages, notifications
│   ├── email.ts            # Resend client + email templates
│   ├── queries.ts          # read queries for pages
│   └── validations/        # Zod schemas
├── server/actions/         # "use server" mutations (the only write path)
└── proxy.ts                # quick cookie check before pages (Next 16 "proxy")
scripts/                    # migrate.mjs, seed.mjs, apply-seed.mjs
drizzle/migrations/         # SQL migrations (generated by drizzle-kit)
```

### Data model

`users` · `profiles` · `course_categories` · `courses` · `course_sections` · `lessons` ·
`bundles` · `bundle_courses` · `programs` · `program_semesters` · `program_enrollments` ·
`enrollments` · `bundle_enrollments` · `course_locks` · `lesson_progress` · `reviews` ·
`assignments` · `assignment_submissions` · `conversations` · `messages` · `notifications` ·
`forms` · `form_submissions` · `inbound_emails` · `orders` · `order_items` (unused)

### Access control

One rule decides course access, always on the server (`src/lib/access.ts`):

```text
no course lock  AND  enrollment.status === ACTIVE  AND  (expires_at IS NULL OR expires_at > NOW())
```

- `src/lib/auth/server.ts` has the page guards (`requireUser`, `requireRole`, `requireAdmin`,
  `requireInstructor`) and action guards (`requireActionUser`, `requireActionRole`).
  `canManageCourse` limits instructors to their own courses.
- `src/proxy.ts` only does a quick cookie/JWT check and role redirect. Every page, server action
  and file route checks permissions again.
- Lesson files and submissions are only served to users with access to the course (or its
  instructor, or an admin).

### Access windows

- Courses, semesters and programs store `accessDurationDays` (`null` = lifetime).
- The expiry is **written onto the enrollment** when access is granted, so later changes to a
  course or semester don't affect existing students.
- Granting access again: lifetime wins, otherwise the later expiry wins.
- A course reached through a semester gets the **earlier** of the course's own duration and the
  semester's expiry.
- When a semester's course list changes, `syncBundleCourseEnrollments` adds or removes the derived
  course enrollments for every student in it.

### Weekly progression

`src/lib/weeks.ts` drives each student's own schedule:

- The week number is read from **section and assignment titles** (`"Week 3 …"`). Renaming a title
  changes the gating.
- Week *N* opens `(N − 1) × 7` days after the student's enrollment start.
- While week *N* is current, it stays locked until all week *N − 1* assignments are submitted.
  Once a week has passed it stays open.
- Sections and lessons without a week number can use a fixed `availableAt` release date instead.

### Email

- Outgoing (`src/lib/email.ts`): welcome email when an admin creates an account, notification
  emails (e.g. semester assigned, direct chat messages), and instructor → student emails.
- Inbound (`/api/email/inbound`): Resend `email.received` webhook. Mail to
  `<firstname>@EMAIL_DOMAIN` is matched to the instructor with that first name and shown in their
  inbox.

---

## Scripts

| Script                | Purpose                                                     |
| --------------------- | ----------------------------------------------------------- |
| `npm run dev`         | Development server                                          |
| `npm run build`       | Production build                                            |
| `npm run start`       | Run the production build                                    |
| `npm run lint`        | ESLint                                                      |
| `npm run typecheck`   | `tsc --noEmit`                                              |
| `npm run db:generate` | Generate a SQL migration from `src/db/schema.ts` changes    |
| `npm run db:migrate`  | Apply pending migrations to `DATABASE_PATH`                 |
| `npm run db:seed`     | Generate `drizzle/seed.sql` and load it (**wipes existing data**) |
| `npm run db:setup`    | `db:migrate` + `db:seed`                                    |

There is no automated test suite yet.

---

## Security summary

- bcrypt password hashing; JWT session in an `httpOnly`, `sameSite=lax`, `secure`-in-production
  cookie (30 days). Suspended users are rejected on every request.
- Role checks (`ADMIN` / `INSTRUCTOR` / `STUDENT`) on every page and server action.
- Zod validation on every write; course access is checked on the server, so editing a URL never
  grants access.
- Media keys are confined to `MEDIA_DIR` (path traversal is rejected).
- Inbound email webhook verifies Svix signatures when `RESEND_WEBHOOK_SECRET` is set.
