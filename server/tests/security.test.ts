import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, createAssignment, createCourse, createSession, enroll, nextId, req } from './helpers';

describe('security headers and CSRF', () => {
  it('applies strict security headers on API responses', async () => {
    const res = await req().get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options'] ?? res.headers['content-security-policy']).toBeTruthy();
    expect(res.headers['referrer-policy']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects mutations that lack the X-Requested-With header', async () => {
    const admin = await createSession('admin', 'csrf-admin');
    const res = await req(admin.cookie)
      .post('/api/auth/users')
      .set('X-Requested-With', '')
      .send({ email: `x-${Date.now()}@assign.test.local`, password: 'NewPass!2345', displayName: 'X', role: 'student' });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/X-Requested-With/i);
  });

  it('rejects mutations from a foreign Origin', async () => {
    const admin = await createSession('admin', 'csrf-origin');
    const res = await req(admin.cookie)
      .post('/api/auth/users')
      .set('Origin', 'https://evil.example.com')
      .send({ email: `y-${Date.now()}@assign.test.local`, password: 'NewPass!2345', displayName: 'Y', role: 'student' });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/Cross-origin/i);
  });

  it('still allows same-origin mutations', async () => {
    const teacher = await createSession('teacher', 'csrf-ok');
    // Listen on an ephemeral port so the Origin we send can exactly match the
    // Host the guard will see (a fixed localhost origin would not match).
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const port = (server.address() as { port: number }).port;
    try {
      const res = await request(server)
        .post('/api/courses')
        .set('Cookie', teacher.cookie)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Origin', `http://127.0.0.1:${port}`)
        .send({ code: `CSRF-${nextId()}`, name: 'Same Origin Course', term: 'Fall 2026' });
      expect(res.status).toBe(201);
    } finally {
      server.close();
    }
  });
});

describe('authentication boundary', () => {
  it('returns 401 for every protected route without a session', async () => {
    const checks: Array<['get' | 'post' | 'delete', string]> = [
      ['get', '/api/courses'],
      ['get', '/api/dashboard'],
      ['get', '/api/auth/me'],
      ['get', '/api/auth/users'],
      ['post', '/api/courses'],
      ['get', '/api/courses/00000000-0000-4000-8000-000000000000/enrollments']
    ];
    for (const [method, path] of checks) {
      const res = await req()[method](path);
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('rejects an invalid session cookie', async () => {
    const res = await req('assign06_sid=not-a-real-token').get('/api/auth/me');
    expect(res.status).toBe(401);
  });
});

describe('role-based access control (RBAC)', () => {
  it('lets every authenticated role read the dashboard and courses', async () => {
    for (const role of ['student', 'teacher', 'admin'] as const) {
      const { cookie } = await createSession(role, `rbac-${role}`);
      expect((await req(cookie).get('/api/dashboard')).status, role).toBe(200);
      expect((await req(cookie).get('/api/courses')).status, role).toBe(200);
    }
  });

  it('restricts course and assignment creation to teacher and admin', async () => {
    const student = await createSession('student', 'rbac-stu');
    const res = await req(student.cookie)
      .post('/api/courses')
      .send({ code: `RB-${nextId()}`, name: 'Student Course', term: '' });
    expect(res.status).toBe(403);
  });

  it('restricts grading actions to teacher and admin', async () => {
    const student = await createSession('student', 'rbac-grade');
    const res = await req(student.cookie)
      .post('/api/submissions/00000000-0000-4000-8000-000000000000/grade')
      .send({ score: 10 });
    expect(res.status).toBe(403);
    const ret = await req(student.cookie)
      .post('/api/submissions/00000000-0000-4000-8000-000000000000/return')
      .send({ feedback: 'x' });
    expect(ret.status).toBe(403);
  });

  it('restricts user administration to admins', async () => {
    for (const role of ['teacher', 'student'] as const) {
      const { cookie } = await createSession(role, `rbac-usr-${role}`);
      expect((await req(cookie).get('/api/auth/users')).status, role).toBe(403);
    }
  });
});

describe('cross-tenant isolation (IDOR)', () => {
  it('keeps one teacher\'s course, roster, assignments and submissions invisible to another', async () => {
    const owner = await createSession('teacher', 'idor-owner');
    const intruder = await createSession('teacher', 'idor-intruder');
    const student = await createSession('student', 'idor-student');
    const stranger = await createSession('student', 'idor-stranger');

    const course = await createCourse(owner.cookie, { code: `IDR-${nextId()}` });
    await enroll(owner.cookie, course.id, student.user.id);
    const assignment = await createAssignment(owner.cookie, course.id, { title: 'Private Assignment' });
    const submission = await req(student.cookie)
      .post(`/api/assignments/${assignment.id}/submissions`)
      .send({ content: 'Confidential answer' });
    expect(submission.status).toBe(201);
    const submissionId = submission.body.data.id as string;

    // the intruding teacher: everything is a 404 (existence is not leaked)
    expect((await req(intruder.cookie).get(`/api/courses/${course.id}`)).status).toBe(404);
    expect((await req(intruder.cookie).get(`/api/courses/${course.id}/enrollments`)).status).toBe(404);
    expect((await req(intruder.cookie).get(`/api/courses/${course.id}/assignments`)).status).toBe(404);
    expect((await req(intruder.cookie).get(`/api/assignments/${assignment.id}`)).status).toBe(404);
    expect((await req(intruder.cookie).get(`/api/assignments/${assignment.id}/submissions`)).status).toBe(404);
    expect((await req(intruder.cookie).get(`/api/submissions/${submissionId}`)).status).toBe(404);
    expect(
      (await req(intruder.cookie).post(`/api/submissions/${submissionId}/grade`).send({ score: 1 })).status
    ).toBe(403);

    // the unrelated student: same wall
    expect((await req(stranger.cookie).get(`/api/courses/${course.id}`)).status).toBe(404);
    expect((await req(stranger.cookie).get(`/api/assignments/${assignment.id}`)).status).toBe(404);
    expect((await req(stranger.cookie).get(`/api/submissions/${submissionId}`)).status).toBe(404);
    const list = await req(stranger.cookie).get(`/api/assignments/${assignment.id}/submissions`);
    expect(list.status).toBe(404);

    // and the confidential content never appears in a list the stranger can read
    const strangerCourses = await req(stranger.cookie).get('/api/courses');
    expect(JSON.stringify(strangerCourses.body)).not.toContain('Confidential answer');

    // the participants still have access
    expect((await req(owner.cookie).get(`/api/courses/${course.id}`)).status).toBe(200);
    expect((await req(student.cookie).get(`/api/submissions/${submissionId}`)).status).toBe(200);
  });

  it('hides draft assignments from enrolled students (404, not 403)', async () => {
    const teacher = await createSession('teacher', 'idor-draft-t');
    const student = await createSession('student', 'idor-draft-s');
    const course = await createCourse(teacher.cookie, { code: `DRF-${nextId()}` });
    await enroll(teacher.cookie, course.id, student.user.id);
    const draft = await req(teacher.cookie).post(`/api/courses/${course.id}/assignments`).send({
      title: 'Confidential Draft',
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      maxPoints: 10,
      status: 'draft'
    });
    expect(draft.status).toBe(201);
    const peek = await req(student.cookie).get(`/api/assignments/${draft.body.data.id}`);
    expect(peek.status).toBe(404);
    expect(JSON.stringify(peek.body)).not.toContain('Confidential Draft');
  });
});

describe('input validation and error hygiene', () => {
  it('returns a validation error for malformed ids instead of leaking internals', async () => {
    const { cookie } = await createSession('teacher', 'val-id');
    for (const path of ['/api/courses/not-a-uuid', '/api/assignments/not-a-uuid']) {
      const res = await req(cookie).get(path);
      expect(res.status, path).toBe(400);
      expect(JSON.stringify(res.body.error.details)).toMatch(/Invalid id/i);
    }
  });

  it('returns 404 for a well-formed but unknown id', async () => {
    const { cookie } = await createSession('teacher', 'val-404');
    const res = await req(cookie).get('/api/courses/00000000-0000-4000-8000-000000000000');
    expect(res.status).toBe(404);
  });

  it('rejects malformed JSON with a 400, not a 500', async () => {
    const teacher = await createSession('teacher', 'val-json');
    const res = await req(teacher.cookie)
      .post('/api/courses')
      .set('Content-Type', 'application/json')
      .send('{"code": ');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/JSON/i);
  });

  it('rejects oversized payloads with a 413', async () => {
    const teacher = await createSession('teacher', 'val-big');
    // express.json limit is 100kb; exceed it outright so body parsing refuses
    const res = await req(teacher.cookie)
      .post('/api/courses')
      .send({ code: 'BIG', name: 'x'.repeat(120_000), term: '' });
    expect(res.status).toBe(413);
  });

  it('never returns a password hash in any response', async () => {
    const admin = await createSession('admin', 'val-pw');
    const list = await req(admin.cookie).get('/api/auth/users');
    expect(JSON.stringify(list.body)).not.toMatch(/password/i);
    const dash = await req(admin.cookie).get('/api/dashboard');
    expect(JSON.stringify(dash.body)).not.toMatch(/password/i);
  });
});
