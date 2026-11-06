import { describe, expect, it } from 'vitest';
import { createAssignment, createCourse, createSession, enroll, inDays, nextId, req } from './helpers';

/** Teacher + two enrolled students + a published assignment with a future due date. */
async function fixture(label: string, options: { dueInDays?: number; allowLate?: boolean } = {}) {
  const teacher = await createSession('teacher', `${label}-t`);
  const student = await createSession('student', `${label}-s1`);
  const other = await createSession('student', `${label}-s2`);
  const course = await createCourse(teacher.cookie, { code: `SUB-${nextId()}` });
  await enroll(teacher.cookie, course.id, student.user.id);
  await enroll(teacher.cookie, course.id, other.user.id);
  const assignment = await createAssignment(teacher.cookie, course.id, {
    dueAt: inDays(options.dueInDays ?? 7),
    allowLate: options.allowLate ?? false
  });
  return { teacher, student, other, course, assignment };
}

const submit = (cookie: string, assignmentId: string, content = 'Submission body') =>
  req(cookie).post(`/api/assignments/${assignmentId}/submissions`).send({ content });

describe('submitting work', () => {
  it('accepts a first submission and flags it on time', async () => {
    const { student, assignment } = await fixture('sub-ok');
    const res = await submit(student.cookie, assignment.id);
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('submitted');
    expect(res.body.data.is_late).toBe(false);
    expect(res.body.data.content).toBe('Submission body');
    expect(res.body.data.student_id).toBe(student.user.id);
  });

  it('returns the student\'s own submission from /mine and null before submitting', async () => {
    const { student, other, assignment } = await fixture('sub-mine');
    const before = await req(student.cookie).get(`/api/assignments/${assignment.id}/submissions/mine`);
    expect(before.status).toBe(200);
    expect(before.body.data).toBeNull();

    await submit(student.cookie, assignment.id);
    const after = await req(student.cookie).get(`/api/assignments/${assignment.id}/submissions/mine`);
    expect(after.body.data.status).toBe('submitted');

    // the other student sees their own (absent) submission, not this one
    const theirs = await req(other.cookie).get(`/api/assignments/${assignment.id}/submissions/mine`);
    expect(theirs.body.data).toBeNull();
  });

  it('lets a student replace an ungraded submission (resubmit) but not once graded', async () => {
    const { teacher, student, assignment } = await fixture('sub-re');
    const first = await submit(student.cookie, assignment.id, 'Version one');
    expect(first.status).toBe(201);

    const second = await submit(student.cookie, assignment.id, 'Version two');
    expect(second.status).toBe(200);
    expect(second.body.data.content).toBe('Version two');
    expect(second.body.data.id).toBe(first.body.data.id);

    const grade = await req(teacher.cookie)
      .post(`/api/submissions/${first.body.data.id}/grade`)
      .send({ score: 80, feedback: 'Nice' });
    expect(grade.status).toBe(200);

    const after = await submit(student.cookie, assignment.id, 'Version three');
    expect(after.status).toBe(409);
    expect(after.body.error.message).toMatch(/graded/i);
  });

  it('refuses submission after the deadline when late work is not allowed', async () => {
    const { student, assignment } = await fixture('sub-late', { dueInDays: -1, allowLate: false });
    const res = await submit(student.cookie, assignment.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/deadline/i);
  });

  it('allows late submission past the deadline when the assignment permits it, flagged is_late', async () => {
    const { student, assignment } = await fixture('sub-late-ok', { dueInDays: -1, allowLate: true });
    const res = await submit(student.cookie, assignment.id);
    expect(res.status).toBe(201);
    expect(res.body.data.is_late).toBe(true);
  });

  it('treats a draft assignment as invisible to a student (404, not an admission it exists)', async () => {
    const { teacher, student, course } = await fixture('sub-draft');
    const draft = await createAssignment(teacher.cookie, course.id, { status: 'draft' });
    const res = await submit(student.cookie, draft.id);
    expect(res.status).toBe(404);
    // staff can still see it and get the explicit not-open conflict instead
    expect((await req(teacher.cookie).get(`/api/assignments/${draft.id}`)).status).toBe(200);
  });

  it('refuses submission from a student who is not enrolled (404, no probing)', async () => {
    const { teacher, assignment } = await fixture('sub-out');
    const outsider = await createSession('student', 'sub-out-s');
    const res = await submit(outsider.cookie, assignment.id);
    expect(res.status).toBe(404);
    // and the assignment is not readable either
    expect((await req(outsider.cookie).get(`/api/assignments/${assignment.id}`)).status).toBe(404);
    // the teacher can still see the course
    expect((await req(teacher.cookie).get(`/api/assignments/${assignment.id}`)).status).toBe(200);
  });

  it('blocks staff roles from submitting as if they were students', async () => {
    const { teacher, assignment } = await fixture('sub-role');
    expect((await submit(teacher.cookie, assignment.id)).status).toBe(403);
    const admin = await createSession('admin', 'sub-role-admin');
    expect((await submit(admin.cookie, assignment.id)).status).toBe(403);
  });

  it('validates the submission payload', async () => {
    const { student, assignment } = await fixture('sub-val');
    const empty = await req(student.cookie)
      .post(`/api/assignments/${assignment.id}/submissions`)
      .send({ content: '   ' });
    expect(empty.status).toBe(400);
    const huge = await req(student.cookie)
      .post(`/api/assignments/${assignment.id}/submissions`)
      .send({ content: 'x'.repeat(8001) });
    expect(huge.status).toBe(400);
  });
});

describe('grading', () => {
  it('grades a submission and records the grader', async () => {
    const { teacher, student, assignment } = await fixture('grd-ok');
    const sub = await submit(student.cookie, assignment.id);
    const res = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 95, feedback: 'Excellent work' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('graded');
    expect(Number(res.body.data.score)).toBe(95);
    expect(res.body.data.feedback).toBe('Excellent work');
    expect(res.body.data.graded_by).toBe(teacher.user.id);
    expect(res.body.data.graded_at).toBeTruthy();
  });

  it('refuses a score above the assignment maximum', async () => {
    const { teacher, student, assignment } = await fixture('grd-max');
    const sub = await submit(student.cookie, assignment.id);
    const res = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 101, feedback: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/maximum/i);
    expect(res.body.error.details.maxPoints).toBe(100);
  });

  it('refuses grading the same submission twice (second grader loses nothing silently)', async () => {
    const { teacher, student, assignment } = await fixture('grd-twice');
    const sub = await submit(student.cookie, assignment.id);
    const first = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 70, feedback: 'First' });
    expect(first.status).toBe(200);
    const second = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 99, feedback: 'Second' });
    expect(second.status).toBe(409);
    // the original mark survived
    const reread = await req(teacher.cookie).get(`/api/submissions/${sub.body.data.id}`);
    expect(Number(reread.body.data.score)).toBe(70);
  });

  it('lets an admin grade any submission, but not an unrelated teacher', async () => {
    const { teacher, student, assignment } = await fixture('grd-rbac');
    const sub = await submit(student.cookie, assignment.id);
    const stranger = await createSession('teacher', 'grd-stranger');
    const forbidden = await req(stranger.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 50 });
    expect(forbidden.status).toBe(403);

    const admin = await createSession('admin', 'grd-admin');
    const ok = await req(admin.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 60, feedback: 'Admin graded' });
    expect(ok.status).toBe(200);
    expect(Number(ok.body.data.score)).toBe(60);
    // the owning teacher can read it afterwards
    expect((await req(teacher.cookie).get(`/api/submissions/${sub.body.data.id}`)).status).toBe(200);
  });

  it('blocks students from grading', async () => {
    const { student, assignment } = await fixture('grd-student');
    const sub = await submit(student.cookie, assignment.id);
    const res = await req(student.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 100 });
    expect(res.status).toBe(403);
  });

  it('returns 404 for an unknown submission id', async () => {
    const { teacher } = await fixture('grd-404');
    const res = await req(teacher.cookie)
      .post('/api/submissions/00000000-0000-4000-8000-000000000000/grade')
      .send({ score: 10 });
    expect(res.status).toBe(404);
  });

  it('validates the grade payload', async () => {
    const { teacher, student, assignment } = await fixture('grd-val');
    const sub = await submit(student.cookie, assignment.id);
    const negative = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: -5 });
    expect(negative.status).toBe(400);
    const missing = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({});
    expect(missing.status).toBe(400);
  });
});

describe('returning work for revision', () => {
  it('reopens a graded submission, clears the score, and lets the student resubmit', async () => {
    const { teacher, student, assignment } = await fixture('ret-ok');
    const sub = await submit(student.cookie, assignment.id, 'First attempt');
    await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 40, feedback: 'Needs work' });

    const returned = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/return`)
      .send({ feedback: 'Please revise sections 2 and 3' });
    expect(returned.status).toBe(200);
    expect(returned.body.data.status).toBe('returned');
    expect(returned.body.data.score).toBeNull();

    // the student can now resubmit
    const resub = await submit(student.cookie, assignment.id, 'Second attempt');
    expect(resub.status).toBe(200);
    expect(resub.body.data.status).toBe('submitted');
    expect(resub.body.data.content).toBe('Second attempt');
    expect(resub.body.data.score).toBeNull();
  });

  it('refuses to return an already returned submission', async () => {
    const { teacher, student, assignment } = await fixture('ret-twice');
    const sub = await submit(student.cookie, assignment.id);
    await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 50 });
    const first = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/return`)
      .send({ feedback: 'Revise' });
    expect(first.status).toBe(200);
    const second = await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/return`)
      .send({ feedback: 'Again' });
    expect(second.status).toBe(409);
  });

  it('blocks unrelated teachers and students from returning work', async () => {
    const { teacher, student, assignment } = await fixture('ret-rbac');
    const sub = await submit(student.cookie, assignment.id);
    await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 50 });

    const stranger = await createSession('teacher', 'ret-stranger');
    expect(
      (await req(stranger.cookie).post(`/api/submissions/${sub.body.data.id}/return`).send({ feedback: 'x' })).status
    ).toBe(403);
    expect(
      (await req(student.cookie).post(`/api/submissions/${sub.body.data.id}/return`).send({ feedback: 'x' })).status
    ).toBe(403);
  });
});

describe('submission visibility', () => {
  it('shows staff all submissions and students only their own', async () => {
    const { teacher, student, other, assignment } = await fixture('vis-all');
    await submit(student.cookie, assignment.id, 'From the first student');
    await submit(other.cookie, assignment.id, 'From the second student');

    const forTeacher = await req(teacher.cookie).get(`/api/assignments/${assignment.id}/submissions`);
    expect(forTeacher.status).toBe(200);
    expect(forTeacher.body.data).toHaveLength(2);

    const forStudent = await req(student.cookie).get(`/api/assignments/${assignment.id}/submissions`);
    expect(forStudent.body.data).toHaveLength(1);
    expect(forStudent.body.data[0].student_id).toBe(student.user.id);
  });

  it('returns 404 for a submission the caller may not read', async () => {
    const { student, other, assignment } = await fixture('vis-idor');
    const sub = await submit(student.cookie, assignment.id);
    // the classmate cannot read it directly
    expect((await req(other.cookie).get(`/api/submissions/${sub.body.data.id}`)).status).toBe(404);
    // the owner can
    expect((await req(student.cookie).get(`/api/submissions/${sub.body.data.id}`)).status).toBe(200);
  });

  it('supports filtering submissions by status and rejects unknown statuses', async () => {
    const { teacher, student, assignment } = await fixture('vis-filter');
    const sub = await submit(student.cookie, assignment.id);
    await req(teacher.cookie)
      .post(`/api/submissions/${sub.body.data.id}/grade`)
      .send({ score: 88 });

    const graded = await req(teacher.cookie).get(
      `/api/assignments/${assignment.id}/submissions?status=graded`
    );
    expect(graded.body.data).toHaveLength(1);
    const submitted = await req(teacher.cookie).get(
      `/api/assignments/${assignment.id}/submissions?status=submitted`
    );
    expect(submitted.body.data).toHaveLength(0);

    const bogus = await req(teacher.cookie).get(
      `/api/assignments/${assignment.id}/submissions?status=nope`
    );
    expect(bogus.status).toBe(400);
  });
});
