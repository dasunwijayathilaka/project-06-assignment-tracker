import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { requireStaff, resolveCourse } from '../../lib/access';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');

const courseSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  term: z.string().trim().max(60).default(''),
  teacherId: uuid.optional()
});

const updateSchema = courseSchema.partial().extend({
  term: z.string().trim().max(60).optional()
}).refine((v) => Object.keys(v).length > 0, {
  message: 'No fields to update'
});

const COURSE_SELECT = `
  SELECT c.id, c.code, c.name, c.term, c.teacher_id, u.display_name AS teacher_name, c.created_at,
         (SELECT count(*)::int FROM assignments a WHERE a.course_id = c.id AND a.status = 'published') AS assignment_count,
         (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id) AS student_count
    FROM courses c
    JOIN users u ON u.id = c.teacher_id`;

export const coursesRouter = Router();

/**
 * Courses visible to the caller. Students only ever see courses they are
 * enrolled in; teachers see their own by default and everyone with scope=all;
 * admins see everything.
 */
coursesRouter.get('/courses', requireAuth, async (req, res) => {
  const user = req.user!;
  if (user.role === 'student') {
    const result = await query(
      `${COURSE_SELECT}
         JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1
        ORDER BY lower(c.code)`,
      [user.id]
    );
    res.json({ data: result.rows });
    return;
  }
  // Teachers default to their own courses; admins have no "mine", so they see all.
  const scopeAll = user.role === 'admin' || req.query.scope === 'all';
  const result = await query(
    `${COURSE_SELECT} ${scopeAll ? '' : 'WHERE c.teacher_id = $1'} ORDER BY lower(c.code)`,
    scopeAll ? [] : [user.id]
  );
  res.json({ data: result.rows });
});

coursesRouter.post(
  '/courses',
  requireRole('teacher', 'admin'),
  validate({ body: courseSchema }),
  async (req, res) => {
    const body = req.body as z.infer<typeof courseSchema>;
    // Teachers create courses for themselves; an admin may attribute to a teacher.
    const teacherId = body.teacherId ?? req.user!.id;
    if (req.user!.role !== 'admin' && teacherId !== req.user!.id) {
      throw badRequest('Teachers can only create their own courses');
    }
    const owner = await query<{ id: string; role: string }>(
      'SELECT id, role FROM users WHERE id = $1 AND is_active = true',
      [teacherId]
    );
    if (owner.rows.length === 0) throw notFound('Teacher not found');
    if (owner.rows[0].role !== 'teacher' && owner.rows[0].role !== 'admin') {
      throw badRequest('Courses must belong to a teacher');
    }
    try {
      const result = await query(
        `INSERT INTO courses (code, name, term, teacher_id) VALUES ($1, $2, $3, $4) RETURNING id`,
        [body.code, body.name, body.term, teacherId]
      );
      const created = await query(`${COURSE_SELECT} WHERE c.id = $1`, [result.rows[0].id]);
      res.status(201).json({ data: created.rows[0] });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw conflict('A course with that code already exists');
      }
      throw error;
    }
  }
);

coursesRouter.get(
  '/courses/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveCourse(query, id, req.user!);
    const result = await query(`${COURSE_SELECT} WHERE c.id = $1`, [id]);
    res.json({ data: result.rows[0] });
  }
);

coursesRouter.patch(
  '/courses/:id',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }), body: updateSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveCourse(query, id, req.user!);
    requireStaff(access);
    const body = req.body as Partial<z.infer<typeof courseSchema>>;

    const map: Record<string, string> = { code: 'code', name: 'name', term: 'term' };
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
    try {
      await query(`UPDATE courses SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw conflict('A course with that code already exists');
      }
      throw error;
    }
    const result = await query(`${COURSE_SELECT} WHERE c.id = $1`, [id]);
    res.json({ data: result.rows[0] });
  }
);

coursesRouter.delete(
  '/courses/:id',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveCourse(query, id, req.user!);
    requireStaff(access);
    await query('DELETE FROM courses WHERE id = $1', [id]);
    res.json({ data: { id, deleted: true } });
  }
);

/** Roster: who is enrolled in this course. Staff only. */
coursesRouter.get(
  '/courses/:id/enrollments',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveCourse(query, id, req.user!);
    requireStaff(access);
    const result = await query(
      `SELECT e.id, e.student_id, e.created_at, u.display_name, u.email
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
        WHERE e.course_id = $1
        ORDER BY lower(u.display_name)`,
      [id]
    );
    res.json({ data: result.rows });
  }
);

/**
 * Enrol a student. Enrolling an already-enrolled student is a 409 rather than
 * a silent no-op so the teacher gets real feedback, and the unique index makes
 * concurrent double-enrolments safe.
 */
coursesRouter.post(
  '/courses/:id/enrollments',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid }), body: z.object({ studentId: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const access = await resolveCourse(query, id, req.user!);
    requireStaff(access);
    const { studentId } = req.body as { studentId: string };

    const student = await query<{ id: string; role: string }>(
      'SELECT id, role FROM users WHERE id = $1 AND is_active = true',
      [studentId]
    );
    if (student.rows.length === 0) throw notFound('Student not found');
    if (student.rows[0].role !== 'student') throw badRequest('Only students can be enrolled');

    try {
      const result = await query(
        `INSERT INTO enrollments (course_id, student_id) VALUES ($1, $2) RETURNING id, created_at`,
        [id, studentId]
      );
      res.status(201).json({ data: { ...result.rows[0], course_id: id, student_id: studentId } });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('That student is already enrolled');
      throw error;
    }
  }
);

coursesRouter.delete(
  '/courses/:id/enrollments/:studentId',
  requireRole('teacher', 'admin'),
  validate({ params: z.object({ id: uuid, studentId: uuid }) }),
  async (req, res) => {
    const { id, studentId } = req.params as { id: string; studentId: string };
    const access = await resolveCourse(query, id, req.user!);
    requireStaff(access);
    const result = await query('DELETE FROM enrollments WHERE course_id = $1 AND student_id = $2 RETURNING id', [
      id,
      studentId
    ]);
    if (result.rows.length === 0) throw notFound('Enrollment not found');
    res.json({ data: { id: result.rows[0].id, deleted: true } });
  }
);
