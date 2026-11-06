# Test Plan — Student Assignment Tracker

## 1. Objective

Prove that coursework cannot be read across boundaries: no student can see another student's
submission, no student can see unpublished work, no teacher can grade or even read another
teacher's course, and the deadline rules are decided by the **server clock** rather than the
browser. Prove that grading is durable — a grade can never be silently overwritten or lost —
and that the browser UI drives the real API rather than a mocked one.

## 2. What is under test

| Layer | Artefact |
| --- | --- |
| API | 37 HTTP endpoints across auth/users, courses, enrollments, assignments, submissions, dashboard, health (`server/modules/*`, `server/app.ts`) |
| Authorization | `requireAuth` / `requireRole`, `resolveCourse` / `resolveAssignment` / `requireStaff` in `server/lib/access.ts` |
| Domain rules | deadline & late-flag computation, resubmission, grading, return-for-revision (`server/modules/submissions/routes.ts`) |
| SPA | React 19 client: role-aware routing, modals, error surfaces (`client/src`) |
| Production build | `dist/server` + `client/dist`, served by Express with static + SPA fallback |

## 3. Test levels

1. **Automated integration tests — `server/tests/*.test.ts`, 89 cases.**
   Supertest against a real Express app on a real PostgreSQL database
   (`assign06_tracker_test`), migrations applied by `global-setup.ts` per run, rows reset per
   test by `setup.ts`. No mocks: every case performs real HTTP against real SQL.
2. **Browser E2E — `scripts/e2e-ui.mjs`, 44 checks.**
   Playwright/Chromium against the **production build** (`NODE_ENV=production`,
   `node dist/server/index.js`), signing in through the real form and clicking through real
   modals for the whole grading lifecycle, then deleting its own course.
3. **Static verification.** `npm run typecheck` (server + client tsconfigs) and
   `npm run build` (tsc emit + Vite bundle) must both exit 0.

## 4. Risk areas and the cases that cover them

### R1 — A student reads a classmate's work
The single-submission route and the list route must apply the *same* filter, otherwise the
single row route is a bypass.
Covered by `submissions.test.ts` → *shows staff all submissions and students only their own*,
*returns 404 for a submission the caller may not read*; `dashboard.test.ts` → *never leaks
another student's work into a classmate's dashboard*.

### R2 — Unpublished work leaks to students
Draft/archived assignments must be **404, not 403** (a 403 confirms the id exists).
Covered by `courses.test.ts` (course 404 policy), `assignments.test.ts` (draft hidden, status
filter), `security.test.ts` (IDOR + *hides draft assignments … 404, not 403*),
`submissions.test.ts` (draft invisible while submitting).

### R3 — Cross-tenant access by a second teacher
Teacher B must not read, edit, grade, or delete anything in Teacher A's course.
Covered by `security.test.ts` → *keeps one teacher's course, roster, assignments and
submissions invisible to another*; `assignments.test.ts` → *blocks another teacher from editing
… (404)*; `courses.test.ts` → roster of an invisible course; `submissions.test.ts` → grading
and returning by an unrelated teacher (403/404).

### R4 — Deadlines decided by the client
A past-deadline submission must be refused unless `allowLate`, and the `is_late` flag must come
from the server clock.
Covered by `submissions.test.ts` → *refuses submission after the deadline…*,
*allows late submission … flagged is_late*.

### R5 — Grade durability
A grade can be recorded once; a second attempt is a 409 rather than a silent overwrite.
`is_late`, scores and feedback must survive resubmission rules (only an ungraded row may be
replaced).
Covered by `submissions.test.ts` → *refuses grading the same submission twice*,
*refuses a score above the assignment maximum*, *lets a student replace an ungraded submission
… but not once graded*, *returns for revision clears the score*.

### R6 — Concurrency
Two simultaneous submits or two simultaneous grades must not double-write.
The routes take Postgres advisory locks (`pg_advisory_xact_lock`) keyed per assignment+student
or per submission; the unique index backs them up. Covered by the resubmit/grade-conflict cases
in `submissions.test.ts`, which assert the second actor gets a deterministic 409.

### R7 — Authentication boundary and session revocation
401 on every protected route without a session, identical 401 for unknown account vs wrong
password, logout actually destroys the row, deactivation revokes sessions.
Covered by `auth.test.ts` and `security.test.ts` → *authentication boundary*.

### R8 — Role matrix
students cannot create courses/assignments/submissions-as-staff, grade, or administer users;
teachers cannot administer users; admins can do everything.
Covered by `security.test.ts` → *role-based access control (RBAC)* (the full matrix over 8
protected endpoints × 3 roles) plus per-feature assertions in each feature file.

### R9 — Request-level defences
CSP/helmet headers, CSRF custom header + Origin==Host, malformed JSON 400 (not 500), oversized
body 413, malformed UUID 400, no password hash in any response.
Covered by `security.test.ts` → *security headers and CSRF* and *input validation and error
hygiene*.

### R10 — Login throttling
10 failures per 15 minutes per (IP + email), then 429; keyed per email so one address cannot
lock out another; correct credentials still work below the threshold.
Covered by `auth.test.ts` → *login rate limiting* (3 cases, using a dedicated low-limit app
instance so the suite does not depend on production constants).

### R11 — SPA drives the real API
The client must prefix `/api`, surface server errors to the user, and never silently receive
`undefined` from a non-envelope 2xx. Role-gated routes must show the right pages.
Covered by the browser E2E (44 checks): login, course/assignment/enrolment/submission/grading/
return/resubmit/delete lifecycle, draft invisibility, deadline badge, /users guard for
students, mobile navigation.

## 5. Environment

- Node 20.19+, PostgreSQL 16 on port **55432** (cluster in `~/pgroot`).
- `TEST_DATABASE_URL` from `.env`; `config.isTest` routes the pool to it under Vitest.
- Vitest: `pool: 'forks'`, `fileParallelism: false`, one worker — a single shared test database
  with deterministic ordering.
- Browser: Chromium via Playwright; `source tools/browser-env.sh` first (the VM ships no system
  fonts, without which Chromium lays out zero-width text and never inserts keystrokes).

## 6. Entry / exit criteria

**Entry:** migrations apply cleanly, typecheck clean, production build succeeds.

**Exit (all required):**
- `npm run typecheck` → 0 errors (both tsconfigs)
- `npm run build` → exit 0
- `npm test` → **89/89**, repeated runs green
- Browser E2E → **44/44**, exit 0, 0 console errors, 0 page errors, 0 unexpected HTTP failures
- Production server: health 200, SPA + assets served with correct content types, security
  headers present, `X-Powered-By` absent
- `npm audit` → 0 vulnerabilities; gitleaks → 0 findings over all tracked files
- Dataset returned to seeded state (E2E residue deleted)
