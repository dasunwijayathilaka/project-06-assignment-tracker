import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import type { Course } from '../types';
import { EmptyState, ErrorBanner, Field, LoadingBlock, Modal, SuccessBanner } from '../components/ui';

export default function CoursesPage() {
  const { user } = useAuth();
  const isStaff = user!.role !== 'student';
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    try {
      setCourses(await api.get<Course[]>('/api/courses'));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api.post('/api/courses', {
        code: String(form.get('code') ?? '').trim(),
        name: String(form.get('name') ?? '').trim(),
        term: String(form.get('term') ?? '').trim()
      });
      setShowCreate(false);
      setSuccess('Course created.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (!courses) return <LoadingBlock label="Loading courses" />;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Courses</h1>
          <p className="muted">
            {isStaff ? 'Courses you teach (use scope=all to browse every course).' : 'Courses you are enrolled in.'}
          </p>
        </div>
        {isStaff && (
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
            New course
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      {courses.length === 0 ? (
        <div className="card">
          <EmptyState
            title={isStaff ? 'No courses yet' : 'No enrollments yet'}
            hint={isStaff ? 'Create your first course to start collecting assignments.' : 'Ask your teacher to enrol you in a course.'}
            action={
              isStaff ? (
                <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
                  New course
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Term</th>
                  <th>Teacher</th>
                  <th className="num">Assignments</th>
                  <th className="num">Students</th>
                </tr>
              </thead>
              <tbody>
                {courses.map((c) => (
                  <tr key={c.id}>
                    <td className="cell-title">
                      <Link to={`/courses/${c.id}`}>{c.code}</Link>
                    </td>
                    <td>{c.name}</td>
                    <td>{c.term || '—'}</td>
                    <td>{c.teacher_name}</td>
                    <td className="num">{c.assignment_count}</td>
                    <td className="num">{c.student_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showCreate && (
        <Modal title="New course" onClose={() => setShowCreate(false)}>
          <form onSubmit={onCreate} noValidate>
            <Field label="Course code" htmlFor="course-code" required hint="e.g. CS101">
              <input id="course-code" name="code" required minLength={2} maxLength={20} />
            </Field>
            <Field label="Course name" htmlFor="course-name" required>
              <input id="course-name" name="name" required minLength={2} maxLength={120} />
            </Field>
            <Field label="Term" htmlFor="course-term" hint="Optional">
              <input id="course-term" name="term" maxLength={60} placeholder="Fall 2026" />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Create course
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
