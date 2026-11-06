<div align="center">

<img src="docs/readme/hero-banner.png" alt="Student Assignment Tracker — product banner featuring the login screen, administration dashboard, courses, users, assignments, and submission management" width="100%" />

<br />

# Student Assignment Tracker

### A complete academic workflow, from course enrolment to final grading.

An end-to-end academic management application featuring role-aware workspaces, course administration, assignment publishing, student submissions, grading, and auditable QA documentation.

<p>
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-149ECA?style=flat-square&logo=react&logoColor=white" alt="React" />
  <img src="https://img.shields.io/badge/Express-171A1D?style=flat-square&logo=express&logoColor=white" alt="Express" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square" alt="MIT license" /></a>
</p>

**[Explore the showcase](#product-showcase)** · **[Features](#core-capabilities)** · **[Local setup](#getting-started)** · **[QA evidence](#quality-assurance)** · **[Security](#security-and-privacy)**

</div>

---

## Product Showcase

<div align="center">
  <a href="docs/readme/product-showcase.png">
    <img src="docs/readme/product-showcase.png" alt="Student Assignment Tracker product showcase collage: login, admin dashboard, courses, users, assignments, submission review and roster management" width="100%" />
  </a>
  <p><sub>Designed showcase based on real local application screenshots. Select the image to view it at full resolution.</sub></p>
</div>

## Overview

**Student Assignment Tracker** brings the essential parts of an academic assignment lifecycle into a single interface. Administrators oversee users and courses; teachers manage assignments and grading; students follow course work and submission progress. The project combines a React/TypeScript interface, an Express API, a PostgreSQL database, and automated tests.

This repository is also a **software quality assurance portfolio project**: application functionality is supported by test plans, test cases, execution results, security notes, bug reports, and screenshots of role-specific workflows.

### What the application covers

| Area | Capabilities |
| :-- | :-- |
| **Identity & access** | Sign-in, sessions, and role-based access for administrators, teachers, and students |
| **Administration** | Institution-level dashboard, user account management, role and account-status controls |
| **Courses** | Create and manage courses, assign teaching responsibilities, review enrolments |
| **Course rosters** | View enrolled students and manage course enrolments |
| **Assignments** | Create, edit, publish, and review assignments with deadlines and point values |
| **Submissions** | Track student work and submission states; review submitted content |
| **Grading** | Grade and return work; monitor submissions awaiting review |
| **QA & security** | Integration tests, access-control tests, documented security checks, QA artefacts |

> **Demo data:** The screenshots show example local accounts and course data. They are illustrative development records, not production accounts or live institutional information.

## Core Capabilities

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧭 Role-aware dashboards</h3>
      View relevant activity and summary information for the signed-in role, including assignment and submission status.
    </td>
    <td width="50%" valign="top">
      <h3>📚 Course & roster management</h3>
      Maintain course information, teaching assignments, student enrolments, and rosters in one place.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>📝 Assignment lifecycle</h3>
      Organise assignments by course, control draft/published states, set deadlines, and configure scoring.
    </td>
    <td valign="top">
      <h3>✅ Submission & grading flow</h3>
      Follow submitted work from receipt through review and grading, with clear status indicators.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🔐 Access controls</h3>
      Authenticate users and enforce permitted actions through server-side role and ownership checks.
    </td>
    <td valign="top">
      <h3>🧪 QA-first implementation</h3>
      Verify critical workflows, API behaviour, permissions, and isolation through automated integration tests.
    </td>
  </tr>
</table>

## Real Application Screenshots

The product poster above is a designed collage. The screenshots below are **original application captures** retained in the repository as supporting evidence.

<table>
  <tr>
    <td width="50%" align="center" valign="top"><a href="docs/screenshots/admin/dashboard.png"><img src="docs/screenshots/admin/dashboard.png" alt="Real administrator dashboard screenshot" width="100%" /></a><br /><strong>Administrator dashboard</strong></td>
    <td width="50%" align="center" valign="top"><a href="docs/screenshots/admin/users.png"><img src="docs/screenshots/admin/users.png" alt="Real user administration screenshot" width="100%" /></a><br /><strong>User administration</strong></td>
  </tr>
  <tr>
    <td align="center" valign="top"><a href="docs/screenshots/teacher/assignments.png"><img src="docs/screenshots/teacher/assignments.png" alt="Real teacher assignment management screenshot" width="100%" /></a><br /><strong>Assignments</strong></td>
    <td align="center" valign="top"><a href="docs/screenshots/teacher/roster.png"><img src="docs/screenshots/teacher/roster.png" alt="Real teacher course roster screenshot" width="100%" /></a><br /><strong>Course roster</strong></td>
  </tr>
  <tr>
    <td align="center" valign="top"><a href="docs/screenshots/student/dashboard.png"><img src="docs/screenshots/student/dashboard.png" alt="Real student dashboard screenshot" width="100%" /></a><br /><strong>Student dashboard</strong></td>
    <td align="center" valign="top"><a href="docs/screenshots/student/graded.png"><img src="docs/screenshots/student/graded.png" alt="Real graded student assignment screenshot" width="100%" /></a><br /><strong>Graded work</strong></td>
  </tr>
</table>

**More evidence:** [Teacher screenshots](docs/screenshots/teacher/) · [Student screenshots](docs/screenshots/student/) · [Mobile screenshots](docs/screenshots/mobile/)

## Technology Stack

| Layer | Technologies / approach |
| :-- | :-- |
| Frontend | React, TypeScript, Vite, component-based pages |
| Backend | Node.js, Express, TypeScript, route-based modules |
| Database | PostgreSQL and SQL migration files |
| Authentication | Server-side authentication, session handling, role-based authorisation |
| Testing | Vitest with API/integration and security test suites |
| Development | npm, `tsx`, Windows PowerShell-compatible local workflow |
| Documentation | Markdown QA evidence, screenshots, API reference, security notes |

## System Architecture

```text
┌─────────────────────────────────────────────┐
│                 React Client                │
│  Login · Dashboards · Courses · Assignments │
│            Submissions · Grading            │
└──────────────────────┬──────────────────────┘
                       │ HTTP / JSON
┌──────────────────────▼──────────────────────┐
│              Express / TypeScript API       │
│         Authentication + Session Checks     │
│          Role / Ownership Validation        │
│    Auth · Courses · Assignments · Submissions│
│                  Dashboard                  │
└──────────────────────┬──────────────────────┘
                       │ SQL
┌──────────────────────▼──────────────────────┐
│                 PostgreSQL                  │
│          Migration-managed data model       │
└─────────────────────────────────────────────┘

       Vitest integration and security tests
                  ↳ isolated test DB
```

The frontend lives in [`client/`](client/), API modules in [`server/modules/`](server/modules/), and database scripts in [`server/db/`](server/db/). See the [API reference](docs/api.md) for endpoint details rather than treating the diagram as a full API specification.

## Getting Started

### Prerequisites

- **Node.js and npm** — the project was developed/tested locally with Node.js 22.x.
- **PostgreSQL** — local validation used PostgreSQL 16.x.
- A local development database and an appropriate database role.
- A terminal (examples below use **Windows PowerShell**).

### 1. Clone and install

```powershell
git clone https://github.com/dasunwijayathilaka/project-06-assignment-tracker.git
cd project-06-assignment-tracker
npm ci
```

> **Private repository:** Cloning requires GitHub access. This README does not claim a hosted public demo.

### 2. Configure local environment

```powershell
Copy-Item .env.example .env
```

Open `.env` **locally** and configure the environment variables documented by [`.env.example`](.env.example), including database connections and required secrets. Never place real passwords, tokens, connection strings, or session secrets into the README, screenshots, or Git history.

### 3. Prepare the development database

Review the migration and seed scripts before running any database-changing command:

- [`migrations/0001_init.sql`](migrations/0001_init.sql)
- [`server/db/migrate.ts`](server/db/migrate.ts)
- [`server/db/seed.ts`](server/db/seed.ts)

Use an **isolated development database**. The available npm commands can be inspected with `npm run`; follow the existing database setup instructions for your environment. The seed script creates **local demo data**, and required passwords must be supplied through local configuration rather than committed to source control.

### 4. Start the application

```powershell
npm run dev
```

Local development has been verified with the API listening on `127.0.0.1:3006` and the Vite development client at `127.0.0.1:5176` in the configured environment. Your ports may differ if your local configuration changes.

### Useful commands

| Command | Purpose |
| :-- | :-- |
| `npm ci` | Install dependencies from the lockfile |
| `npm run dev` | Start the local development workflow |
| `npm run typecheck` | Check TypeScript types |
| `npm run build` | Generate the production build |
| `npm test` | Run the Vitest test suite — **read test DB warning below first** |
| `npm run` | Display all scripts defined by this checkout |

> **Database safety:** Tests use an isolated test database and may reset its schema/data. **Do not run `npm test` against the development database or any database containing valuable information.** Configure and verify the dedicated test database, test role, and environment safeguards first. Refer to [test documentation](docs/test-plan.md) and [security notes](docs/security.md).

## Quality Assurance

This project includes a documented QA workflow with automated integration tests and supporting evidence. The validated local test run recorded **89 passing tests**; that is a **historical local result**, not a live CI status or a promise that every future environment will produce the same output.

**Coverage areas include:** authentication, course and assignment management, submissions, grading, dashboard behaviour, access permissions, request security, and cross-user/cross-tenant isolation.

| QA artefact | Description |
| :-- | :-- |
| [Test plan](docs/test-plan.md) | Scope, approach, and testing methodology |
| [Test cases](docs/test-cases.md) | Documented test scenarios and expectations |
| [Test results](docs/test-results.md) | Recorded outcomes and validation evidence |
| [Bug reports](docs/bug-reports.md) | Reported defects and investigation notes |
| [Known issues](docs/known-issues.md) | Documented limitations or outstanding issues |
| [API documentation](docs/api.md) | Endpoint and request/response reference |
| [Security documentation](docs/security.md) | Security assumptions, checks, and mitigations |

### Test suite organisation

```text
server/tests/
├── auth.test.ts
├── courses.test.ts
├── assignments.test.ts
├── submissions.test.ts
├── dashboard.test.ts
├── security.test.ts
├── global-setup.ts
├── setup.ts
└── helpers.ts
```

The automated tests are a useful verification layer, but do not replace manual review, security assessment, or production hardening.

## Security and Privacy

Security is a deliberate part of this portfolio implementation and its GitHub publishing workflow.

- **Role-based access:** authentication, permission, and ownership checks are implemented on the server.
- **Request protection:** tests exercise security-sensitive middleware and access rules, including CSRF/security-header behaviour.
- **Local secrets:** `.env` is intentionally excluded from Git; [`.env.example`](.env.example) is a placeholder-only configuration reference.
- **Isolated tests:** the test database is separate from the development database; database safety checks were applied during local validation.
- **Secret scanning:** the initial two-commit Git history and committed snapshot passed Gitleaks checks before publishing. This is a historical check, **not** a guarantee of zero vulnerabilities or secret exposure.
- **Git metadata privacy:** the published local commits were verified with GitHub noreply author/committer emails.

**Important:** This is a demonstration/portfolio application. Do not treat it as production-ready without reviewing deployment configuration, credentials, session handling, input validation, database privileges, operational monitoring, and dependencies. Never publish `.env` or real institutional/student data.

## Repository Layout

```text
project-06-assignment-tracker/
├── client/                   # React / TypeScript UI
│   └── src/
│       ├── components/
│       └── pages/
├── server/                   # Express API, middleware and modules
│   ├── db/                   # PostgreSQL migration and seed scripts
│   ├── middleware/
│   ├── modules/
│   └── tests/                # Vitest integration/security suites
├── migrations/               # SQL migrations
├── scripts/                  # Local development and QA helpers
├── docs/
│   ├── readme/               # Product banner and showcase artwork
│   ├── screenshots/          # Real role-specific UI captures
│   ├── api.md
│   ├── security.md
│   ├── test-plan.md
│   ├── test-cases.md
│   ├── test-results.md
│   ├── bug-reports.md
│   └── known-issues.md
├── .env.example              # Configuration template only
├── package.json
├── package-lock.json
├── vite.config.mts
├── vitest.config.mts
├── README.md
└── LICENSE
```

## Project Scope & Notes

- Built to demonstrate **full-stack engineering, QA strategy, automated testing, and security-conscious Git workflows**.
- Visuals and screenshots show **development data** and may reflect a particular seed dataset or test session.
- This repository contains application code and documentation, **not a live hosted deployment**.
- Consult [`docs/known-issues.md`](docs/known-issues.md) for the recorded state of limitations rather than assuming no issues remain.

## License

Licensed under the [MIT License](LICENSE). Copyright © 2026 `dasunwijayathilaka`.

---

<div align="center">
  <strong>Student Assignment Tracker</strong><br />
  <sub>Project 06 · Full-stack development · Software quality assurance · Academic workflow management</sub>
</div>
