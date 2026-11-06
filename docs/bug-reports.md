# Bug Reports — Student Assignment Tracker

Defects found during implementation and QA (automated tests, code review, browser E2E) and
their resolution. Every defect listed here is **fixed and re-verified**.

---

## BUG-001 — A classmate could read another student's submission through the single-row route
- **Severity:** Critical (cross-tenant disclosure of coursework)
- **Detected by:** code review while writing `submissions.test.ts` — the route's own doc comment
  said "the student who owns it, or course staff", but the body only called `resolveAssignment`,
  which succeeds for *any* enrolled member of the course.
- **Root cause:** `GET /api/submissions/:id` checked course membership but never checked
  ownership. The list route (`GET /api/assignments/:id/submissions`) correctly filtered
  `s.student_id = $caller` for students, so the two routes disagreed — an enrolled classmate
  could not *list* a peer's work but could *fetch it directly* by id. The UI never linked to it,
  which is why integration tests that exercised the list route missed it.
- **Fix:** the route now resolves ownership first: if `row.student_id !== req.user.id` it calls
  `resolveAssignment` and requires `access.isStaff`, otherwise it throws `notFound` — the same
  404 the list route implies, so ids still cannot be probed.
- **Verified by:** `submissions.test.ts` → *returns 404 for a submission the caller may not read*
  and *shows staff all submissions and students only their own*; `security.test.ts` cross-tenant
  sweep; 89/89.

---

## BUG-002 — Teachers had no way to find students to enrol (dead-end roster UX)
- **Severity:** High (a core teacher workflow was unusable without hand-copying UUIDs)
- **Detected by:** building the enrol modal against the real API — the only user-listing route
  is `GET /api/auth/users`, which is **admin only**, so a teacher enrolling a student had no
  screen that could produce a student id. The modal originally asked the teacher to paste a
  UUID from somewhere unspecified.
- **Fix:** added `GET /api/auth/students` (teacher + admin), returning only
  `{ id, displayName, email }` for **active students**, ordered by name — enough to drive a
  picker, without exposing other roles, inactive accounts, or credential material. The enrol
  modal is now a dropdown that marks already-enrolled students as disabled and shows a live
  count of who is still available.
- **Verified by:** `auth.test.ts` → *lets teachers and admins list active students only*
  (asserts `role` and `password_hash` are absent) and *blocks students from browsing the
  directory*; E2E *enrol modal lists active students*, *dropdown contains student1*,
  *student1 appears on the roster after enrolling*.

---

## BUG-003 — Edit modal pre-filled an invalid `dueAt`, so saving any assignment would 400
- **Severity:** High (edit/publish flow would fail on first use)
- **Detected by:** reading the Postgres `due_at::text` format before running the E2E — the API
  returns `2026-11-01 23:59:00+00` (space separator), but `<input type="datetime-local">` only
  accepts `2026-11-01T23:59` (T separator). `value` would silently sanitize to `''`, producing
  an empty `dueAt` and a 400 on save.
- **Fix:** `defaultValue={editAssignment.due_at.slice(0, 16).replace(' ', 'T')}` in the
  assignment edit modal. The create modal was already correct (it ships empty).
- **Verified by:** E2E *edit modal publishes the draft assignment* — opens the modal on a real
  assignment, changes status, saves, and confirms the badge flipped; then reverts to draft.

---

## BUG-004 — The submit button was offered when submission could only fail
- **Severity:** Medium (invited a guaranteed 409 and read as a broken feature)
- **Detected by:** tracing the server rule for the closed-assignment E2E check. The student card
  header showed **Submit work** for any published assignment, but the server refuses a past
  deadline unless `allowLate` — so on a closed assignment the user could open the modal, write
  their work, and be rejected.
- **Fix:** `canSubmit = isOpen && (!pastDue || allowLate)` now drives both the card header and
  the empty-state action; when submission is impossible the header shows a **deadline passed**
  badge instead of a button.
- **Verified by:** E2E *closed assignment shows the deadline-passed badge* and *closed
  assignment offers no submit button*.

---

## BUG-005 — Server errors during submit were invisible behind the modal
- **Severity:** Medium (failures looked like a silent hang)
- **Detected by:** reviewing the error path after adding BUG-004's badge. `ErrorBanner` for the
  submit flow rendered at page level, underneath the open modal overlay — a 409 (deadline moved
  under the user) or a validation error would be set in state but not visible.
- **Fix:** an `ErrorBanner` is now rendered **inside** the submit modal, bound to the same state
  and dismissible.
- **Verified by:** E2E submit flows (success banners observed); typecheck; code review of the
  modal render order.

---

## BUG-006 — Admins were shown a Grading nav entry that always errored
- **Severity:** Low (broken navigation for one role)
- **Detected by:** checking `GradingPage`'s data contract against the dashboard route — only
  the *teacher* shape contains `gradingQueue`; the admin shape does not, so the page's own guard
  rejected admins with "only available to teachers".
- **Fix:** the sidebar renders **Grading for teachers only**, and `App.tsx` registers the
  `/grading` route for `role === 'teacher'` only, so an admin can no longer reach a page that
  cannot work. (Admins still get submission visibility through the dashboard rollup and the
  per-course pages.)
- **Verified by:** E2E *teacher nav includes Grading and excludes Users*,
  *admin nav includes Users*; `dashboard.test.ts` admin shape.

---

## Test-side defects (7) — assertions that did not match real, correct behaviour

These were bugs in my test expectations, not in the product; each is listed because the fix had
to be justified by reading the code, not by loosening the assertion.

| # | Test expectation was | Actual (correct) behaviour | Fix |
| --- | --- | --- | --- |
| T1 | assignment created without `status` would be `published` | schema defaults to **`draft`** (safe default) | send `status: 'published'` explicitly where the test means published |
| T2 | submitting to a draft assignment returns **409** "not open" | `resolveAssignment` throws **404** for students first — a draft must not be admitted to exist | assert 404 |
| T3 | `Origin: http://localhost:3006` should pass CSRF | supertest's real Host is `127.0.0.1:<ephemeral>` — Origin≠Host correctly returned **403** | drive the same-origin case from a real listening server so Origin and Host match |
| T4 | a ~100 KB payload should be **413** | the body was *under* the 100 kb limit → **400** was right | send a body that genuinely exceeds 100 kb |
| T5 | same-origin mutation should be 200 | (same root cause as T3) ephemeral Host header | same fix: real listening server, captured Host used as Origin |
| T6 | draft assignment row still visible after publishing | status filter/list state hadn't settled yet | assert on the refreshed row (and made status explicit in the POST body) |
| T7 | count-based UI assertions returned immediately | dashboard/list data arrives **async** after the route renders | added `eventually()` (waitFor visible, bounded 10 s) instead of instant `.count()` |

Nothing was marked `skip`, no assertion was weakened to make a run pass, and no error was
swallowed: every fix above changes the test to describe the behaviour the code is *supposed* to
have, and the product-side bugs (001–006) were fixed in the product.

---

## Environment issue (not a product defect) — Chromium could not lay out text
- **Symptom:** `page.fill()` and even real keystrokes silently left inputs empty; anchors
  measured 0×0; `document.execCommand('insertText')` returned `false`; `page.setContent()` and
  a `data:` navigation crashed the browser. Looked exactly like a broken React app.
- **Root cause:** the VM ships **no system fonts**, and the session restore had wiped
  `/usr/share/fonts`. Without any font, Chromium's text layout pipeline collapses (0×0 boxes,
  no text insertion) while JS, clicks, fetch and navigation keep working — which is why the
  login POST went out with `{"email":"","password":""}`.
- **Fix:** install DejaVu TTFs into `~/.fonts` from npm (`dejavu-fonts-ttf`) and point
  fontconfig at the copy shipped in `chromelibs` plus a writable cache.
  `tools/browser-env.sh` now bootstraps this automatically and is sourced by the E2E runner;
  `run-p6-e2e.sh` does the same for this project.
- **Verified by:** typing `hello` into a plain `<input>` returns `hello`; `h1` box measures
  291×25 instead of 0×0; then the full E2E passed 44/44 twice.

---

## Runner issue (not a product defect) — production login limiter exhausted across repeat runs
- **Symptom:** on the 3rd+ consecutive E2E run, `login()` timed out at `waitForURL` with no
  error banner.
- **Root cause:** the production limit is **10 logins per 15 minutes per (IP + email)** — a real
  security control the suite must not weaken. Four runs in one window push each account past it
  (429), so login never navigates.
- **Fix:** the runner restarts the production process before each run, which clears the
  in-memory rate-limit store and gives every run a fresh window **while leaving the shipped
  limit strict**. `login()` also now surfaces the page's own error banner on failure instead of
  a bare navigation timeout, so a 429 reads as "login as … did not navigate: Too many requests".
- **Verified by:** repeated back-to-back runs all reach 44/44; the limit itself still fires
  (confirmed with a direct probe returning 429).
