# Security Notes — Student Assignment Tracker

## Threat model & scope

A school system holding coursework and grades. The assets are **academic integrity** (a student's
work and grade must be readable only by its owner and course staff), **grade durability** (a
recorded grade must never be silently overwritten or erased), and **teacher privacy** (one
teacher's courses and rosters must be invisible to another).

Adversaries considered: a curious or malicious student trying to read a classmate's submission or
to see unpublished assignments; a student trying to submit past the deadline or to alter a graded
row; a teacher attempting to grade or read outside their own courses; an attacker forging
cross-site requests with a victim's cookie; SQL injection through any field; account enumeration
and credential stuffing; two grades or two submits racing each other; and probing of UUIDs to
discover what exists.

## Controls implemented (server-side)

### Authentication
- Passwords hashed with **scrypt** (N=16384, r=8, p=1, 64-byte key) from Node's standard library —
  memory-hard per RFC 7914. No custom cryptography, no bcrypt dependency.
- Session cookie `assign06_sid`: `httpOnly`, `SameSite=Lax`, `Secure` in production, `path=/`,
  7-day expiry.
- Sessions are **rows** in `sessions` holding only `token_hash` (SHA-256 of the random token), so
  logout and account deactivation **revoke** server-side instead of waiting for cookie expiry;
  `attachUser` re-reads the row on every request and requires `u.is_active = true`.
- Login failures return an **identical 401** ("Invalid email or password") for an unknown account
  and a wrong password, and an unknown account still runs a **dummy hash comparison**, so neither
  status code nor timing enumerates accounts.
- **Throttling:** 10 login attempts per 15 minutes keyed by **IP + submitted email** (verified
  10×401 → 429, and that one address cannot lock out another). General API routes: 600/min per IP.

### Authorization
- Role gates are `requireAuth` / `requireRole('teacher','admin') | ('admin') | ('student')`,
  evaluated **per route on the server** — the client's route guards are cosmetic.
- `resolveCourse` / `resolveAssignment` in `server/lib/access.ts` are the single place that
  decides visibility:
  - a course is visible only to its owning teacher, admins, and **enrolled** students;
  - **everyone else gets 404, not 403** — a 403 would confirm the id exists, so UUIDs cannot be
    probed for existence;
  - students additionally cannot see `draft`/`archived` assignments (404), so unpublished work is
    never admitted to exist.
- Cross-tenant writes follow the same rule: another teacher editing/grading/deleting in someone
  else's course gets 404 (or 403 for grade/return, which first prove existence of their own
  submission).
- **Submission visibility is enforced identically on both routes.** The list route filters
  `student_id = caller` for students; the single-row route re-checks ownership and falls back to
  404 for a classmate (BUG-001 — these had disagreed, letting an enrolled peer fetch work by id).

### Grade & submission integrity
- One submission per student per assignment, backed by a **unique index**, and the write path
  takes `pg_advisory_xact_lock(hashtext('submit|assignment|student'))` so two concurrent submits
  cannot both insert or both overwrite.
- Grading and returning take `pg_advisory_xact_lock(hashtext('grade|<submission id>'))` and read
  `FOR UPDATE`, so two simultaneous grade actions cannot both pass the status check; the second
  gets a deterministic **409** instead of silently overwriting the first's score and grader.
- A `graded` submission cannot be replaced by the student (409) and cannot be re-graded (409);
  returning it clears `score`/`graded_by`/`graded_at` so the gradebook never shows a stale mark.
- Scores are range-checked server-side against `max_points` (400 with `details.maxPoints`), and
  `max_points` itself cannot be lowered below an existing score (assignment delete refuses with
  409 while graded submissions exist, directing the teacher to archive).
- Deadlines are decided by the **server clock** (`Date.now()` vs `due_at`), never by anything the
  client sends; `is_late` is written server-side.

### Request-level defences
- **CSAF (two layers):** every `POST/PUT/PATCH/DELETE /api/...` must carry
  `X-Requested-With: XMLHttpRequest` (cross-site forms cannot set it), and an `Origin` header,
  when present, must have the **same host as the request**. Verified by test — a foreign Origin
  is 403 and a genuine same-origin mutation is still 200.
- **CORS** allowlist (app origin + the two Vite dev origins) with `credentials: true`; unknown
  origins receive no CORS headers.
- **helmet CSP:** `default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`,
  `base-uri 'self'`, `form-action 'self'`, `connect-src 'self'`; `script-src 'self'` in
  production (no `unsafe-inline` for scripts), plus `nosniff`, `Referrer-Policy: no-referrer`,
  `Cross-Origin-Resource-Policy: same-origin`, HSTS in production, and `X-Powered-By` disabled.
- **Body limit 100 KB** (`entity.too.large` → 413); malformed JSON → 400 (never a 500).
- Zod validation on every body, query and param; malformed UUIDs are rejected as 400 **before**
  any SQL runs; validation failures return `details: [{ path, message }]` with no internals.
- Unexpected errors are logged server-side only and returned as a generic `internal_error` —
  no stack traces, no SQL, no env values in responses.

### Data handling
- Parameterised SQL everywhere (no string concatenation of user input); the only dynamic SQL is
  a whitelist-built `SET col = $n` list keyed from a fixed `Record<string,string>` map.
- Queries select explicit columns; `password_hash` and `token_hash` are never selected into a
  response path (asserted for every auth response and for the whole user list in tests).
- The student directory (`/auth/students`) exposes only `{id, displayName, email}` for active
  students, and only to teachers/admins — enough to enrol, nothing else.

## Verified by

| Control | Test |
| --- | --- |
| Headers, CSRF header, Origin==Host, same-origin still works | `security.test.ts` (4) |
| 401 on every protected route; invalid cookie treated as anonymous | `security.test.ts` (2) |
| Full RBAC matrix over protected endpoints × 3 roles | `security.test.ts` (4) |
| Cross-tenant sweep + draft 404-not-403 | `security.test.ts` (2) |
| Error hygiene: malformed id/JSON, unknown id, 413, no hash anywhere | `security.test.ts` (5) |
| Account enumeration (identical 401) + session revocation | `auth.test.ts` |
| Login throttling and its per-email keying | `auth.test.ts` (3) |
| Submission ownership parity between list and single-row routes | `submissions.test.ts` (2) |
| Grade/return tenant + role restrictions, double-grade 409 | `submissions.test.ts` |
| Classmate's work absent from another student's dashboard | `dashboard.test.ts` |
| Production build serves CSP/nosniff/frame options, no `X-Powered-By` | manual probe, recorded in [test-results.md](test-results.md) |

Browser E2E additionally confirms the admin user list shows **no** credential material on screen
and that students cannot reach `/users`.

## Secrets & supply chain

- `.env` is **gitignored** (verified: `git check-ignore .env`); `.env.example` carries
  placeholders only. No credential appears in any tracked file.
- gitleaks 8.30.1 scanned all **74** tracked files → **0 findings**; the scanner was self-tested
  (canary + the real `.env` secret both detected), so 0 findings means "not missed".
- `npm audit` → **0 vulnerabilities**.

## Residual risks & deliberate choices

- **No CSRF token.** With `SameSite=Lax` cookies plus the custom-header requirement plus
  Origin==Host, a token would add state without covering a case those three do not already
  block; noted here so the choice is visible rather than implicit.
- **Grading is a single step.** A teacher can grade and can return-for-revision; there is no
  second-teacher moderation or grade-change audit trail. A returned grade's history is not kept
  (the score is cleared by design). If institutional grade appeals matter, an append-only
  `grade_events` table is the next step.
- **Course deletion cascades** to assignments, submissions and the roster with no undo. The UI
  requires an explicit confirmation naming the counts; there is no soft-delete. Recoverability is
  a deployment/backup concern, not an application feature.
- **Rate limits are in-memory** (per process): they reset on restart and are not shared across
  instances. Fine for a single-node portfolio deployment; a multi-node deployment needs a shared
  store. The E2E runner restarts the process to get a fresh window rather than lowering the limit.
- **Session cookie carries no IP/UA binding**, so a stolen cookie works until logout/expiry;
  mitigated by short-ish TTL (7 days), `httpOnly` + `SameSite=Lax` + `Secure`.
