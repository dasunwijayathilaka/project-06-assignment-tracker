import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { resolveAssignment } from '../../lib/access';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');

const submitSchema = z.object({
  content: z.string().trim().min(1).max(8000),
  url: z.string().trim().max(500).default('')
});

const gradeSchema = z.object({
  score: z.number().min(0),
  feedback: z.string().trim().max(4000).default('')
});

const returnSchema = z.object({
  feedback: z.string().trim().max(4000).default('')
});

const SUBMISSION_SELECT = `
  SELECT s.id, s.assignment_id, s.student_id, s.content, s.url, s.is_late, s.status,
         s.score::text AS score, s.feedback, s.graded_by, s.graded_at, s.created_at, s.updated_at,
         a.title AS assignment_title, a.max_points::text AS max_points, a.due_at::text AS due_at,
         a.status AS assignment_status, a.course_id,
         u.display_name AS student_name, u.email AS student_email,
         g.display_name AS grader_name,
         c.code AS course_code, c.name AS course_name
    FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    JOIN courses c ON c.id = a.course_id
    JOIN users u ON u.id = s.student_id
    LEFT JOIN users g ON g.id = s.graded_by`;

export const submissionsRouter = Router();

/** Every submission in an assignment. Staff see all; students see only their own. */
submissionsRouter.get(
  '/assignments/:id/submissions',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveAssignment(query, id, req.user!);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    if (status && !['submitted', 'graded', 'returned'].includes(status)) throw badRequest('Unknown status');

    const clauses = ['s.assignment_id = $1'];
    const params: unknown[] = [id];
    if (!access.isStaff) {
      params.push(req.user!.id);
      clauses.push(`s.student_id = $${params.length}`);
    }
    if (status) {
      params.push(status);
      clauses.push(`s.status = $${params.length}`);
    }
    const result = await query(
      `${SUBMISSION_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY s.created_at DESC`,
      params
    );
    res.json({ data: result.rows });
  }
);

/**
 * Submit work for a published assignment.
 *
 * Rules enforced here, all server-side:
 *  - only an enrolled student may submit (resolveAssignment returns 404 otherwise)
 *  - the assignment must be published and still open
 *  - late submissions are refused unless the assignment allows them, and are
 *    flagged `is_late` from the server clock when they are allowed
 *  - one submission per student per assignment: a duplicate is a 409, and the
 *    unique index makes that true even for concurrent duplicates
 *  - a graded submission cannot be overwritten by the student
 */
submissionsRouter.post(
  '/assignments/:id/submissions',
  requireAuth,
  requireRole('student'),
  validate({ params: z.object({ id: uuid }), body: submitSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveAssignment(query, id, req.user!);
    if (access.assignment.status !== 'published') throw conflict('That assignment is not open for submissions');
    const body = req.body as z.infer<typeof submitSchema>;

    const outcome = await withTransaction(async (t) => {
      // serialise per assignment so a duplicate submit cannot slip past the check
      await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`submit|${id}|${req.user!.id}`]);

      const existing = await t.query<{ id: string; status: string }>(
        'SELECT id, status FROM submissions WHERE assignment_id = $1 AND student_id = $2 FOR UPDATE',
        [id, req.user!.id]
      );
      if (existing.rows.length > 0) {
        if (existing.rows[0].status === 'graded') {
          throw conflict('Your work for this assignment has already been graded and cannot be replaced');
        }
        // resubmit: replace content, keep the row, clear the late flag recompute
        const due = await t.query<{ due_at: string; allow_late: boolean }>(
          'SELECT due_at::text AS due_at, allow_late FROM assignments WHERE id = $1',
          [id]
        );
        const late = isPast(due.rows[0].due_at);
        if (late && !due.rows[0].allow_late) throw conflict('The deadline for that assignment has passed');
        const updated = await t.query(
          `UPDATE submissions SET content = $1, url = $2, is_late = $3, status = 'submitted',
                                  score = NULL, graded_by = NULL, graded_at = NULL, updated_at = now()
            WHERE id = $4 RETURNING id`,
          [body.content, body.url, late, existing.rows[0].id]
        );
        return { id: updated.rows[0].id, resubmitted: true };
      }

      const due = await t.query<{ due_at: string; allow_late: boolean; status: string }>(
        'SELECT due_at::text AS due_at, allow_late, status FROM assignments WHERE id = $1',
        [id]
      );
      const late = isPast(due.rows[0].due_at);
      if (late && !due.rows[0].allow_late) throw conflict('The deadline for that assignment has passed');

      const inserted = await t.query(
        `INSERT INTO submissions (assignment_id, student_id, content, url, is_late)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id, req.user!.id, body.content, body.url, late]
      );
      return { id: inserted.rows[0].id, resubmitted: false };
    });

    const row = await query(`${SUBMISSION_SELECT} WHERE s.id = $1`, [outcome.id]);
    res.status(outcome.resubmitted ? 200 : 201).json({ data: row.rows[0] });
  }
);

/** Your own submission for an assignment (students) or any one (staff). */
submissionsRouter.get(
  '/assignments/:id/submissions/mine',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    await resolveAssignment(query, id, req.user!);
    const result = await query(`${SUBMISSION_SELECT} WHERE s.assignment_id = $1 AND s.student_id = $2`, [
      id,
      req.user!.id
    ]);
    res.json({ data: result.rows[0] ?? null });
  }
);

/**
 * Grade a submission. The teacher who owns the course, or an admin.
 *
 * The advisory lock on the submission id is what makes two simultaneous grade
 * actions safe: without it both could read `submitted` and both would write,
 * with the second silently overwriting the first's score and grader.
 */
submissionsRouter.post(
  '/submissions/:id/grade',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }), body: gradeSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof gradeSchema>;

    const outcome = await withTransaction(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`grade|${id}`]);

      const found = await t.query<{
        id: string;
        status: string;
        max_points: string;
        teacher_id: string;
      }>(
        `SELECT s.id, s.status, a.max_points::text AS max_points, c.teacher_id
           FROM submissions s
           JOIN assignments a ON a.id = s.assignment_id
           JOIN courses c ON c.id = a.course_id
          WHERE s.id = $1
          FOR UPDATE`,
        [id]
      );
      if (found.rows.length === 0) throw notFound('Submission not found');
      const sub = found.rows[0];
      if (req.user!.role !== 'admin' && sub.teacher_id !== req.user!.id) throw forbidden();
      if (sub.status === 'graded') throw conflict('That submission has already been graded');

      const max = Number(sub.max_points);
      if (body.score > max) {
        throw badRequest(`Score cannot exceed the assignment's maximum of ${max}`, { maxPoints: max });
      }
      const updated = await t.query(
        `UPDATE submissions
            SET score = $1, feedback = $2, status = 'graded', graded_by = $3, graded_at = now(), updated_at = now()
          WHERE id = $4 RETURNING id`,
        [body.score, body.feedback, req.user!.id, id]
      );
      return updated.rows[0].id as string;
    });

    const row = await query(`${SUBMISSION_SELECT} WHERE s.id = $1`, [outcome]);
    res.json({ data: row.rows[0] });
  }
);

/**
 * Return graded work for revision. Reopens the submission so the student can
 * resubmit, and clears the score so the gradebook never shows a stale mark.
 */
submissionsRouter.post(
  '/submissions/:id/return',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }), body: returnSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof returnSchema>;
    const outcome = await withTransaction(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`grade|${id}`]);
      const found = await t.query<{ status: string; teacher_id: string }>(
        `SELECT s.status, c.teacher_id
           FROM submissions s
           JOIN assignments a ON a.id = s.assignment_id
           JOIN courses c ON c.id = a.course_id
          WHERE s.id = $1 FOR UPDATE`,
        [id]
      );
      if (found.rows.length === 0) throw notFound('Submission not found');
      if (req.user!.role !== 'admin' && found.rows[0].teacher_id !== req.user!.id) throw forbidden();
      if (found.rows[0].status === 'returned') throw conflict('That submission has already been returned');

      const updated = await t.query(
        `UPDATE submissions
            SET status = 'returned', feedback = $1, score = NULL, graded_by = $2, graded_at = NULL, updated_at = now()
          WHERE id = $3 RETURNING id`,
        [body.feedback, req.user!.id, id]
      );
      return updated.rows[0].id as string;
    });
    const row = await query(`${SUBMISSION_SELECT} WHERE s.id = $1`, [outcome]);
    res.json({ data: row.rows[0] });
  }
);

/** A single submission by id — the student who owns it, or course staff. */
submissionsRouter.get(
  '/submissions/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const result = await query(`${SUBMISSION_SELECT} WHERE s.id = $1`, [id]);
    const row = result.rows[0];
    if (!row) throw notFound('Submission not found');
    if (row.student_id !== req.user!.id) {
      // staff of that course may read it; a classmate may not, and anyone else
      // gets a 404 to avoid probing (mirrors the list endpoint's filter)
      const access = await resolveAssignment(query, row.assignment_id, req.user!);
      if (!access.isStaff) throw notFound('Submission not found');
    }
    res.json({ data: row });
  }
);

/** Server-clock comparison: is this ISO instant in the past? */
function isPast(iso: string): boolean {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? false : t < Date.now();
}
