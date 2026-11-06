import { Router } from 'express';
import { query } from '../../db/pool';
import { requireAuth } from '../../middleware/auth';

export const dashboardRouter = Router();

/**
 * Role-shaped dashboard.
 *
 * Students get their own outstanding work and a per-course grade summary.
 * Teachers get the grading queue across their courses and a per-course
 * submission-rate view. Admins get an institution-wide rollup.
 *
 * Every figure is computed from the database, never from client state.
 */
dashboardRouter.get('/dashboard', requireAuth, async (req, res) => {
  const user = req.user!;
  const now = new Date().toISOString();

  if (user.role === 'student') {
    const [summary, due, recent] = await Promise.all([
      query(
        `SELECT c.id AS course_id, c.code, c.name AS course_name,
                count(a.id)::int AS assignment_count,
                count(s.id)::int AS submitted_count,
                count(*) FILTER (WHERE s.status = 'graded')::int AS graded_count,
                round(avg(CASE WHEN s.status = 'graded'
                          THEN s.score / NULLIF(a.max_points, 0) * 100 END), 1) AS average_percent
           FROM courses c
           JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1
           LEFT JOIN assignments a ON a.course_id = c.id AND a.status = 'published'
           LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
          GROUP BY c.id, c.code, c.name
          ORDER BY lower(c.code)`,
        [user.id]
      ),
      query(
        `SELECT a.id, a.title, a.due_at::text AS due_at, a.max_points::text AS max_points,
                c.code AS course_code, s.id AS submission_id, s.status AS submission_status
           FROM enrollments e
           JOIN courses c ON c.id = e.course_id AND e.student_id = $1
           JOIN assignments a ON a.course_id = c.id AND a.status = 'published'
           LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = $1
          WHERE s.id IS NULL OR s.status = 'returned'
          ORDER BY a.due_at ASC
          LIMIT 10`,
        [user.id]
      ),
      query(
        `SELECT s.id, s.status, s.is_late, s.score::text AS score, s.updated_at,
                a.title AS assignment_title, c.code AS course_code
           FROM submissions s
           JOIN assignments a ON a.id = s.assignment_id
           JOIN courses c ON c.id = a.course_id
          WHERE s.student_id = $1
          ORDER BY s.updated_at DESC
          LIMIT 5`,
        [user.id]
      )
    ]);

    const totals = summary.rows.reduce(
      (acc, r) => {
        acc.assignments += r.assignment_count;
        acc.submitted += r.submitted_count;
        acc.graded += r.graded_count;
        return acc;
      },
      { assignments: 0, submitted: 0, graded: 0 }
    );

    res.json({
      data: {
        role: user.role,
        now,
        totals: {
          ...totals,
          outstanding: totals.assignments - totals.submitted,
          overdue_or_returned: due.rows.filter((r) => r.submission_status === 'returned').length
        },
        courses: summary.rows,
        upcoming: due.rows,
        recent: recent.rows
      }
    });
    return;
  }

  if (user.role === 'teacher') {
    const [courses, queue, totals] = await Promise.all([
      query(
        `SELECT c.id AS course_id, c.code, c.name AS course_name,
                (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id) AS student_count,
                (SELECT count(*)::int FROM assignments a WHERE a.course_id = c.id AND a.status = 'published') AS assignment_count,
                (SELECT count(*)::int FROM submissions s
                   JOIN assignments a ON a.id = s.assignment_id
                  WHERE a.course_id = c.id AND s.status = 'submitted') AS ungraded_count,
                (SELECT round(avg(s.score / NULLIF(a.max_points, 0) * 100), 1)
                   FROM submissions s
                   JOIN assignments a ON a.id = s.assignment_id
                  WHERE a.course_id = c.id AND s.status = 'graded') AS average_percent
           FROM courses c
          WHERE c.teacher_id = $1
          ORDER BY lower(c.code)`,
        [user.id]
      ),
      query(
        `SELECT s.id, s.is_late, s.created_at::text AS submitted_at, s.content,
                a.id AS assignment_id, a.title AS assignment_title, a.max_points::text AS max_points,
                u.display_name AS student_name, c.code AS course_code
           FROM submissions s
           JOIN assignments a ON a.id = s.assignment_id
           JOIN courses c ON c.id = a.course_id
           JOIN users u ON u.id = s.student_id
          WHERE c.teacher_id = $1 AND s.status = 'submitted'
          ORDER BY s.created_at ASC
          LIMIT 20`,
        [user.id]
      ),
      query(
        `SELECT
           (SELECT count(*)::int FROM courses WHERE teacher_id = $1) AS course_count,
           (SELECT count(*)::int FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = $1) AS student_count,
           (SELECT count(*)::int FROM assignments a JOIN courses c ON c.id = a.course_id WHERE c.teacher_id = $1 AND a.status = 'published') AS assignment_count,
           (SELECT count(*)::int FROM submissions s
              JOIN assignments a ON a.id = s.assignment_id
              JOIN courses c ON c.id = a.course_id
             WHERE c.teacher_id = $1 AND s.status = 'submitted') AS ungraded_count,
           (SELECT count(*)::int FROM submissions s
              JOIN assignments a ON a.id = s.assignment_id
              JOIN courses c ON c.id = a.course_id
             WHERE c.teacher_id = $1 AND s.status = 'graded') AS graded_count,
           (SELECT count(*)::int FROM submissions s
              JOIN assignments a ON a.id = s.assignment_id
              JOIN courses c ON c.id = a.course_id
             WHERE c.teacher_id = $1 AND s.is_late) AS late_count`,
        [user.id]
      )
    ]);

    res.json({
      data: {
        role: user.role,
        now,
        totals: totals.rows[0],
        courses: courses.rows,
        gradingQueue: queue.rows
      }
    });
    return;
  }

  // admin: institution-wide rollup
  const [totals, courses, recent] = await Promise.all([
    query(
      `SELECT
         (SELECT count(*)::int FROM users WHERE role = 'student') AS student_count,
         (SELECT count(*)::int FROM users WHERE role = 'teacher') AS teacher_count,
         (SELECT count(*)::int FROM courses) AS course_count,
         (SELECT count(*)::int FROM assignments) AS assignment_count,
         (SELECT count(*)::int FROM assignments WHERE status = 'published') AS published_count,
         (SELECT count(*)::int FROM submissions) AS submission_count,
         (SELECT count(*)::int FROM submissions WHERE status = 'submitted') AS ungraded_count,
         (SELECT count(*)::int FROM submissions WHERE status = 'graded') AS graded_count,
         (SELECT count(*)::int FROM submissions WHERE is_late) AS late_count`
    ),
    query(
      `SELECT c.id AS course_id, c.code, c.name AS course_name, u.display_name AS teacher_name,
              (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id) AS student_count,
              (SELECT count(*)::int FROM assignments a WHERE a.course_id = c.id) AS assignment_count,
              (SELECT count(*)::int FROM submissions s
                 JOIN assignments a ON a.id = s.assignment_id
                WHERE a.course_id = c.id AND s.status = 'submitted') AS ungraded_count
         FROM courses c
         JOIN users u ON u.id = c.teacher_id
        ORDER BY lower(c.code)
        LIMIT 25`
    ),
    query(
      `SELECT s.id, s.status, s.is_late, s.created_at::text AS submitted_at,
              a.title AS assignment_title, u.display_name AS student_name, c.code AS course_code
         FROM submissions s
         JOIN assignments a ON a.id = s.assignment_id
         JOIN courses c ON c.id = a.course_id
         JOIN users u ON u.id = s.student_id
        ORDER BY s.created_at DESC
        LIMIT 10`
    )
  ]);

  res.json({
    data: { role: user.role, now, totals: totals.rows[0], courses: courses.rows, recent: recent.rows }
  });
});
