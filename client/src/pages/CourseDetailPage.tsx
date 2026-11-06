import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import type { Assignment, Course, Enrollment, User } from '../types';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Field,
  LoadingBlock,
  Modal,
  SuccessBanner,
  statusBadge
} from '../components/ui';

function dueLabel(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isStaff = user!.role !== 'student';

  const [course, setCourse] = useState<Course | null>(null);
  const [assignments, setAssignments] = useState<Assignment[] | null>(null);
  const [roster, setRoster] = useState<Enrollment[] | null>(null);
  const [tab, setTab] = useState<'assignments' | 'roster'>('assignments');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [showCreateAssignment, setShowCreateAssignment] = useState(false);
  const [showEnrol, setShowEnrol] = useState(false);
  const [students, setStudents] = useState<User[] | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Enrollment | null>(null);
  const [editAssignment, setEditAssignment] = useState<Assignment | null>(null);
  const [deleteAssignment, setDeleteAssignment] = useState<Assignment | null>(null);
  const [showEditCourse, setShowEditCourse] = useState(false);
  const [showDeleteCourse, setShowDeleteCourse] = useState(false);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [c, a] = await Promise.all([
        api.get<Course>(`/api/courses/${id}`),
        api.get<Assignment[]>(`/api/courses/${id}/assignments`)
      ]);
      setCourse(c);
      setAssignments(a);
      if (c && user!.role !== 'student') {
        setRoster(await api.get<Enrollment[]>(`/api/courses/${id}/enrollments`));
        setStudents(await api.get<User[]>('/api/auth/students'));
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id, user]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateAssignment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id) return;
    const form = new FormData(event.currentTarget);
    try {
      await api.post(`/api/courses/${id}/assignments`, {
        title: String(form.get('title') ?? '').trim(),
        description: String(form.get('description') ?? '').trim(),
        dueAt: String(form.get('dueAt') ?? ''),
        maxPoints: Number(form.get('maxPoints')),
        allowLate: form.get('allowLate') === 'on',
        status: String(form.get('status') ?? 'draft')
      });
      setShowCreateAssignment(false);
      setSuccess('Assignment created.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const onEnrol = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id) return;
    const form = new FormData(event.currentTarget);
    try {
      await api.post(`/api/courses/${id}/enrollments`, { studentId: String(form.get('studentId') ?? '') });
      setShowEnrol(false);
      setSuccess('Student enrolled.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const onRemove = async () => {
    if (!id || !removeTarget) return;
    setBusy(true);
    try {
      await api.delete(`/api/courses/${id}/enrollments/${removeTarget.student_id}`);
      setRemoveTarget(null);
      setSuccess('Enrollment removed.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onSaveAssignment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editAssignment) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api.patch(`/api/assignments/${editAssignment.id}`, {
        title: String(form.get('title') ?? '').trim(),
        description: String(form.get('description') ?? '').trim(),
        dueAt: String(form.get('dueAt') ?? ''),
        maxPoints: Number(form.get('maxPoints')),
        allowLate: form.get('allowLate') === 'on',
        status: String(form.get('status') ?? 'draft')
      });
      setEditAssignment(null);
      setSuccess('Assignment updated.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onDeleteAssignment = async () => {
    if (!deleteAssignment) return;
    setBusy(true);
    try {
      await api.delete(`/api/assignments/${deleteAssignment.id}`);
      setDeleteAssignment(null);
      setSuccess('Assignment deleted.');
      await load();
    } catch (e) {
      // 409 surfaces the server's "archive instead" rule with its graded count
      setError(errorMessage(e));
      setDeleteAssignment(null);
    } finally {
      setBusy(false);
    }
  };

  const onSaveCourse = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api.patch(`/api/courses/${id}`, {
        code: String(form.get('code') ?? '').trim(),
        name: String(form.get('name') ?? '').trim(),
        term: String(form.get('term') ?? '').trim()
      });
      setShowEditCourse(false);
      setSuccess('Course updated.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onDeleteCourse = async () => {
    if (!id) return;
    setBusy(true);
    try {
      await api.delete(`/api/courses/${id}`);
      navigate('/courses', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      setShowDeleteCourse(false);
      setBusy(false);
    }
  };

  if (!course && !error) return <LoadingBlock label="Loading course" />;
  if (!course) return <ErrorBanner message={error} />;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>
            {course.code} · {course.name}
          </h1>
          <p className="muted">
            {course.term ? `${course.term} · ` : ''}
            {course.teacher_name} · {course.student_count} students · {course.assignment_count} published assignments
          </p>
        </div>
        <div className="table-actions">
          <Link className="btn btn-ghost" to="/courses">
            ← All courses
          </Link>
          {isStaff && (
            <>
              <button className="btn btn-ghost" onClick={() => setShowEditCourse(true)}>
                Edit course
              </button>
              <button className="btn btn-danger" onClick={() => setShowDeleteCourse(true)}>
                Delete course
              </button>
              <button className="btn btn-primary" onClick={() => setShowCreateAssignment(true)}>
                New assignment
              </button>
            </>
          )}
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      <div className="tabs">
        <button className={`tab ${tab === 'assignments' ? 'active' : ''}`} onClick={() => setTab('assignments')}>
          Assignments
        </button>
        {isStaff && (
          <button className={`tab ${tab === 'roster' ? 'active' : ''}`} onClick={() => setTab('roster')}>
            Roster
          </button>
        )}
      </div>

      {tab === 'assignments' && (
        <div className="card">
          {!assignments ? (
            <LoadingBlock label="Loading assignments" />
          ) : assignments.length === 0 ? (
            <EmptyState
              title="No assignments yet"
              hint={isStaff ? 'Create the first assignment for this course.' : 'Your teacher has not published anything yet.'}
              action={
                isStaff ? (
                  <button className="btn btn-primary" onClick={() => setShowCreateAssignment(true)}>
                    New assignment
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Due</th>
                    <th className="num">Max points</th>
                    <th>Status</th>
                    <th className="num">Submissions</th>
                    {isStaff && <th></th>}
                  </tr>
                </thead>
                <tbody>
                  {assignments.map((a) => (
                    <tr key={a.id}>
                      <td className="cell-title">
                        <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                        {a.allow_late && <span className="badge badge-info">late allowed</span>}
                      </td>
                      <td>{dueLabel(a.due_at)}</td>
                      <td className="num">{a.max_points}</td>
                      <td>{statusBadge(a.status)}</td>
                      <td className="num">
                        {a.submission_count}
                        {isStaff && a.ungraded_count > 0 && (
                          <span className="badge badge-warning"> {a.ungraded_count} to grade</span>
                        )}
                      </td>
                      {isStaff && (
                        <td className="row-actions">
                          <button className="btn btn-ghost btn-sm" onClick={() => setEditAssignment(a)}>
                            Edit
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => setDeleteAssignment(a)}>
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'roster' && isStaff && (
        <div className="card">
          <div className="card-header">
            <h2>Enrolled students</h2>
            <button className="btn btn-primary btn-sm" onClick={() => setShowEnrol(true)}>
              Enrol student
            </button>
          </div>
          {!roster ? (
            <LoadingBlock label="Loading roster" />
          ) : roster.length === 0 ? (
            <EmptyState title="No students enrolled" hint="Enrol students by their user id (see the Users page)." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Enrolled</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((e) => (
                    <tr key={e.id}>
                      <td className="cell-title">{e.display_name}</td>
                      <td>{e.email}</td>
                      <td>{new Date(e.created_at).toLocaleDateString()}</td>
                      <td className="row-actions">
                        <button className="btn btn-danger btn-sm" onClick={() => setRemoveTarget(e)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showCreateAssignment && (
        <Modal title="New assignment" onClose={() => setShowCreateAssignment(false)} wide>
          <form onSubmit={onCreateAssignment} noValidate>
            <Field label="Title" htmlFor="a-title" required>
              <input id="a-title" name="title" required minLength={2} maxLength={160} />
            </Field>
            <Field label="Description" htmlFor="a-desc" hint="Optional; shown to students">
              <textarea id="a-desc" name="description" maxLength={4000} />
            </Field>
            <div className="form-row">
              <Field label="Due" htmlFor="a-due" required>
                <input id="a-due" name="dueAt" type="datetime-local" required />
              </Field>
              <Field label="Max points" htmlFor="a-points" required>
                <input id="a-points" name="maxPoints" type="number" min={1} max={1000} defaultValue={100} required />
              </Field>
            </div>
            <div className="form-row">
              <Field label="Status" htmlFor="a-status" hint="Drafts are invisible to students">
                <select id="a-status" name="status" defaultValue="published">
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
              </Field>
              <Field label="Late submissions" htmlFor="a-late">
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input id="a-late" name="allowLate" type="checkbox" style={{ width: 'auto' }} /> Allow after the deadline
                </label>
              </Field>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCreateAssignment(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Create assignment
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showEnrol && (
        <Modal title="Enrol a student" onClose={() => setShowEnrol(false)}>
          <form onSubmit={onEnrol} noValidate>
            <Field
              label="Student"
              htmlFor="enrol-id"
              required
              hint={
                students && roster
                  ? `${students.filter((s) => !roster.some((r) => r.student_id === s.id)).length} not yet enrolled`
                  : 'Loading the student list…'
              }
            >
              <select id="enrol-id" name="studentId" required defaultValue="">
                <option value="" disabled>
                  Choose a student…
                </option>
                {(students ?? []).map((s) => (
                  <option key={s.id} value={s.id} disabled={roster?.some((r) => r.student_id === s.id)}>
                    {s.displayName} — {s.email}
                    {roster?.some((r) => r.student_id === s.id) ? ' (already enrolled)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowEnrol(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Enrol
              </button>
            </div>
          </form>
        </Modal>
      )}

      {removeTarget && (
        <ConfirmDialog
          title="Remove enrollment"
          message={`Remove ${removeTarget.display_name} from ${course.code}? They will lose access immediately.`}
          confirmLabel="Remove"
          busy={busy}
          onConfirm={() => void onRemove()}
          onCancel={() => setRemoveTarget(null)}
        />
      )}

      {editAssignment && (
        <Modal title={`Edit “${editAssignment.title}”`} onClose={() => setEditAssignment(null)} wide>
          <form onSubmit={onSaveAssignment} noValidate>
            <Field label="Title" htmlFor="ea-title" required>
              <input id="ea-title" name="title" required minLength={2} maxLength={160} defaultValue={editAssignment.title} />
            </Field>
            <Field label="Description" htmlFor="ea-desc">
              <textarea id="ea-desc" name="description" maxLength={4000} defaultValue={editAssignment.description} />
            </Field>
            <div className="form-row">
              <Field label="Due" htmlFor="ea-due" required>
                <input
                  id="ea-due"
                  name="dueAt"
                  type="datetime-local"
                  required
                  defaultValue={editAssignment.due_at.slice(0, 16).replace(' ', 'T')}
                />
              </Field>
              <Field label="Max points" htmlFor="ea-points" required>
                <input
                  id="ea-points"
                  name="maxPoints"
                  type="number"
                  min={1}
                  max={1000}
                  required
                  defaultValue={editAssignment.max_points}
                />
              </Field>
            </div>
            <div className="form-row">
              <Field label="Status" htmlFor="ea-status" hint="Publishing makes it visible to enrolled students">
                <select id="ea-status" name="status" defaultValue={editAssignment.status}>
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
              </Field>
              <Field label="Late submissions" htmlFor="ea-late">
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    id="ea-late"
                    name="allowLate"
                    type="checkbox"
                    style={{ width: 'auto' }}
                    defaultChecked={editAssignment.allow_late}
                  />{' '}
                  Allow after the deadline
                </label>
              </Field>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setEditAssignment(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleteAssignment && (
        <ConfirmDialog
          title="Delete assignment"
          message={
            deleteAssignment.submission_count > 0
              ? `“${deleteAssignment.title}” has ${deleteAssignment.submission_count} submission(s); they would be deleted with it.`
              : `Delete “${deleteAssignment.title}”? This cannot be undone.`
          }
          confirmLabel="Delete"
          busy={busy}
          onConfirm={() => void onDeleteAssignment()}
          onCancel={() => setDeleteAssignment(null)}
        />
      )}

      {showEditCourse && (
        <Modal title="Edit course" onClose={() => setShowEditCourse(false)}>
          <form onSubmit={onSaveCourse} noValidate>
            <Field label="Course code" htmlFor="ec-code" required>
              <input id="ec-code" name="code" required minLength={2} maxLength={20} defaultValue={course.code} />
            </Field>
            <Field label="Course name" htmlFor="ec-name" required>
              <input id="ec-name" name="name" required minLength={2} maxLength={120} defaultValue={course.name} />
            </Field>
            <Field label="Term" htmlFor="ec-term">
              <input id="ec-term" name="term" maxLength={60} defaultValue={course.term} />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowEditCourse(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showDeleteCourse && (
        <ConfirmDialog
          title="Delete course"
          message={
            `Delete ${course.code} — ${course.name}? Its ${course.assignment_count} assignment(s), ` +
            'all submissions and the roster are removed with it. This cannot be undone.'
          }
          confirmLabel="Delete course"
          busy={busy}
          onConfirm={() => void onDeleteCourse()}
          onCancel={() => setShowDeleteCourse(false)}
        />
      )}
    </div>
  );
}
