# API Reference — Student Assignment Tracker

Base URL: `/api`. Every response uses the `{ data }` envelope. Errors are
`{ error: { code, message, details? } }`.

## Conventions

| Aspect | Behaviour |
| --- | --- |
| Envelope | Success is `{ "data": ... }`; failure is `{ "error": { code, message, details? } }`. A 2xx that is not the expected envelope is a bug, not a payload. |
| Error codes | `bad_request` 400, `unauthorized` 401, `forbidden` 403, `not_found` 404, `conflict` 409, `payload_too_large` 413, `rate_limited` 429, `internal_error` 500 |
| Validation | Zod failures return 400 `bad_request` with `details: [{ path, message }]`. |
| Ids | All ids are UUIDs; malformed ids are rejected as 400 before any query runs. |
| Timestamps | Returned as Postgres `::text`, e.g. `2026-10-17 14:03:00.123+00`. |
| Numbers | `max_points` and `score` are returned as strings (exact `numeric`/`decimal` passthrough); parse them before arithmetic. |
| Mutations | Every POST/PATCH/DELETE requires the `X-Requested-With: XMLHttpRequest` header, and an `Origin` header, when present, must match the request host. |
| Concurrency | Lists are not paginated; they return bounded, role-filtered sets. |

### Visibility policy (applies to courses and assignments)

A record the caller may not see returns **404, never 403**, so ids cannot be probed for
existence. Students additionally cannot see `draft` or `archived` assignments — those are 404
for them and visible to course staff.

---

## Authentication & users

### `POST /api/auth/login`
Rate limited: **10 per 15 minutes keyed by IP + submitted email**; the general API limit is
600/min per IP.

Body: `{ email, password }` → **201** with the safe user `{ id, email, displayName, role }`
and an `assign06_sid` cookie (`httpOnly`, `SameSite=Lax`, `Secure` in production).

An unknown account and a wrong password both return the **identical 401**, and a dummy hash
comparison runs for unknown accounts so response timing does not leak account existence.
A deactivated account returns 403.

### `POST /api/auth/logout`
Deletes the session row server-side (revocation, not just cookie expiry) and clears the cookie.
**200** `{ data: { ok: true } }` — idempotent.

### `GET /api/auth/me`
**200** with the current user, or **401** when unauthenticated.

### `GET /api/auth/users` — admin only
**200** `{ data: User[] }` where `User = { id, email, displayName, role, isActive }`.
`password_hash` is never selected.

### `POST /api/auth/users` — admin only
Body `{ email, password (min 8), displayName, role: 'admin'|'teacher'|'student' }` → **201**.
Duplicate email → **409**.

### `PATCH /api/auth/users/:id` — admin only
Body (at least one of) `{ displayName, role, isActive, password }` → **200**.
Self-deactivation and self-role-change are refused with **400**. Setting `isActive: false`
also deletes that user's sessions, revoking them immediately.

### `GET /api/auth/students` — teacher, admin
**200** `{ data: [{ id, displayName, email }] }` — active students only, ordered by name.
This is the directory teachers enrol from; it exposes no other role's accounts and no
credential material.

---

## Courses

### `GET /api/courses`
Role-scoped list, ordered by code. Each row carries `assignment_count` (published only) and
`student_count`.

- **student** — only courses they are enrolled in.
- **teacher** — their own courses; `?scope=all` includes every course.
- **admin** — every course.

### `POST /api/courses` — teacher, admin
Body `{ code (2–20), name (2–120), term?, teacherId? }` → **201**.
A teacher may only create courses for themselves; an admin may attribute a course to a teacher
via `teacherId`, which must resolve to an active teacher/admin account. Duplicate `code` in the
same scope → **409**.

### `GET /api/courses/:id`
**200** for the owning teacher, an admin, or an enrolled student; **404** for anyone else.

### `PATCH /api/courses/:id` — course staff
Body (any of) `{ code, name, term }` → **200**. Duplicate code → **409**.

### `DELETE /api/courses/:id` — course staff
**200** `{ data: { id, deleted: true } }`. Cascades to enrollments, assignments and submissions;
the client must confirm this before calling.

### `GET /api/courses/:id/enrollments` — course staff
**200** roster: `{ id, student_id, display_name, email, created_at }[]`, ordered by name.

### `POST /api/courses/:id/enrollments` — teacher, admin
Body `{ studentId }` → **201**. Target must be an active `student` (**400** otherwise).
Already enrolled → **409** (a deliberate signal rather than a silent no-op; the unique index
makes concurrent double-enrolment safe).

### `DELETE /api/courses/:id/enrollments/:studentId` — teacher, admin
**200**. Not enrolled → **404**.

---

## Assignments

### `GET /api/courses/:id/assignments`
Ordered by due date. Staff see every status and may filter with `?status=draft|published|archived`
(an unknown value is **400**). Students see only `published`. Each row carries `submission_count`
and `ungraded_count` (submissions in `submitted` state).

### `POST /api/courses/:id/assignments` — teacher, admin
Body:

| Field | Rule |
| --- | --- |
| `title` | 2–160 chars |
| `description` | ≤ 4000, default `""` |
| `dueAt` | ISO date or date-time (`2026-11-01` or `2026-11-01T23:59`) |
| `maxPoints` | > 0, ≤ 1000 |
| `allowLate` | boolean, default `false` |
| `status` | `draft` \| `published`, default `draft` |

→ **201** with the full assignment row.

### `GET /api/assignments/:id`
**200** for course members; **404** for students when the assignment is not published.

### `PATCH /api/assignments/:id` — course staff
Any subset of the create fields (this is how a draft is published or an assignment archived).

### `DELETE /api/assignments/:id` — course staff
**200**. If any submission is already `graded`, returns **409** with
`details: { graded: n }` — archive it instead, so recorded grades are never silently destroyed.

---

## Submissions

### `GET /api/assignments/:id/submissions`
Staff see every submission for the assignment; students see **only their own**. Optional
`?status=submitted|graded|returned`. Ordered newest first. Rows join the assignment, course,
student and grader.

### `POST /api/assignments/:id/submissions` — students only
Body `{ content (1–8000), url? (≤ 500) }` → **201** (new) or **200** (resubmission).

Server-enforced rules, all decided from the server clock:
- only an enrolled student may submit (others get 404);
- the assignment must be `published` → otherwise **409**;
- late work is **409** unless `allowLate`; when allowed, `is_late` is set server-side;
- one submission per student per assignment — a duplicate **resubmits** by replacing content and
  clearing any score, unless the existing row is `graded`, which is **409** ("cannot be replaced");
- the row is serialised per assignment+student with a Postgres advisory lock, so two concurrent
  submits cannot both insert.

### `GET /api/assignments/:id/submissions/mine`
**200** with the caller's own submission, or `{ data: null }` when they have not submitted.

### `POST /api/submissions/:id/grade` — teacher (of that course) or admin
Body `{ score (≥ 0), feedback? }` → **200**. Under a per-submission advisory lock:
- not found → **404**; another teacher's submission → **403**;
- already `graded` → **409** (no silent overwrite of a colleague's or an earlier grade);
- `score > max_points` → **400** with `details: { maxPoints }`.

### `POST /api/submissions/:id/return` — teacher (of that course) or admin
Body `{ feedback? }` → **200**. Reopens the work for revision: `status = 'returned'`, `score`
cleared so the gradebook never shows a stale mark, and the student may resubmit. Already
`returned` → **409**.

### `GET /api/submissions/:id`
**200** for the student who owns the submission or for staff of its course. A classmate, or any
unrelated account, gets **404** — mirroring the list endpoint's filter so the single-row route
cannot be used to read around it.

---

## Dashboard

### `GET /api/dashboard`
One endpoint, three shapes, always computed from the database:

**student** — `totals` (assignments / submitted / graded / outstanding / overdue_or_returned),
`courses` (per-course counts and `average_percent`), `upcoming` (10 oldest unsubmitted or
returned), `recent` (5 latest own submissions).

**teacher** — `totals` (course / student / assignment / ungraded / graded / late counts),
`courses` (per-course students, assignments, ungraded, average), `gradingQueue` (20 oldest
`submitted` rows across their courses).

**admin** — institution-wide `totals`, the first 25 courses with teacher names, and the 10 most
recent submissions.

A student's queries are always scoped by `student_id = <caller>`; a classmate's work never
appears in another student's dashboard.

---

## Misc

### `GET /api/health`
**200** `{ data: { status: 'ok', service: 'assignment-tracker' } }`. Unauthenticated, used by
the production runner to wait for readiness.
