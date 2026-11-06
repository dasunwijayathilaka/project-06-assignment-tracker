# Student Assignment Tracker

## 1. Project Overview

A coursework management system with **server-enforced deadline and grading rules**: students
submit work against published assignments, teachers grade and return it for revision, and every
visibility decision is made on the server from role + ownership + enrollment — never from what
the browser believes.

This is portfolio project 6 of 10. It reuses the verified engineering patterns of projects 1–5
(Express 5 + Zod + PostgreSQL, React 19 SPA, Vitest integration tests, headless-browser E2E) but
has an **independent database, business rules, tests, and documentation**.

**Roles:** `student` (submit and resubmit own work, read own grades), `teacher` (own courses,
roster, assignments, grading queue), `admin` (everything + user management + institution-wide
dashboard).

## 2. Features

**Student**
- Sees only courses they are enrolled in, and within them only **published** assignments —
  `draft`/`archived` are **404 server-side**, never 403
- Submit work (text + optional link) through a modal; resubmit while the work is ungraded
- Dashboard scoped to their own work: outstanding count, per-course averages, 10 next deadlines,
  5 latest submissions
- The *deadline passed* badge replaces the submit button when late work is not allowed

**Teacher**
- Course CRUD (own courses; `?scope=all` to browse everything) and roster management via a
  student directory dropdown
- Assignment CRUD with publish/draft/archived lifecycle; a draft is **published** through the
  edit modal
- Grading queue (20 oldest ungraded across own courses) → grade or **return for revision**
- Sees every submission for own assignments; students see only their own

**Admin** — everything above, plus user management (create, re-role, activate/deactivate with
immediate session revocation) and an institution-wide rollup.

**Server-enforced invariants (never trusted to the client)**
- **Deadlines come from the server clock.** Past due + `allowLate=false` → **409**; when late
  work is allowed the `is_late` flag is written server-side.
- **One submission per student per assignment**, backed by a unique index and a per
  (assignment, student) `pg_advisory_xact_lock` — a duplicate *resubmits* (replacing content and
  clearing any score) unless the row is already `graded`, which is **409**.
- **Grades are durable.** Grading takes a per-submission advisory lock + `FOR UPDATE`; a second
  grade attempt is **409**, never a silent overwrite. Score > `max_points` → **400** with
  `details.maxPoints`. Returning clears the score so no stale mark survives.
- **404, not 403, for anything the caller may not see** — courses, assignments (incl. drafts),
  and submissions — so UUIDs cannot be probed for existence.
- **Submission ownership parity**: the list route and the single-row route apply the same filter,
  so a classmate cannot fetch a peer's work by id.
- **Grading is teacher-of-that-course or admin only** (**403** otherwise).
- Delete refuses with **409** while graded submissions exist ("archive instead").

## 3. Technology Stack

| Layer | Choice |
| --- | --- |
| Runtime | Node.js ≥ 20.19 (ESM) |
| API | Express 5, Zod validation, Helmet, express-rate-limit, cookie-session auth |
| Database | PostgreSQL 16 (`pg`, parameterised SQL only — no ORM) |
| Frontend | React 19 + React Router 7, hand-rolled CSS design system, Vite 8 build |
| Tests | Vitest 5 + Supertest (89 integration cases), Playwright (44 browser checks) |
| Passwords | scrypt from `node:crypto` (N=16384, r=8, p=1) |

## 4. Getting Started

```bash
npm ci                      # install from the lockfile
cp .env.example .env        # then set DATABASE_URL, TEST_DATABASE_URL, SESSION_SECRET
npm run migrate             # apply migrations/0001_init.sql
npm run seed                # demo users + 3 courses + assignments + submissions
npm run dev                 # API :3006 + Vite dev server (concurrently)
```

Seed accounts (password `LocalDemo!2026`, overridable with `ADMIN_PASSWORD`):

| Email | Role |
| --- | --- |
| `admin@assign.local` | admin |
| `teacher@assign.local`, `teacher2@assign.local` | teacher |
| `student1@assign.local`, `student2@assign.local`, `student3@assign.local` | student |

`.env.example` carries placeholders only; the real `.env` is gitignored.

## 5. Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) + Vite dev server together |
| `npm run typecheck` | `tsc --noEmit` for **both** the server and client tsconfigs |
| `npm run build` | typecheck → emit server to `dist/` → bundle SPA to `client/dist/` |
| `npm start` | run the production build (`node dist/server/index.js`) |
| `npm test` | Vitest integration suite (89 cases, real HTTP + real PostgreSQL) |
| `npm run migrate` / `npm run migrate:test` / `npm run seed` | schema and demo data |
| `node scripts/e2e-ui.mjs <baseURL>` | browser E2E (44 checks) — see §7 |

## 6. Architecture

```
server/
  app.ts                 # createApp(): security → routes → static SPA + fallback → errors
  config.ts              # zod-validated env; routes the pool to TEST_DATABASE_URL under Vitest
  middleware/            # auth (attachUser/requireRole), security (CSP, CORS, CSRF, limits), error
  lib/access.ts          # resolveCourse/resolveAssignment/requireStaff — the visibility policy
  lib/                   # errors (AppError), validate, password (scrypt), session, pagination
  modules/               # auth, courses, assignments, submissions, dashboard routers
  db/                    # pool, migrate (advisory-locked), seed
  tests/                 # helpers + 6 suites
client/
  src/api.ts             # fetch wrapper: /api prefixing, envelope check, ApiError, app:unauthorized
  src/auth.tsx           # AuthProvider/session context
  src/components/        # Layout (role-aware nav), ui (modals, banners, tables), charts
  src/pages/             # Login, Dashboard (3 shapes), Courses, CourseDetail, AssignmentDetail,
                         # Grading (teacher), Users (admin)
migrations/0001_init.sql # schema incl. unique index on (assignment_id, student_id)
```

Two design points worth calling out:

- **`lib/access.ts` is the only place that decides visibility.** Every route resolves through
  `resolveCourse`/`resolveAssignment`, which return 404 for outsiders and strip drafts from
  students — so a new route cannot accidentally forget the policy.
- **`client/src/api.ts` prefixes `/api` centrally and throws `invalid_response`** if a 2xx does
  not carry the `{ data }` envelope (the failure mode that silently broke project 5's SPA).

## 7. Testing

```bash
npm run typecheck && npm run build     # static gates
npm test                                # 89 integration cases (~24s)
source tools/browser-env.sh             # REQUIRED in this VM: installs fonts for Chromium
npm run start &                         # production build on :3006
node scripts/e2e-ui.mjs http://localhost:3006
```

The E2E is **self-marking** (every artefact carries an `E2E <epoch>` marker) and **self-cleaning**
(it deletes the course it created), so repeat runs never collide and never touch other users'
data. In this sandbox, `run-p6-e2e.sh <baseURL>` at the workspace root does the env setup and
restarts the production process (clearing the in-memory login limiter) first.

Docs: [docs/test-plan.md](docs/test-plan.md) ·
[test-cases.md](docs/test-cases.md) ·
[test-results.md](docs/test-results.md) ·
[bug-reports.md](docs/bug-reports.md) ·
[security.md](docs/security.md) ·
[known-issues.md](docs/known-issues.md) ·
[api.md](docs/api.md) ·
`screenshots/`

## 8. Verified (2026-10-17)

- Typecheck 0 errors · `npm run build` exit 0 (SPA 314 kB JS / 11.75 kB CSS)
- `npm test` **89/89** across repeated runs
- Browser E2E **44/44, exit 0**, 0 console errors / 0 page errors / 0 unexpected HTTP failures,
  twice consecutively against the production build
- Production runtime: health 200, SPA + hashed assets with correct content types, CSP/nosniff/
  frame options present, `X-Powered-By` absent, login limiter returns 429
- `npm audit` 0 vulnerabilities · gitleaks 8.30.1 **0 findings across 74 tracked files**
  (scanner self-test passes; `.env` excluded by gitignore, verified)
- 6 product defects fixed (see [docs/bug-reports.md](docs/bug-reports.md)); dataset returned to
  seeded state
