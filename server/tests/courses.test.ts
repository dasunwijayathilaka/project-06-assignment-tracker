import { describe, expect, it } from 'vitest';
import { createCourse, createSession, enroll, nextId, req } from './helpers';

describe('courses', () => {
  it('lets a teacher create a course they own', async () => {
    const teacher = await createSession('teacher', 'crt-t');
    const res = await req(teacher.cookie).post('/api/courses').send({
      code: `CRS-${nextId()}`,
      name: 'Algorithms',
      term: 'Fall 2026'
    });
    expect(res.status).toBe(201);
    expect(res.body.data.teacher_id).toBe(teacher.user.id);
    expect(res.body.data.assignment_count).toBe(0);
    expect(res.body.data.student_count).toBe(0);
  });

  it('rejects a duplicate course code with a conflict', async () => {
    const teacher = await createSession('teacher', 'crt-dup');
    const code = `DUP-${nextId()}`;
    const payload = { code, name: 'Duplicate Course', term: 'Fall 2026' };
    expect((await req(teacher.cookie).post('/api/courses').send(payload)).status).toBe(201);
    const again = await req(teacher.cookie).post('/api/courses').send(payload);
    expect(again.status).toBe(409);
    expect(again.body.error.message).toMatch(/already exists/i);
  });

  it('validates required fields', async () => {
    const teacher = await createSession('teacher', 'crt-val');
    const res = await req(teacher.cookie).post('/api/courses').send({ code: 'X' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error.details)).toMatch(/name/i);
  });

  it('blocks students from creating courses', async () => {
    const student = await createSession('student', 'crt-s');
    const res = await req(student.cookie)
      .post('/api/courses')
      .send({ code: `NO-${nextId()}`, name: 'Nope', term: '' });
    expect(res.status).toBe(403);
  });

  it('scopes the course list: students see only enrolled, teachers their own, admins all', async () => {
    const teacher = await createSession('teacher', 'scope-t');
    const otherTeacher = await createSession('teacher', 'scope-t2');
    const admin = await createSession('admin', 'scope-admin');
    const student = await createSession('student', 'scope-s');

    const course = await createCourse(teacher.cookie, { code: `SCOPE-${nextId()}` });
    await createCourse(otherTeacher.cookie, { code: `OTHER-${nextId()}` });

    // owner sees theirs
    const owned = await req(teacher.cookie).get('/api/courses');
    expect(owned.status).toBe(200);
    expect(owned.body.data.some((c: { id: string }) => c.id === course.id)).toBe(true);

    // another teacher's default list does not include it
    const theirs = await req(otherTeacher.cookie).get('/api/courses');
    expect(theirs.body.data.some((c: { id: string }) => c.id === course.id)).toBe(false);
    // ...but scope=all does
    const all = await req(otherTeacher.cookie).get('/api/courses?scope=all');
    expect(all.body.data.some((c: { id: string }) => c.id === course.id)).toBe(true);

    // student with no enrollment sees an empty list
    const forStudent = await req(student.cookie).get('/api/courses');
    expect(forStudent.body.data.some((c: { id: string }) => c.id === course.id)).toBe(false);

    // after enrolling, the student sees it
    await enroll(teacher.cookie, course.id, student.user.id);
    const after = await req(student.cookie).get('/api/courses');
    expect(after.body.data.some((c: { id: string }) => c.id === course.id)).toBe(true);

    // admin sees everything by default
    const forAdmin = await req(admin.cookie).get('/api/courses');
    expect(forAdmin.body.data.some((c: { id: string }) => c.id === course.id)).toBe(true);
  });

  it('hides other teachers\' and unenrolled students\' courses with 404 (no id probing)', async () => {
    const owner = await createSession('teacher', 'idor-t');
    const stranger = await createSession('teacher', 'idor-t2');
    const student = await createSession('student', 'idor-s');
    const course = await createCourse(owner.cookie, { code: `IDOR-${nextId()}` });

    expect((await req(stranger.cookie).get(`/api/courses/${course.id}`)).status).toBe(404);
    expect((await req(student.cookie).get(`/api/courses/${course.id}`)).status).toBe(404);
    expect((await req(stranger.cookie).patch(`/api/courses/${course.id}`).send({ name: 'Hacked' })).status).toBe(404);
    expect((await req(stranger.cookie).delete(`/api/courses/${course.id}`)).status).toBe(404);
    // the owner can still read it
    expect((await req(owner.cookie).get(`/api/courses/${course.id}`)).status).toBe(200);
  });

  it('lets the owner rename a course and rejects an empty update', async () => {
    const teacher = await createSession('teacher', 'patch-t');
    const course = await createCourse(teacher.cookie, { code: `PCH-${nextId()}` });
    const ok = await req(teacher.cookie).patch(`/api/courses/${course.id}`).send({ name: 'Renamed Course' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.name).toBe('Renamed Course');
    const empty = await req(teacher.cookie).patch(`/api/courses/${course.id}`).send({});
    expect(empty.status).toBe(400);
  });

  it('lets an admin update any course', async () => {
    const teacher = await createSession('teacher', 'adm-t');
    const admin = await createSession('admin', 'adm-a');
    const course = await createCourse(teacher.cookie, { code: `ADM-${nextId()}` });
    const res = await req(admin.cookie).patch(`/api/courses/${course.id}`).send({ term: 'Spring 2027' });
    expect(res.status).toBe(200);
    expect(res.body.data.term).toBe('Spring 2027');
  });

  it('returns a validation error for a malformed course id', async () => {
    const { cookie } = await createSession('teacher', 'bad-id');
    const res = await req(cookie).get('/api/courses/not-a-uuid');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error.details)).toMatch(/Invalid id/i);
  });
});

describe('enrollments', () => {
  it('enlists a student, shows them on the roster, and supports removal', async () => {
    const teacher = await createSession('teacher', 'enr-t');
    const student = await createSession('student', 'enr-s');
    const course = await createCourse(teacher.cookie, { code: `ENR-${nextId()}` });

    const add = await req(teacher.cookie)
      .post(`/api/courses/${course.id}/enrollments`)
      .send({ studentId: student.user.id });
    expect(add.status).toBe(201);

    const roster = await req(teacher.cookie).get(`/api/courses/${course.id}/enrollments`);
    expect(roster.status).toBe(200);
    expect(roster.body.data).toHaveLength(1);
    expect(roster.body.data[0].student_id).toBe(student.user.id);

    // the roster also reports the count on the course itself
    const detail = await req(teacher.cookie).get(`/api/courses/${course.id}`);
    expect(detail.body.data.student_count).toBe(1);

    const remove = await req(teacher.cookie).delete(
      `/api/courses/${course.id}/enrollments/${student.user.id}`
    );
    expect(remove.status).toBe(200);
    const after = await req(teacher.cookie).get(`/api/courses/${course.id}/enrollments`);
    expect(after.body.data).toHaveLength(0);
    // removing again is a 404, not a silent success
    expect(
      (await req(teacher.cookie).delete(`/api/courses/${course.id}/enrollments/${student.user.id}`)).status
    ).toBe(404);
  });

  it('rejects double enrollment with a conflict', async () => {
    const teacher = await createSession('teacher', 'enr-dup-t');
    const student = await createSession('student', 'enr-dup-s');
    const course = await createCourse(teacher.cookie, { code: `ED-${nextId()}` });
    const first = await req(teacher.cookie)
      .post(`/api/courses/${course.id}/enrollments`)
      .send({ studentId: student.user.id });
    expect(first.status).toBe(201);
    const second = await req(teacher.cookie)
      .post(`/api/courses/${course.id}/enrollments`)
      .send({ studentId: student.user.id });
    expect(second.status).toBe(409);
    expect(second.body.error.message).toMatch(/already enrolled/i);
  });

  it('refuses to enroll a non-student', async () => {
    const teacher = await createSession('teacher', 'enr-role-t');
    const otherTeacher = await createSession('teacher', 'enr-role-t2');
    const course = await createCourse(teacher.cookie, { code: `ER-${nextId()}` });
    const res = await req(teacher.cookie)
      .post(`/api/courses/${course.id}/enrollments`)
      .send({ studentId: otherTeacher.user.id });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Only students/i);
  });

  it('blocks students from managing enrollments and from the roster', async () => {
    const teacher = await createSession('teacher', 'enr-rbac-t');
    const student = await createSession('student', 'enr-rbac-s');
    const other = await createSession('student', 'enr-rbac-s2');
    const course = await createCourse(teacher.cookie, { code: `RB-${nextId()}` });

    expect(
      (await req(student.cookie).post(`/api/courses/${course.id}/enrollments`).send({ studentId: other.user.id }))
        .status
    ).toBe(403);
    expect((await req(student.cookie).get(`/api/courses/${course.id}/enrollments`)).status).toBe(404);
  });

  it('hides the roster of a course the caller cannot see', async () => {
    const owner = await createSession('teacher', 'ros-t');
    const stranger = await createSession('teacher', 'ros-t2');
    const course = await createCourse(owner.cookie, { code: `ROS-${nextId()}` });
    expect((await req(stranger.cookie).get(`/api/courses/${course.id}/enrollments`)).status).toBe(404);
  });
});
