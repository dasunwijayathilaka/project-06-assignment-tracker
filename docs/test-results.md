# Test Results — Student Assignment Tracker

All results below are from actual executions on **2026-10-17** against the real PostgreSQL
test database and, for the browser stage, the **production build** (`NODE_ENV=production`,
`node dist/server/index.js`).

## Summary

| Stage | Result |
| --- | --- |
| Typecheck (server + client tsconfigs) | ✅ 0 errors |
| `npm run build` (tsc emit + Vite bundle) | ✅ exit 0 — SPA 314.37 kB JS / 11.75 kB CSS |
| `npm test` | ✅ **89/89 passed**, repeated green runs (suite ~24s) |
| Browser E2E (production build) | ✅ **44/44 checks, exit 0** — 0 console errors, 0 page errors, 0 unexpected HTTP failures |
| Production runtime (port 3006) | ✅ health ok, SPA + assets served, security headers present |
| `npm audit` | ✅ 0 vulnerabilities |
| gitleaks 8.30.1 | ✅ 0 findings across all 74 tracked files (scanner self-test passes) |

## Integration suite — `npm test`

```
 Test Files  6 passed (6)
      Tests  89 passed (89)
   Duration  24.17s (tests 92%, import 6%, transform 2%)
```

| File | Tests | Duration |
| --- | --- | --- |
| `server/tests/auth.test.ts` | 19 | 2.49s |
| `server/tests/courses.test.ts` | 14 | 2.75s |
| `server/tests/assignments.test.ts` | 11 | 2.72s |
| `server/tests/submissions.test.ts` | 22 | 7.71s |
| `server/tests/security.test.ts` | 17 | 2.43s |
| `server/tests/dashboard.test.ts` | 6 | 1.33s |

Case-by-case detail: [test-cases.md](test-cases.md).

### Coverage of the risk register

Every risk in [test-plan.md](test-plan.md) §4 has at least one passing case; the multi-tenant
(R3), deadline (R4), grade-durability (R5) and RBAC-matrix (R8) areas each have several.

## Browser E2E — production build

```
E2E: 44/44 checks passed
consoleErrors: []   pageErrors: []   failedRequests: []
```

Run with `source tools/browser-env.sh` then
`node scripts/e2e-ui.mjs http://localhost:3006` (the sandbox helper `run-p6-e2e.sh` restarts
the production server first so the in-memory login limiter starts fresh).

The run exercises, through the real UI:

1. teacher login → dashboard → create course → enrol student1 → create three assignments
   (open / draft / closed) → publish and revert a draft;
2. student login → sees the open assignment, **cannot see the draft**, sees the
   *deadline passed* badge with no submit button on the closed one → submits;
3. unrelated teacher does **not** see the course;
4. teacher grading queue → grades 91 → student sees score + feedback, no Resubmit button;
5. teacher returns for revision → score cleared → student resubmits → back to submitted;
6. admin users page (no credential material on screen);
7. course deleted through its confirmation dialog (self-cleaning);
8. student route guard on `/users`; mobile 390×844 navigation + overflow checks.

Repeat runs are safe: artefacts are marked `E2E <epoch>` and the run deletes only its own
course.

## Production runtime probes

Started with `NODE_ENV=production node dist/server/index.js`:

- `GET /api/health` → **200** `{ status: 'ok', service: 'assignment-tracker' }`
- `/` → **200** `text/html` (SPA shell, `Cache-Control: no-store`)
- hashed JS/CSS assets → **200** with correct content types
- Security headers present on responses: CSP (`default-src 'self'`, `frame-ancestors 'none'`),
  `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Referrer-Policy: no-referrer`,
  `Cross-Origin-Resource-Policy: same-origin`; `X-Powered-By` **absent**
- Login throttling probe: repeated failed logins for one email → **429**

## Static / supply-chain

- `npm run typecheck` → `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.client.json`
  exits 0 with no diagnostics.
- `npm run build` → full script (typecheck → server emit → `vite build`) exits 0.
- `npm audit` → `found 0 vulnerabilities`.
- gitleaks `detect` per tracked file (`git ls-files --cached --others --exclude-standard`):
  **74 files scanned, 0 findings**. `.env` is excluded by `.gitignore` (verified with
  `git check-ignore`), and the scanner itself was self-tested against a canary and against a
  real secret in `.env` — both detected — so "0 findings" means "not missed".

## Environment note (not a product defect)

The VM ships **no system fonts**, and a session restore wipes `/usr/share/fonts`. Without at
least one font, Chromium starts but lays out every text box at 0×0 and never inserts keystrokes
(`execCommand('insertText')` returns `false`) — which presents exactly like a broken React app
(`fill` silently no-ops, anchors measure 0px wide). Root-caused by isolating it to a plain
`<input>` on a `data:` page; fixed by installing DejaVu TTFs into `~/.fonts` from npm and
pointing fontconfig at them (`tools/browser-env.sh` now bootstraps this automatically).

## Defects found and fixed

See [bug-reports.md](bug-reports.md) for the full list with root causes and fixes.
