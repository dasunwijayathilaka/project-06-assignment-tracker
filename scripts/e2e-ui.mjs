/**
 * Interactive browser E2E against the production build (port 3006).
 *
 * Lifecycle exercised through the real UI, end to end:
 *   teacher creates a course -> enrols student1 -> creates 3 assignments
 *   (one open, one draft, one closed) -> student submits -> teacher grades ->
 *   teacher returns for revision -> student resubmits -> teacher deletes the
 *   course again. Every artefact carries a unique marker, so a re-run never
 *   collides with previous residue.
 *
 * Usage: node scripts/e2e-ui.mjs <baseURL>
 */
import { chromium } from 'playwright';

const baseURL = process.argv[2];
if (!baseURL) {
  console.error('Usage: node scripts/e2e-ui.mjs <baseURL>');
  process.exit(2);
}

const PASS = process.env.E2E_PASSWORD ?? 'LocalDemo!2026';
const marker = `E2E ${Date.now()}`;
const courseCode = `E2E${String(Date.now()).slice(-8)}`;

const report = { checks: [], consoleErrors: [], pageErrors: [], failedRequests: [], marker, courseCode };
const failures = [];
const check = (name, ok, detail = '') => {
  report.checks.push({ name, ok, detail });
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) report.consoleErrors.push(m.text().slice(0, 200));
});
page.on('pageerror', (e) => report.pageErrors.push(String(e).slice(0, 200)));
page.on('response', (r) => {
  if (r.status() >= 400 && !r.url().includes('/api/auth/me')) {
    report.failedRequests.push(`${r.status()} ${r.url().replace(baseURL, '')}`);
  }
});

async function login(email) {
  await page.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#email', email);
  await page.fill('#password', PASS);
  await page.click('button[type="submit"]');
  try {
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  } catch (err) {
    // Surface the page's own error (e.g. the production login limiter) rather
    // than a bare navigation timeout, which hides the real cause.
    const banner = await page.locator('.alert-error').first().textContent().catch(() => '');
    throw new Error(`login as ${email} did not navigate: ${(banner ?? '').trim() || 'no error banner shown'}`);
  }
}
async function logout() {
  await page.click('button:has-text("Sign out")');
  await page.waitForURL(/\/login/, { timeout: 15000 });
}
/** Waits for a locator to appear; returns whether it did. Data on these pages
 *  loads asynchronously after the route renders, so positive assertions must
 *  wait rather than count immediately. */
async function eventually(locator, timeout = 10000) {
  try {
    await locator.first().waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}
async function openCourseByCode(code) {
  await page.goto(`${baseURL}/courses`, { waitUntil: 'networkidle' });
  const link = page.locator('tbody tr', { hasText: code }).first().locator('a').first();
  await link.click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
}
/** datetime-local value for an offset in ms from now. */
function dtLocal(offsetMs) {
  const d = new Date(Date.now() + offsetMs);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

try {
  /* ---------------- 1. teacher: login + dashboard ------------------------- */
  await login('teacher@assign.local');
  check('teacher login lands on the teaching dashboard', (await page.textContent('h1')).includes('Teaching dashboard'));
  const tNav = await page.locator('.nav-link').allTextContents();
  check('teacher nav includes Grading and excludes Users',
    tNav.some((t) => t.includes('Grading')) && !tNav.some((t) => t.includes('Users')),
    JSON.stringify(tNav));
  check('teacher dashboard renders stat cards', (await page.locator('.stat-card').count()) >= 4);
  await page.screenshot({ path: 'docs/screenshots/teacher/dashboard.png', fullPage: true });

  /* ---------------- 2. teacher: create a course (real modal) -------------- */
  await page.goto(`${baseURL}/courses`, { waitUntil: 'networkidle' });
  await page.click('.page-header button:has-text("New course")');
  await page.fill('.modal #course-code', courseCode);
  await page.fill('.modal #course-name', `${marker} Course`);
  await page.fill('.modal #course-term', 'E2E Term');
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('creating a course confirms with a success banner', true);
  const courseRow = page.locator('tbody tr', { hasText: courseCode });
  check('new course appears in the course list', await eventually(courseRow));
  await page.screenshot({ path: 'docs/screenshots/teacher/course-created.png', fullPage: true });

  /* ---------------- 3. teacher: enrol student1 (dropdown of students) ----- */
  await openCourseByCode(courseCode);
  await page.click('.tab:has-text("Roster")');
  await page.click('.card-header button:has-text("Enrol student")');
  await page.waitForSelector('.modal #enrol-id');
  const optionCount = await page.locator('.modal #enrol-id option').count();
  check('enrol modal lists active students', optionCount > 1, `options=${optionCount}`);
  const studentValue = await page.$eval('#enrol-id', (sel) => {
    const opt = [...sel.options].find((o) => o.textContent.includes('student1@assign.local'));
    return opt ? opt.value : null;
  });
  check('dropdown contains student1', Boolean(studentValue));
  await page.selectOption('.modal #enrol-id', studentValue);
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  const rosterRow = page.locator('tbody tr', { hasText: 'student1@assign.local' });
  check('student1 appears on the roster after enrolling', await eventually(rosterRow));
  await page.screenshot({ path: 'docs/screenshots/teacher/roster.png', fullPage: true });

  /* ---------------- 4. teacher: create open / draft / closed assignments -- */
  await page.click('.tab:has-text("Assignments")');
  async function createAssignment(title, dueAt, { status = 'published', allowLate = false } = {}) {
    await page.click('.page-header button:has-text("New assignment")');
    await page.waitForSelector('.modal #a-title');
    await page.fill('.modal #a-title', title);
    await page.fill('.modal #a-desc', `Created by the E2E suite (${marker}).`);
    await page.fill('.modal #a-due', dueAt);
    await page.fill('.modal #a-points', '100');
    await page.selectOption('.modal #a-status', status);
    if (allowLate) await page.check('.modal #a-late');
    await page.click('.modal button[type="submit"]');
    await page.waitForSelector('.alert-success', { timeout: 10000 });
    await page.locator('.alert-success .alert-close').click().catch(() => {});
  }
  const openTitle = `${marker} Open Lab`;
  const draftTitle = `${marker} Draft Essay`;
  const closedTitle = `${marker} Closed Quiz`;
  await createAssignment(openTitle, dtLocal(7 * 864e5));
  await createAssignment(draftTitle, dtLocal(14 * 864e5), { status: 'draft' });
  await createAssignment(closedTitle, dtLocal(-2 * 864e5));
  await eventually(page.locator(`tbody tr:has-text(${JSON.stringify(openTitle)})`));
  await eventually(page.locator(`tbody tr:has-text(${JSON.stringify(draftTitle)})`));
  await eventually(page.locator(`tbody tr:has-text(${JSON.stringify(closedTitle)})`));
  const aRows = await page.locator('tbody tr').allTextContents();
  check('all three assignments are listed for the teacher',
    aRows.some((t) => t.includes(openTitle)) && aRows.some((t) => t.includes(draftTitle)) && aRows.some((t) => t.includes(closedTitle)));
  check('draft shows its draft badge to staff', aRows.find((t) => t.includes(draftTitle))?.includes('draft'));
  await page.screenshot({ path: 'docs/screenshots/teacher/assignments.png', fullPage: true });

  /* ---------------- 5. teacher: publish flow via edit modal ---------------- */
  await page.locator('tbody tr', { hasText: draftTitle }).first().locator('button:has-text("Edit")').click();
  await page.waitForSelector('.modal #ea-title');
  await page.selectOption('.modal #ea-status', 'published');
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  await page.locator('.alert-success .alert-close').click().catch(() => {});
  check('edit modal publishes the draft assignment', await eventually(page.locator(`tbody tr:has-text(${JSON.stringify(draftTitle)}):has-text("published")`)));
  // revert to draft so the visibility test below is meaningful
  await page.locator('tbody tr', { hasText: draftTitle }).first().locator('button:has-text("Edit")').click();
  await page.waitForSelector('.modal #ea-title');
  await page.selectOption('.modal #ea-status', 'draft');
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  await page.locator('.alert-success .alert-close').click().catch(() => {});
  await eventually(page.locator(`tbody tr:has-text(${JSON.stringify(draftTitle)}):has-text("draft")`));
  await logout();

  /* ---------------- 6. student: dashboard + visibility rules -------------- */
  await login('student1@assign.local');
  check('student login lands on My dashboard', (await page.textContent('h1')).includes('My dashboard'));
  const sNav = await page.locator('.nav-link').allTextContents();
  check('student nav excludes Grading and Users', !sNav.some((t) => /grading|users/i.test(t)), JSON.stringify(sNav));
  const dueCard = page.locator('.card', { hasText: 'Due next' }).first();
  await eventually(page.locator(`.card tbody tr:has-text(${JSON.stringify(openTitle)})`));
  const upcomingText = (await dueCard.textContent().catch(() => '')) ?? '';
  check('student dashboard lists the open assignment as due next', upcomingText.includes(openTitle), upcomingText.slice(0, 120));
  await page.screenshot({ path: 'docs/screenshots/student/dashboard.png', fullPage: true });

  await openCourseByCode(courseCode);
  await eventually(page.locator(`tbody tr:has-text(${JSON.stringify(openTitle)})`));
  await eventually(page.locator(`tbody tr:has-text(${JSON.stringify(closedTitle)})`));
  const studentRows = await page.locator('tbody tr').allTextContents();
  check('student sees both published assignments', studentRows.some((t) => t.includes(openTitle)) && studentRows.some((t) => t.includes(closedTitle)));
  check('student does not see the draft assignment', !studentRows.some((t) => t.includes(draftTitle)), JSON.stringify(studentRows.map((r) => r.slice(0, 40))));

  /* ---------------- 7. student: closed assignment cannot be submitted ----- */
  await page.locator('tbody tr', { hasText: closedTitle }).first().locator('a').first().click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  check('closed assignment shows the deadline-passed badge', await eventually(page.locator('.badge-warning:has-text("deadline passed")')));
  check('closed assignment offers no submit button', (await page.locator('button:has-text("Submit work")').count()) === 0);
  await page.screenshot({ path: 'docs/screenshots/student/closed-assignment.png', fullPage: true });

  /* ---------------- 8. student: submit work through the real modal -------- */
  await openCourseByCode(courseCode);
  await page.locator('tbody tr', { hasText: openTitle }).first().locator('a').first().click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  await page.click('button:has-text("Submit work")');
  await page.waitForSelector('.modal #sub-content');
  await page.fill('.modal #sub-content', `${marker} first attempt, submitted through the browser UI.`);
  await page.fill('.modal #sub-url', 'https://example.com/e2e-repo');
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('submission confirms with a success banner', true);
  check('my submission shows as submitted', await eventually(page.locator('.badge:has-text("submitted")')));
  check('no late badge on an on-time submission', (await page.locator('.badge-warning:has-text("late")').count()) === 0);
  await page.screenshot({ path: 'docs/screenshots/student/submitted.png', fullPage: true });
  await logout();

  /* ---------------- 9. unrelated teacher sees nothing --------------------- */
  await login('teacher2@assign.local');
  await page.goto(`${baseURL}/courses`, { waitUntil: 'networkidle' });
  const otherRows = await page.locator('tbody tr').allTextContents();
  check('another teacher does not see the course', !otherRows.some((t) => t.includes(courseCode)), JSON.stringify(otherRows.slice(0, 3)));
  await logout();

  /* ---------------- 10. teacher: grading queue -> grade -> return --------- */
  await login('teacher@assign.local');
  await page.click('.nav-link:has-text("Grading")');
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  check('grading page headline renders', (await page.textContent('h1')).includes('Grading'));
  const queueRow = page.locator('tbody tr', { hasText: openTitle });
  check('grading queue contains the new submission', await eventually(queueRow));
  await queueRow.first().locator('a:has-text("Grade")').click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  const subRow = page.locator('tbody tr', { hasText: 'student1@assign.local' });
  check('assignment page lists the submission', await eventually(subRow));
  await subRow.first().locator('button:has-text("Grade")').click();
  await page.waitForSelector('.modal #grade-score');
  await page.fill('.modal #grade-score', '91');
  await page.fill('.modal #grade-feedback', 'Strong first attempt — watch the edge cases.');
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('grading transitions the row to graded', await eventually(page.locator('tbody tr:has-text("student1@assign.local"):has-text("graded")')));
  await page.screenshot({ path: 'docs/screenshots/teacher/graded.png', fullPage: true });

  await logout();

  /* ---------------- 11. student: sees the grade --------------------------- */
  await login('student1@assign.local');
  await page.goto(`${baseURL}/courses`, { waitUntil: 'networkidle' });
  await openCourseByCode(courseCode);
  await page.locator('tbody tr', { hasText: openTitle }).first().locator('a').first().click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  check('student sees the recorded score', await eventually(page.locator('.stat-value', { hasText: '91' })));
  check('student sees teacher feedback', await eventually(page.locator('text=Strong first attempt')));
  check('graded work cannot be resubmitted (no Resubmit button)', (await page.locator('button:has-text("Resubmit")').count()) === 0);
  await page.screenshot({ path: 'docs/screenshots/student/graded.png', fullPage: true });
  await logout();

  /* ---------------- 12. teacher: return for revision ---------------------- */
  await login('teacher@assign.local');
  await openCourseByCode(courseCode);
  await page.locator('tbody tr', { hasText: openTitle }).first().locator('a').first().click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  const gradedRow = page.locator('tbody tr', { hasText: 'student1@assign.local' }).first();
  await gradedRow.locator('button:has-text("Return")').click();
  await page.waitForSelector('.modal #return-feedback');
  await page.fill('.modal #return-feedback', 'Please add tests and resubmit.');
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('return transitions the row to returned', await eventually(page.locator('tbody tr:has-text("student1@assign.local"):has-text("returned")')));
  await logout();

  /* ---------------- 13. student: resubmits after the return --------------- */
  await login('student1@assign.local');
  await page.goto(`${baseURL}/courses`, { waitUntil: 'networkidle' });
  await openCourseByCode(courseCode);
  await page.locator('tbody tr', { hasText: openTitle }).first().locator('a').first().click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  check('returned status is shown to the student', await eventually(page.locator('.badge:has-text("returned")')));
  check('score is cleared after return', (await page.locator('.stat-value:has-text("91")').count()) === 0);
  await eventually(page.locator('button:has-text("Resubmit")'));
  await page.click('button:has-text("Resubmit")');
  await page.waitForSelector('.modal #sub-content');
  await page.fill('.modal #sub-content', `${marker} second attempt with tests added.`);
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('resubmission returns the work to submitted', await eventually(page.locator('.badge:has-text("submitted")')));
  await logout();

  /* ---------------- 14. admin: users management --------------------------- */
  await login('admin@assign.local');
  check('admin login lands on the administration dashboard', (await page.textContent('h1')).includes('Administration dashboard'));
  const adNav = await page.locator('.nav-link').allTextContents();
  check('admin nav includes Users', adNav.some((t) => t.includes('Users')), JSON.stringify(adNav));
  await page.screenshot({ path: 'docs/screenshots/admin/dashboard.png', fullPage: true });
  await page.goto(`${baseURL}/users`, { waitUntil: 'networkidle' });
  const userRows = await page.locator('table.data tbody tr').count();
  check('admin can list users', userRows >= 6, `rows=${userRows}`);
  check('user list does not leak password hashes', !(await page.locator('body').innerText()).match(/password_hash|\$2[aby]\$/));
  await page.screenshot({ path: 'docs/screenshots/admin/users.png', fullPage: true });

  /* ---------------- 15. student cannot reach admin pages ------------------ */
  // (reuses the student session created below in the mobile section instead)
  await logout();

  /* ---------------- 16. teacher: delete the course (cleanup) -------------- */
  await login('teacher@assign.local');
  await openCourseByCode(courseCode);
  await page.click('button:has-text("Delete course")');
  await page.waitForSelector('.modal', { timeout: 5000 });
  check('delete course asks for confirmation', (await page.locator('.modal:has-text("Delete course")').count()) === 1);
  await page.locator('.modal button:has-text("Delete course")').click();
  await page.waitForURL(/\/courses$/, { timeout: 15000 });
  await page.waitForSelector('tbody tr, .empty-state', { timeout: 10000 }).catch(() => {});
  const leftover = await page.locator('tbody tr', { hasText: courseCode }).count();
  check('course is gone after deletion', leftover === 0, `rows left=${leftover}`);
  await logout();

  /* ---------------- 17. student route guard ------------------------------- */
  await login('student1@assign.local');
  await page.goto(`${baseURL}/users`, { waitUntil: 'networkidle' });
  const guardText = await page.locator('h2, h1').allTextContents();
  check('student visiting /users gets the not-found page', guardText.some((t) => /not found/i.test(t)));

  /* ---------------- 18. responsive / mobile ------------------------------- */
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await mobile.newPage();
  mp.on('pageerror', (e) => report.pageErrors.push(String(e).slice(0, 200)));
  await mp.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
  await mp.fill('#email', 'student1@assign.local');
  await mp.fill('#password', PASS);
  await mp.click('button[type="submit"]');
  await mp.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  check('mobile: hamburger toggle is visible', await mp.locator('.menu-toggle').isVisible());
  const sidebarHidden = await mp.evaluate(() => {
    const el = document.querySelector('.sidebar');
    return el ? getComputedStyle(el).transform !== 'none' : false;
  });
  check('mobile: sidebar starts collapsed off-canvas', sidebarHidden);
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('mobile: no horizontal overflow on dashboard', overflow);
  await mp.screenshot({ path: 'docs/screenshots/mobile/dashboard.png', fullPage: true });
  await mp.click('.menu-toggle');
  await mp.waitForTimeout(400);
  check('mobile: toggling opens the navigation', (await mp.locator('.sidebar.open').count()) === 1);
  await mp.screenshot({ path: 'docs/screenshots/mobile/nav-open.png', fullPage: true });
  await mobile.close();
} catch (err) {
  check('E2E completed without an unhandled error', false, String(err).slice(0, 300));
  await page.screenshot({ path: 'docs/screenshots/e2e-failure.png', fullPage: true }).catch(() => {});
} finally {
  await ctx.close().catch(() => {});
  await browser.close().catch(() => {});
}

report.failureCount = failures.length;
console.log('\n' + JSON.stringify(report, null, 2));
console.log(`\nE2E: ${report.checks.length - failures.length}/${report.checks.length} checks passed`);
if (report.consoleErrors.length || report.pageErrors.length) console.log('BROWSER ERRORS:', JSON.stringify({ console: report.consoleErrors, page: report.pageErrors }));
process.exit(failures.length ? 1 : 0);
