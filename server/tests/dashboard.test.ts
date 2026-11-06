import { describe, expect, it } from 'vitest';
import { createAssignment, createCourse, createSession, enroll, inDays, nextId, req } from './helpers';

async function studentFixture(label: string) {
  const teacher = await createSession('teacher', `${label}-t`);
  const student = await createSession('student', `${label}-s`);
  const course = await createCourse(teacher.cookie, { code: `DASH-${nextId()}` });
  await enroll(teacher.cookie, course.id, student.user.id);
  return { teacher, student, course };
}

describe('dashboard', () => {
  it('requires authentication', async () => {
    expect((await req().get('/api/dashboard')).status).toBe(401);
  });

  it('gives a student their outstanding work, per-course summary and recent activity', async () => {
    const { teacher, student, course } = await studentFixture('dash-stu');
    const dueSoon = await createAssignment(teacher.cookie, course.id, { title: 'Due Soon', dueAt: inDays(2) });
    await createAssignment(teacher.cookie, course.id, { title: 'Due Later', dueAt: inDays(9) });

    const res = await req(student.cookie).get('/api/dashboard');
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.role).toBe('student');
    expect(data.totals.assignments).toBe(2);
    expect(data.totals.submitted).toBe(0);
    expect(data.totals.outstanding).toBe(2);
    expect(data.courses).toHaveLength(1);
    expect(data.courses[0].course_id).toBe(course.id);
    expect(data.upcoming).toHaveLength(2);
    // earliest deadline first
    expect(data.upcoming[0].id).toBe(dueSoon.id);

    // after submitting one, the counts move
    await req(student.cookie)
      .post(`/api/assignments/${dueSoon.id}/submissions`)
      .send({ content: 'Done' });
    const after = await req(student.cookie).get('/api/dashboard');
    expect(after.body.data.totals.submitted).toBe(1);
    expect(after.body.data.totals.outstanding).toBe(1);
    expect(after.body.data.recent).toHaveLength(1);
  });

  it('gives a teacher their own courses, grading queue and totals', async () => {
    const teacher = await createSession('teacher', 'dash-teach');
    const student = await createSession('student', 'dash-teach-s');
    const admin = await createSession('admin', 'dash-teach-admin');
    const course = await createCourse(teacher.cookie, { code: `DT-${nextId()}` });
    await enroll(teacher.cookie, course.id, student.user.id);
    const assignment = await createAssignment(teacher.cookie, course.id, { title: 'To Grade', dueAt: inDays(3) });
    await req(student.cookie)
      .post(`/api/assignments/${assignment.id}/submissions`)
      .send({ content: 'Please grade me' });

    const res = await req(teacher.cookie).get('/api/dashboard');
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.role).toBe('teacher');
    expect(data.totals.course_count).toBeGreaterThanOrEqual(1);
    expect(data.totals.student_count).toBeGreaterThanOrEqual(1);
    expect(data.totals.ungraded_count).toBeGreaterThanOrEqual(1);
    expect(data.courses.some((c: { course_id: string }) => c.course_id === course.id)).toBe(true);
    expect(data.gradingQueue.length).toBeGreaterThanOrEqual(1);
    expect(data.gradingQueue[0].assignment_title).toBe('To Grade');

    // an admin's dashboard does not include this teacher's queue
    const adminDash = await req(admin.cookie).get('/api/dashboard');
    expect(adminDash.body.data.role).toBe('admin');
    expect(adminDash.body.data.gradingQueue).toBeUndefined();
  });

  it('gives an admin an institution-wide rollup', async () => {
    const admin = await createSession('admin', 'dash-admin');
    const res = await req(admin.cookie).get('/api/dashboard');
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.role).toBe('admin');
    for (const key of ['student_count', 'teacher_count', 'course_count', 'assignment_count', 'submission_count']) {
      expect(typeof data.totals[key], key).toBe('number');
    }
    expect(Array.isArray(data.courses)).toBe(true);
    expect(Array.isArray(data.recent)).toBe(true);
  });

  it('never leaks another student\'s work into a classmate\'s dashboard', async () => {
    const { teacher, student, course } = await studentFixture('dash-priv');
    const classmate = await createSession('student', 'dash-priv-c');
    await enroll(teacher.cookie, course.id, classmate.user.id);
    const assignment = await createAssignment(teacher.cookie, course.id, { title: 'Private Work', dueAt: inDays(4) });
    await req(student.cookie)
      .post(`/api/assignments/${assignment.id}/submissions`)
      .send({ content: 'My private answer' });

    const dash = await req(classmate.cookie).get('/api/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.data.recent).toHaveLength(0);
    // the assignment shows as outstanding for the classmate, not submitted
    expect(dash.body.data.totals.submitted).toBe(0);
    const json = JSON.stringify(dash.body.data);
    expect(json).not.toContain('My private answer');
    expect(json).not.toContain(student.user.id);
  });
});

describe('health check', () => {
  it('responds without authentication', async () => {
    const res = await req().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.service).toBe('assignment-tracker');
  });
});
