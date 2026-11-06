# Known Issues & Limitations — Student Assignment Tracker

## Fixed during QA (see [bug-reports.md](bug-reports.md) for full detail)

1. **A classmate could fetch another student's submission by id** — `GET /api/submissions/:id`
   checked course membership but not ownership, while the list route filtered to own-only.
   Fixed: ownership/staff required, classmate now gets 404.
2. **Teachers had no way to find students to enrol** (only admin could list users) — fixed with
   `GET /api/auth/students` feeding a dropdown in the enrol modal.
3. **Assignment edit modal would save an empty `dueAt`** (Postgres returns a space separator,
   `datetime-local` needs `T`) — fixed with `.replace(' ', 'T')`.
4. **Submit button offered when submission could only fail** (closed assignment) — fixed with a
   `canSubmit` guard that shows a *deadline passed* badge instead.
5. **Submit-modal errors rendered behind the modal** — fixed by rendering the banner inside it.
6. **Admins were shown a Grading nav entry that always errored** — fixed: the nav entry and
   route are teacher-only.
7. Seven test-side expectations corrected (draft default, draft=404-not-409, CSRF Host mismatch,
   payload size, same-origin determinism, async UI waits) — see bug-reports T1–T7.

## Deliberate limitations (accepted for this scope)

### Product
- **No pagination.** Lists return bounded, role-filtered sets (the heaviest are the dashboard's
  `LIMIT 10/20/25`). A class with hundreds of assignments would need paged endpoints; the API
  envelope already carries room for a `meta` block but none is emitted yet.
- **No file uploads.** Work is plain text plus an optional URL (≤ 500 chars) — storage, virus
  scanning and quota handling were out of scope.
- **No grade-change history.** A grade can be recorded once; *return for revision* clears the
  score by design, so the previous mark is not preserved. There is no append-only audit trail of
  who changed a grade and when (beyond `graded_by`/`graded_at` on the current row).
- **No email/notification layer.** Deadlines, returns and grades are visible only when the user
  opens the app.
- **No password reset or self-service profile editing.** An admin can set a new password or
  deactivate an account; users cannot change their own.
- **Roster import is per-student.** Enrolment is one dropdown at a time (by user id) — no CSV
  bulk import, no class-link/token self-join.
- **Admin grading queue is not surfaced.** Admins can grade via an assignment page, but the
  *Grading* page and its queue are teacher-only because the dashboard's `gradingQueue` shape is
  returned only for the teacher role (BUG-006 fixed the dead nav entry rather than inventing an
  admin queue).
- **Course deletion cascades with no undo** — assignments, submissions and roster go with it.
  The UI warns with counts and requires confirmation; there is no soft-delete or recycle bin.
- **No cross-course analytics for teachers** — averages and counts are per course, aggregated
  from the same query the dashboard uses.

### Technical
- **Rate limits are in-process** (express-rate-limit default store): they reset on restart and
  are not shared between nodes. Fine for one node; a cluster needs Redis or similar.
- **No CSRF token** — instead: `SameSite=Lax` cookies + required `X-Requested-With` + Origin==Host
  (see [security.md](security.md) for the rationale).
- **Test DB parallelism is off by design.** Vitest runs with `fileParallelism: false` and a
  single worker because all suites share one test database; per-file parallelism would race on
  row resets.
- **`meta` envelope unused.** `client/src/api.ts` tolerates a `meta` pagination block but no
  endpoint emits one yet.

## Environment issues encountered (not product defects)

Recorded because they cost real debugging time and will recur on a fresh session:

1. **No system fonts → Chromium cannot lay out text.** Symptoms look exactly like a broken SPA:
   `fill()` and keystrokes leave inputs empty, anchors measure 0×0, `execCommand('insertText')`
   returns `false`, `setContent()`/`data:` navigations crash. Fix: DejaVu TTFs in `~/.fonts`
   (npm package `dejavu-fonts-ttf`) + fontconfig pointed at `chromelibs`; `tools/browser-env.sh`
   now bootstraps this automatically.
2. **Session restore wipes `node_modules`, `~/.cache/ms-playwright`, and the Postgres
   cluster state.** Reinstall from the lockfile (`npm ci`), `npx playwright install chromium`,
   and restart the cluster (`~/pgroot`, port 55432) when a session comes back empty.
3. **The production login limiter trips on repeat E2E runs** (10/15 min per email). The runner
   restarts the production process to clear the in-memory store; the shipped limit stays strict.

## Not attempted

- Multi-tenant sub-institutions (departments/schools within one deployment).
- Localization, timezone-aware due dates shown in the student's own zone (storage is UTC
  instants; display uses the browser's local zone).
- Accessibility audit beyond the basics applied here: labelled inputs (`Field`), `aria-modal`
  dialogs, focus management on open/close, Escape-to-close, `role="alert"`/`role="status"`
  banners, `:focus-visible` outlines, and a semantic `<nav>`/`<main>` structure — no full
  axe-core pass has been run.
- Load/stress testing; concurrency is covered functionally (advisory-lock cases in
  `submissions.test.ts`) rather than by throughput measurement.
