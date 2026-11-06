import { describe, expect, it } from 'vitest';
import { createAssignment, createCourse, createSession, enroll, inDays, nextId, req } from './helpers';

/** A teacher, an enrolled student, and a course with one published assignment. */
async function fixture(label: string) {
  const teacher = await createSession('teacher', `${label}-t`);
  const student = await createSession('student', `${label}-s`);
  const course = await createCourse(teacher.cookie, { code: `ASG-${nextId()}` });
  await enroll(teacher.cookie, course.id, student.user.id);
  return { teacher, student, course };
}

describe('assignments', () => {
  it('creates a published assignment with the fields the teacher set', async () => {
    const { teacher, course } = await fixture('asg-ok');
    const due = inDays(7);
    const res = await req(teacher.cookie).post(`/api/courses/${course.id}/assignments`).send({
      title: 'Linked List Implementation',
      description: 'Implement append, prepend and reverse',
      dueAt: due,
      maxPoints: 50,
      allowLate: true,
      status: 'published'
    });
    expect(res.status).toBe(201);
    expect(res.body.data.title).toBe('Linked List Implementation');
    expect(res.body.data.max_points).toBe('50.00');
    expect(res.body.data.allow_late).toBe(true);
    expect(res.body.data.status).toBe('published');
    expect(res.body.data.course_id).toBe(course.id);
  });

  it('defaults a new assignment to draft status', async () => {
    const { teacher, course } = await fixture('asg-draft');
    const res = await req(teacher.cookie).post(`/api/courses/${course.id}/assignments`).send({
      title: 'Draft Assignment',
      dueAt: inDays(3),
      maxPoints: 10
    });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('draft');
  });

  it('validates maxPoints, dueAt and title', async () => {
    const { teacher, course } = await fixture('asg-val');
    const base = { dueAt: inDays(1), maxPoints: 10 };

    const noTitle = await req(teacher.cookie)
      .post(`/api/courses/${course.id}/assignments`)
      .send({ ...base, title: '' });
    expect(noTitle.status).toBe(400);

    const badDue = await req(teacher.cookie)
      .post(`/api/courses/${course.id}/assignments`)
      .send({ title: 'Valid Title', ...base, dueAt: 'next tuesday' });
    expect(badDue.status).toBe(400);
    expect(JSON.stringify(badDue.body.error.details)).toMatch(/dueAt/i);

    const zeroPoints = await req(teacher.cookie)
      .post(`/api/courses/${course.id}/assignments`)
      .send({ title: 'Valid Title', ...base, maxPoints: 0 });
    expect(zeroPoints.status).toBe(400);
  });

  it('hides draft assignments from students but shows them to staff', async () => {
    const { teacher, student, course } = await fixture('asg-vis');
    const draft = await req(teacher.cookie).post(`/api/courses/${course.id}/assignments`).send({
      title: 'Secret Draft',
      dueAt: inDays(5),
      maxPoints: 10,
      status: 'draft'
    });
    expect(draft.status).toBe(201);

    const forTeacher = await req(teacher.cookie).get(`/api/courses/${course.id}/assignments`);
    expect(forTeacher.body.data.some((a: { id: string }) => a.id === draft.body.data.id)).toBe(true);

    const forStudent = await req(student.cookie).get(`/api/courses/${course.id}/assignments`);
    expect(forStudent.body.data.some((a: { id: string }) => a.id === draft.body.data.id)).toBe(false);

    // and the draft is a 404 for the student, never a 403
    expect((await req(student.cookie).get(`/api/assignments/${draft.body.data.id}`)).status).toBe(404);
    expect((await req(teacher.cookie).get(`/api/assignments/${draft.body.data.id}`)).status).toBe(200);
  });

  it('rejects an unknown status filter', async () => {
    const { teacher, course } = await fixture('asg-filter');
    const res = await req(teacher.cookie).get(`/api/courses/${course.id}/assignments?status=bogus`);
    expect(res.status).toBe(400);
  });

  it('lets the owner update an assignment and rejects an empty patch', async () => {
    const { teacher, course } = await fixture('asg-patch');
    const assignment = await createAssignment(teacher.cookie, course.id);
    const ok = await req(teacher.cookie).patch(`/api/assignments/${assignment.id}`).send({
      title: 'Renamed Assignment',
      maxPoints: 75
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data.title).toBe('Renamed Assignment');
    expect(Number(ok.body.data.max_points)).toBe(75);

    const empty = await req(teacher.cookie).patch(`/api/assignments/${assignment.id}`).send({});
    expect(empty.status).toBe(400);
  });

  it('blocks another teacher from editing an assignment in someone else\'s course (404)', async () => {
    const { teacher, course } = await fixture('asg-idor');
    const stranger = await createSession('teacher', 'asg-idor-t2');
    const assignment = await createAssignment(teacher.cookie, course.id);

    expect((await req(stranger.cookie).get(`/api/assignments/${assignment.id}`)).status).toBe(404);
    expect((await req(stranger.cookie).patch(`/api/assignments/${assignment.id}`).send({ title: 'Hijacked' })).status).toBe(404);
    expect((await req(stranger.cookie).delete(`/api/assignments/${assignment.id}`)).status).toBe(404);
  });

  it('blocks students from creating or editing assignments', async () => {
    const { teacher, student, course } = await fixture('asg-rbac');
    const assignment = await createAssignment(teacher.cookie, course.id);

    const create = await req(student.cookie).post(`/api/courses/${course.id}/assignments`).send({
      title: 'Student Made This',
      dueAt: inDays(1),
      maxPoints: 5
    });
    expect(create.status).toBe(403);
    expect((await req(student.cookie).patch(`/api/assignments/${assignment.id}`).send({ maxPoints: 1 })).status).toBe(403);
    expect((await req(student.cookie).delete(`/api/assignments/${assignment.id}`)).status).toBe(403);
  });

  it('deletes an ungraded assignment, but refuses once grading has happened (archive instead)', async () => {
    const { teacher, student, course } = await fixture('asg-del');
    const clean = await createAssignment(teacher.cookie, course.id, { title: 'Disposable' });
    const del = await req(teacher.cookie).delete(`/api/assignments/${clean.id}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deleted).toBe(true);
    expect((await req(teacher.cookie).get(`/api/assignments/${clean.id}`)).status).toBe(404);

    // with a graded submission the delete is refused
    const graded = await createAssignment(teacher.cookie, course.id, { title: 'Graded One' });
    const submitted = await req(student.cookie)
      .post(`/api/assignments/${graded.id}/submissions`)
      .send({ content: 'My answer' });
    expect(submitted.status).toBe(201);
    const grade = await req(teacher.cookie)
      .post(`/api/submissions/${submitted.body.data.id}/grade`)
      .send({ score: 90, feedback: 'Good' });
    expect(grade.status).toBe(200);

    const refuse = await req(teacher.cookie).delete(`/api/assignments/${graded.id}`);
    expect(refuse.status).toBe(409);
    expect(refuse.body.error.message).toMatch(/archive/i);
    // it still exists
    expect((await req(teacher.cookie).get(`/api/assignments/${graded.id}`)).status).toBe(200);
  });

  it('orders assignments by due date', async () => {
    const { teacher, course } = await fixture('asg-order');
    const later = await createAssignment(teacher.cookie, course.id, { title: 'Later', dueAt: inDays(10) });
    const sooner = await createAssignment(teacher.cookie, course.id, { title: 'Sooner', dueAt: inDays(1) });
    const list = await req(teacher.cookie).get(`/api/courses/${course.id}/assignments`);
    const ids = list.body.data.map((a: { id: string }) => a.id);
    expect(ids.indexOf(sooner.id)).toBeLessThan(ids.indexOf(later.id));
  });

  it('returns a validation error for a malformed assignment id', async () => {
    const { cookie } = await createSession('teacher', 'asg-badid');
    const res = await req(cookie).get('/api/assignments/not-a-uuid');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error.details)).toMatch(/Invalid id/i);
  });
});
