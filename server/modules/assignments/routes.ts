import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { requireStaff, resolveAssignment, resolveCourse } from '../../lib/access';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/, 'dueAt must be an ISO date or date-time');

const createSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).default(''),
  dueAt: isoDateTime,
  maxPoints: z.number().positive().max(1000),
  allowLate: z.boolean().default(false),
  status: z.enum(['draft', 'published']).default('draft')
});

const updateSchema = createSchema.partial().extend({
  description: z.string().trim().max(4000).optional(),
  allowLate: z.boolean().optional(),
  status: z.enum(['draft', 'published']).optional()
}).refine((v) => Object.keys(v).length > 0, {
  message: 'No fields to update'
});

const ASSIGNMENT_SELECT = `
  SELECT a.id, a.course_id, a.title, a.description, a.due_at::text AS due_at, a.max_points::text AS max_points,
         a.allow_late, a.status, a.created_by, a.created_at, a.updated_at,
         c.code AS course_code, c.name AS course_name, c.teacher_id,
         (SELECT count(*)::int FROM submissions s WHERE s.assignment_id = a.id) AS submission_count,
         (SELECT count(*)::int FROM submissions s WHERE s.assignment_id = a.id AND s.status = 'submitted') AS ungraded_count
    FROM assignments a
    JOIN courses c ON c.id = a.course_id`;

export const assignmentsRouter = Router();

/**
 * Assignments in a course. Students see only published ones; staff see every
 * status. Filterable by status for the teacher's grading queue.
 */
assignmentsRouter.get(
  '/courses/:id/assignments',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveCourse(query, id, req.user!);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    if (status && !['draft', 'published', 'archived'].includes(status)) throw badRequest('Unknown status');

    const clauses = ['a.course_id = $1'];
    const params: unknown[] = [id];
    if (access.isStaff) {
      if (status) {
        params.push(status);
        clauses.push(`a.status = $${params.length}`);
      }
    } else {
      clauses.push(`a.status = 'published'`);
    }
    const result = await query(
      `${ASSIGNMENT_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY a.due_at ASC`,
      params
    );
    res.json({ data: result.rows });
  }
);

assignmentsRouter.post(
  '/courses/:id/assignments',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }), body: createSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveCourse(query, id, req.user!);
    requireStaff(access);
    const body = req.body as z.infer<typeof createSchema>;

    const result = await query(
      `INSERT INTO assignments (course_id, title, description, due_at, max_points, allow_late, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [id, body.title, body.description, body.dueAt, body.maxPoints, body.allowLate, body.status, req.user!.id]
    );
    const created = await query(`${ASSIGNMENT_SELECT} WHERE a.id = $1`, [result.rows[0].id]);
    res.status(201).json({ data: created.rows[0] });
  }
);

assignmentsRouter.get(
  '/assignments/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    await resolveAssignment(query, id, req.user!);
    const result = await query(`${ASSIGNMENT_SELECT} WHERE a.id = $1`, [id]);
    res.json({ data: result.rows[0] });
  }
);

assignmentsRouter.patch(
  '/assignments/:id',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }), body: updateSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveAssignment(query, id, req.user!);
    requireStaff(access);
    const body = req.body as Partial<z.infer<typeof createSchema>>;

    const map: Record<string, string> = {
      title: 'title',
      description: 'description',
      dueAt: 'due_at',
      maxPoints: 'max_points',
      allowLate: 'allow_late',
      status: 'status'
    };
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, column] of Object.entries(map)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      }
    }
    if (sets.length === 0) throw badRequest('No valid fields to update');
    params.push(id);
    await query(`UPDATE assignments SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params);
    const result = await query(`${ASSIGNMENT_SELECT} WHERE a.id = $1`, [id]);
    res.json({ data: result.rows[0] });
  }
);

/**
 * Lowering max_points below an already-recorded score would silently make the
 * gradebook invalid, so it is refused while such a score exists.
 */
assignmentsRouter.delete(
  '/assignments/:id',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveAssignment(query, id, req.user!);
    requireStaff(access);
    const graded = await query<{ count: number }>(
      `SELECT count(*)::int AS count FROM submissions WHERE assignment_id = $1 AND status = 'graded'`,
      [id]
    );
    if (graded.rows[0].count > 0) {
      throw conflict('That assignment has graded submissions; archive it instead of deleting', {
        graded: graded.rows[0].count
      });
    }
    await query('DELETE FROM assignments WHERE id = $1', [id]);
    res.json({ data: { id, deleted: true } });
  }
);
