# Test Cases — Student Assignment Tracker

89 automated integration cases (`server/tests/`) plus 44 browser checks (`scripts/e2e-ui.mjs`).

## Authentication — `auth.test.ts` (19)

| # | Case | Proves |
| --- | --- | --- |
| 1 | Login with valid credentials returns a safe user | session established, no hash in payload |
| 2 | Wrong password → generic message | no user enumeration |
| 3 | Unknown email → **identical** message | no user enumeration |
| 4 | Login payload validation (bad email, empty password) | 400 with `details` |
| 5 | `/me` returns the current session | cookie resolved to a user |
| 6 | `/me` and protected routes 401 without a session | authentication boundary |
| 7 | Logout destroys the session server-side | revocation, not just cookie expiry |
| 8 | Deactivating a user revokes their sessions | revocation cascades |
| 9 | Admin creates, reads and updates a user | CRUD + no `password_hash` anywhere |
| 10 | Duplicate email → 409 | unique index surfaced as conflict |
| 11 | Teacher/student blocked from listing or creating users (403) | user admin is admin-only |
| 12 | Admin cannot deactivate or re-role their own account | 400 self-lockout guard |
| 13 | PATCH unknown user id → 404 | no id probing |
| 14 | Empty user update → 400 | `refine` on the update schema |
| 15 | Teacher and admin can list active students; rows carry only id/name/email | enrolment directory leaks nothing extra |
| 16 | Student and anonymous caller blocked from the directory (403/401) | directory is staff-only |
| 17 | 429 after repeated failed logins for one email | login throttling fires |
| 18 | Limit is keyed per email — one address cannot lock out another | key = IP + email |
| 19 | Correct credentials still accepted below the threshold | limiter does not brick valid logins |

## Courses & enrollments — `courses.test.ts` (14)

| # | Case | Proves |
| --- | --- | --- |
| 1 | Teacher creates a course they own | ownership assigned server-side |
| 2 | Duplicate course code → 409 | conflict surfaced |
| 3 | Required-field validation (code/name too short) | 400 with `details` |
| 4 | Student cannot create a course (403) | `requireRole` |
| 5 | Course list scoped per role: student=enrolled, teacher=own, admin=all | core scoping rule |
| 6 | Another teacher's / unenrolled student's course → 404 (not 403) | no id probing |
| 7 | Owner renames a course; empty patch → 400 | update semantics |
| 8 | Admin can update any course | admin override |
| 9 | Malformed course id → 400 validation error | UUID guard before SQL |
| 10 | Enrol → roster shows the student → removal works | full enrolment lifecycle |
| 11 | Double enrolment → 409 | unique index, real feedback |
| 12 | Enrolling a non-student → 400 | role check on the target |
| 13 | Student cannot manage enrollments or read the roster (403) | roster is staff-only |
| 14 | Roster of an invisible course → 404 | visibility applies to roster too |

## Assignments — `assignments.test.ts` (11)

| # | Case | Proves |
| --- | --- | --- |
| 1 | Create a published assignment with the teacher's fields | field mapping |
| 2 | New assignment defaults to `draft` | default status is safe (invisible) |
| 3 | Validates `maxPoints`, `dueAt`, `title` | 400 with `details` |
| 4 | Drafts hidden from students, visible to staff | publication rule |
| 5 | Unknown `?status=` filter → 400 | whitelist |
| 6 | Owner updates an assignment; empty patch → 400 | partial update semantics |
| 7 | Another teacher editing → 404 | cross-tenant write blocked |
| 8 | Students cannot create or edit assignments (403) | `requireRole('teacher','admin')` |
| 9 | Delete allowed when ungraded; refused (409 + `details.graded`) once grading happened | grades are not silently destroyed |
| 10 | Assignments ordered by due date | deterministic list |
| 11 | Malformed assignment id → 400 | UUID guard |

## Submissions — `submissions.test.ts` (22)

| # | Case | Proves |
| --- | --- | --- |
| 1 | First submission accepted and flagged on time | happy path, `is_late=false` |
| 2 | `/mine` returns null before submitting, then the row | own-submission route |
| 3 | Replace an ungraded submission, but not once graded | resubmit rule + grade protection |
| 4 | Past deadline without `allowLate` → 409 | server-clock deadline |
| 5 | Past deadline **with** `allowLate` → accepted, `is_late=true` | late flag from server clock |
| 6 | Draft assignment → 404 for a student | unpublished is invisible |
| 7 | Unenrolled student → 404 (no probing) | enrollment enforced |
| 8 | Teacher/admin cannot submit as if students | role check |
| 9 | Submission payload validation (empty/oversized content) | 400 with `details` |
| 10 | Grade records score and grader | grading happy path |
| 11 | Score above `max_points` → 400 with `details.maxPoints` | grade ceiling |
| 12 | Grading twice → 409 | no silent overwrite by a second grader |
| 13 | Admin grades any submission; unrelated teacher refused | admin override vs tenant isolation |
| 14 | Student cannot grade (403) | grading is staff-only |
| 15 | Unknown submission id → 404 | no id probing |
| 16 | Grade payload validation (negative score) | 400 |
| 17 | Return reopens the work, **clears the score**, student can resubmit | return-for-revision semantics |
| 18 | Returning an already-returned submission → 409 | idempotence made explicit |
| 19 | Unrelated teacher/student cannot return work | tenant isolation |
| 20 | List shows staff everything, students only their own | visibility parity with the single route |
| 21 | A submission the caller may not read → 404 | single-row route cannot bypass the list filter |
| 22 | `?status=` filter works; unknown status → 400 | whitelist |

## Dashboard — `dashboard.test.ts` (6)

| # | Case | Proves |
| --- | --- | --- |
| 1 | Requires authentication (401) | boundary |
| 2 | Student gets outstanding work, per-course summary, recent activity | student shape |
| 3 | Teacher gets own courses, grading queue, totals | teacher shape |
| 4 | Admin gets an institution-wide rollup | admin shape |
| 5 | A classmate's work never appears in another student's dashboard | tenant isolation inside aggregates |
| 6 | `/api/health` responds unauthenticated | ops probe |

## Security — `security.test.ts` (17)

| # | Case | Proves |
| --- | --- | --- |
| 1 | Strict headers on API responses (CSP, nosniff, frame options, no `X-Powered-By`) | helmet config |
| 2 | Mutation without `X-Requested-With` → 403 | CSRF layer 1 |
| 3 | Mutation from a foreign `Origin` → 403 | CSRF layer 2 (Origin == Host) |
| 4 | Same-origin mutation still allowed (real listening server) | the guard is not over-strict |
| 5 | Every protected route 401 without a session (8 endpoints × roles) | authentication boundary |
| 6 | Invalid session cookie → treated as anonymous | cookie integrity |
| 7 | Every authenticated role can read dashboard + courses | least-privilege reads |
| 8 | Course/assignment creation restricted to teacher+admin | RBAC matrix |
| 9 | Grading actions restricted to teacher+admin | RBAC matrix |
| 10 | User administration restricted to admin | RBAC matrix |
| 11 | Teacher B cannot see Teacher A's course, roster, assignments, submissions | full IDOR sweep |
| 12 | Draft assignment hidden from an enrolled student (404, not 403) | publication + probing |
| 13 | Malformed id → validation error, no stack/internal leak | error hygiene |
| 14 | Well-formed unknown id → 404 | consistent not-found |
| 15 | Malformed JSON → 400 (not a 500) | body-parser error mapping |
| 16 | Oversized payload → 413 | 100kb limit enforced |
| 17 | No response anywhere contains a password hash | leak check across bodies |

## Browser E2E — `scripts/e2e-ui.mjs` (44 checks)

Runs against the **production build**, driving real forms and modals. Every artefact carries an
`E2E <epoch>` marker; the run deletes its own course at the end.

| Stage | Checks | What it proves |
| --- | --- | --- |
| Teacher login + dashboard | 3 | real form login lands on the role-shaped dashboard; nav shows Grading, hides Users |
| Create course (modal) | 2 | course is created and listed |
| Enrol via student dropdown | 3 | `GET /auth/students` feeds the picker; roster updates |
| Create open / draft / closed assignments | 2 | three assignments listed, draft badged |
| Publish via edit modal | 2 | a draft can be published and reverted through the UI |
| Student dashboard + visibility | 2 | open assignment is due next; draft is not listed to the student |
| Closed assignment | 2 | "deadline passed" badge shown, no submit button offered |
| Student submits (modal) | 3 | submission succeeds, shows submitted, no spurious late badge |
| Unrelated teacher | 1 | teacher B does not see the course |
| Grading queue → grade | 4 | queue links into the assignment; grade 91 recorded |
| Student sees the grade | 3 | score, feedback visible; Resubmit withheld while graded |
| Teacher returns for revision | 1 | status becomes returned |
| Student resubmits | 3 | score cleared, returned status shown, resubmission returns it to submitted |
| Admin users page | 4 | user table renders; no `password_hash` / hash material on screen |
| Course delete (cleanup) | 2 | confirmation dialog, then the course is gone |
| Route guard | 1 | student visiting `/users` gets the not-found page |
| Mobile 390×844 | 4 | hamburger visible, sidebar off-canvas, no horizontal overflow, nav toggles |

Totals also include the shared checks: no unhandled error, and every `PASS` is counted in
`E2E: 44/44`.
