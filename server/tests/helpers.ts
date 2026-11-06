import request from 'supertest';
import { createApp } from '../app';
import { query } from '../db/pool';
import { hashPassword } from '../lib/password';
import type { Role } from '../modules/auth/types';

export const app = createApp();

let counter = 0;
export function nextId(prefix = 'x'): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  role: Role;
  displayName: string;
}

export async function createUser(role: Role, label = 'user'): Promise<TestUser> {
  const email = `${label}-${nextId()}@assign.test.local`;
  const password = 'TestPass!2345';
  const displayName = `${label}-${counter}`;
  const hash = await hashPassword(password);
  const result = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1,$2,$3,$4) RETURNING id',
    [email, hash, displayName, role]
  );
  return { id: result.rows[0].id, email, password, role, displayName };
}

export async function login(user: TestUser): Promise<string> {
  const res = await request(app)
    .post('/api/auth/login')
    .set('X-Requested-With', 'XMLHttpRequest')
    .send({ email: user.email, password: user.password });
  if (res.status !== 201) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const cookies = (res.headers['set-cookie'] ?? []) as unknown as string[];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

export async function createSession(role: Role, label = 'user') {
  const user = await createUser(role, label);
  const cookie = await login(user);
  return { user, cookie };
}

/** Authenticated request helper (also satisfies the CSRF custom-header rule). */
export function req(cookie?: string) {
  const builder = request(app);
  const make = (method: 'get' | 'post' | 'patch' | 'put' | 'delete') => (path: string) => {
    const test = builder[method](path);
    if (cookie) test.set('Cookie', cookie);
    test.set('X-Requested-With', 'XMLHttpRequest');
    return test;
  };
  return { get: make('get'), post: make('post'), patch: make('patch'), put: make('put'), delete: make('delete') };
}

/** Creates a course owned by the given teacher session and returns its id. */
export async function createCourse(
  teacherCookie: string,
  options: { name?: string; code?: string; term?: string } = {}
): Promise<{ id: string; name: string }> {
  const res = await req(teacherCookie).post('/api/courses').send({
    name: options.name ?? `Course ${nextId('C')}`,
    code: options.code ?? `CRS-${counter}`,
    term: options.term ?? 'Fall 2026',
    description: 'Synthetic test course'
  });
  if (res.status !== 201) throw new Error(`createCourse failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; name: string };
}

/** Creates an assignment in the given course through the public API. */
export async function createAssignment(
  teacherCookie: string,
  courseId: string,
  options: { title?: string; dueAt?: string; maxPoints?: number; allowLate?: boolean; status?: 'draft' | 'published' } = {}
): Promise<{ id: string; title: string }> {
  const res = await req(teacherCookie).post('/api/courses/' + courseId + '/assignments').send({
    title: options.title ?? `Assignment ${nextId('A')}`,
    description: 'Synthetic test assignment',
    dueAt: options.dueAt ?? new Date(Date.now() + 7 * 86400000).toISOString(),
    maxPoints: options.maxPoints ?? 100,
    allowLate: options.allowLate ?? false,
    status: options.status ?? 'published'
  });
  if (res.status !== 201) throw new Error(`createAssignment failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; title: string };
}

/** Enrolls a student into a course and returns the enrollment id. */
export async function enroll(
  teacherCookie: string,
  courseId: string,
  studentId: string
): Promise<{ id: string }> {
  const res = await req(teacherCookie).post(`/api/courses/${courseId}/enrollments`).send({ studentId });
  if (res.status !== 201) throw new Error(`enroll failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string };
}

/** ISO timestamp offset from now, in days (negative = past). */
export function inDays(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString();
}
