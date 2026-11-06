import type { QueryResult, QueryResultRow } from 'pg';
import { notFound } from './errors';

/**
 * Anything that can run parameterised SQL: the pool-level helper in db/pool.ts
 * or a transaction client.
 */
export type QueryFn = <T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
) => Promise<QueryResult<T>>;

export interface CourseRow {
  id: string;
  teacher_id: string;
  code: string;
  name: string;
}

export interface Access {
  course: CourseRow;
  /** Teacher who owns the course, or any admin. */
  isStaff: boolean;
  /** The teacher who owns the course specifically. */
  isOwner: boolean;
  isEnrolled: boolean;
}

/**
 * Resolves a course and the caller's relationship to it.
 *
 * The rule this exists to enforce: a course is visible only to its owning
 * teacher, to admins, and to enrolled students. Anyone else gets 404 rather
 * than 403, so course ids cannot be probed for existence.
 */
export async function resolveCourse(
  db: QueryFn,
  courseId: string,
  user: { id: string; role: string }
): Promise<Access> {
  const result = await db<CourseRow>(
    'SELECT id, teacher_id, code, name FROM courses WHERE id = $1',
    [courseId]
  );
  const course = result.rows[0];
  if (!course) throw notFound('Course not found');

  const isOwner = course.teacher_id === user.id;
  if (isOwner || user.role === 'admin') {
    return { course, isStaff: true, isOwner, isEnrolled: false };
  }
  if (user.role !== 'student') throw notFound('Course not found');

  const enrolled = await db('SELECT 1 FROM enrollments WHERE course_id = $1 AND student_id = $2', [
    courseId,
    user.id
  ]);
  if ((enrolled.rowCount ?? 0) === 0) throw notFound('Course not found');
  return { course, isStaff: false, isOwner: false, isEnrolled: true };
}

/** Narrow an Access to staff-only, keeping the 404 (not 403) policy. */
export function requireStaff(access: Access): void {
  if (!access.isStaff) throw notFound('Course not found');
}

/**
 * Resolves an assignment and the caller's relationship to its course, plus the
 * assignment row itself. Students can only see published assignments — a draft
 * or archived assignment is a 404 for them, never a 403.
 */
export async function resolveAssignment(
  db: QueryFn,
  assignmentId: string,
  user: { id: string; role: string }
): Promise<Access & { assignment: AssignmentRow }> {
  const result = await db<AssignmentRow & { teacher_id: string }>(
    `SELECT a.id, a.course_id, a.title, a.due_at, a.max_points, a.allow_late, a.status, a.created_by,
            c.teacher_id
       FROM assignments a
       JOIN courses c ON c.id = a.course_id
      WHERE a.id = $1`,
    [assignmentId]
  );
  const assignment = result.rows[0];
  if (!assignment) throw notFound('Assignment not found');

  const access = await resolveCourse(db, assignment.course_id, user);
  if (!access.isStaff && assignment.status !== 'published') {
    throw notFound('Assignment not found');
  }
  return { ...access, assignment };
}

export interface AssignmentRow {
  id: string;
  course_id: string;
  title: string;
  due_at: string;
  max_points: string;
  allow_late: boolean;
  status: 'draft' | 'published' | 'archived';
  created_by: string;
}
