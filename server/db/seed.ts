import { pool, query } from './pool';
import { hashPassword } from '../lib/password';

const PASSWORD = (() => {
  const value = process.env.ADMIN_PASSWORD;
  if (!value || value.length < 32) {
    throw new Error("ADMIN_PASSWORD must be configured and at least 32 characters long.");
  }
  return value;
})();

async function ensureUser(email: string, displayName: string, role: string): Promise<string> {
  const existing = await query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const hash = await hashPassword(PASSWORD);
  const inserted = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [email.toLowerCase(), hash, displayName, role]
  );
  return inserted.rows[0].id;
}

async function ensureCourse(code: string, name: string, term: string, teacherId: string): Promise<string> {
  const existing = await query<{ id: string }>('SELECT id FROM courses WHERE lower(code) = lower($1)', [code]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const inserted = await query<{ id: string }>(
    'INSERT INTO courses (code, name, term, teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [code, name, term, teacherId]
  );
  return inserted.rows[0].id;
}

async function ensureEnrollment(courseId: string, studentId: string): Promise<void> {
  await query(
    'INSERT INTO enrollments (course_id, student_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [courseId, studentId]
  );
}

async function ensureAssignment(
  courseId: string,
  title: string,
  dueAt: string,
  maxPoints: number,
  allowLate: boolean,
  status: 'draft' | 'published' | 'archived',
  teacherId: string
): Promise<string> {
  const existing = await query<{ id: string }>('SELECT id FROM assignments WHERE course_id = $1 AND title = $2', [
    courseId,
    title
  ]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const inserted = await query<{ id: string }>(
    `INSERT INTO assignments (course_id, title, description, due_at, max_points, allow_late, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [courseId, title, `Assessment: ${title}`, dueAt, maxPoints, allowLate, status, teacherId]
  );
  return inserted.rows[0].id;
}

async function ensureSubmission(
  assignmentId: string,
  studentId: string,
  content: string,
  status: 'submitted' | 'graded' | 'returned',
  score: number | null,
  feedback: string,
  gradedBy?: string
): Promise<void> {
  const existing = await query(
    'SELECT 1 FROM submissions WHERE assignment_id = $1 AND student_id = $2',
    [assignmentId, studentId]
  );
  if (existing.rows.length > 0) return;
  await query(
    `INSERT INTO submissions (assignment_id, student_id, content, status, score, feedback, graded_by, graded_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $4 = 'graded' THEN now() ELSE NULL END)`,
    [assignmentId, studentId, content, status, score, feedback, gradedBy ?? null]
  );
}

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

async function main(): Promise<void> {
  const admin = await ensureUser('admin@assign.local', 'Avery Admin', 'admin');
  const teacher = await ensureUser('teacher@assign.local', 'Taylor Teacher', 'teacher');
  const teacher2 = await ensureUser('teacher2@assign.local', 'Terry Teacher', 'teacher');
  const s1 = await ensureUser('student1@assign.local', 'Sam Student', 'student');
  const s2 = await ensureUser('student2@assign.local', 'Sasha Student', 'student');
  const s3 = await ensureUser('student3@assign.local', 'Sean Student', 'student');

  const alg = await ensureCourse('CS101', 'Introduction to Algorithms', 'Autumn 2026', teacher);
  const db = await ensureCourse('DB204', 'Database Systems', 'Autumn 2026', teacher);
  const phys = await ensureCourse('PH110', 'Mechanics', 'Autumn 2026', teacher2);

  await ensureEnrollment(alg, s1);
  await ensureEnrollment(alg, s2);
  await ensureEnrollment(db, s1);
  await ensureEnrollment(db, s3);
  await ensureEnrollment(phys, s2);

  // open work: due in the future, so submissions are on time
  const a1 = await ensureAssignment(alg, 'Big-O Analysis', hoursFromNow(72), 100, false, 'published', teacher);
  const a2 = await ensureAssignment(alg, 'Sorting Write-up', hoursFromNow(24), 50, true, 'published', teacher);
  const a3 = await ensureAssignment(db, 'Normalisation Exercise', hoursFromNow(120), 40, false, 'published', teacher);
  const a4 = await ensureAssignment(db, 'Indexing Quiz', hoursFromNow(-48), 20, false, 'published', teacher);

  // staff-only rows: a draft students must never see, and an archived one
  await ensureAssignment(alg, 'Draft Midterm', hoursFromNow(300), 100, false, 'draft', teacher);
  await ensureAssignment(db, 'Legacy Exercise 2025', hoursFromNow(-2000), 30, false, 'archived', teacher);

  await ensureSubmission(a1, s1, 'Submitted analysis of bubble sort and merge sort complexities.', 'graded', 88, 'Clear and well structured.', teacher);
  await ensureSubmission(a1, s2, 'My analysis of quicksort average and worst cases.', 'graded', 92, 'Excellent use of examples.', teacher);
  await ensureSubmission(a2, s1, 'Comparison of three sorting algorithms with benchmarks.', 'submitted', null, '');
  await ensureSubmission(a3, s1, 'Relations decomposed to third normal form with justification.', 'submitted', null, '');
  await ensureSubmission(a3, s3, 'Normalisation steps for the given order schema.', 'returned', null, 'Please revisit 2NF — partial dependencies remain.', teacher);
  // past-due assignment with no submission: this is the overdue row for student1
  void a4;

  console.log('Seeded users (password=%s):', PASSWORD);
  console.log('  admin@assign.local    role=admin');
  console.log('  teacher@assign.local  role=teacher');
  console.log('  teacher2@assign.local role=teacher');
  console.log('  student1@assign.local role=student');
  console.log('  student2@assign.local role=student');
  console.log('  student3@assign.local role=student');
  console.log('Seeded 3 courses, 5 assignments (3 published, 1 draft, 1 archived), 4 submissions.');
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (error) => {
    console.error(error);
    await pool.end();
    process.exit(1);
  });
