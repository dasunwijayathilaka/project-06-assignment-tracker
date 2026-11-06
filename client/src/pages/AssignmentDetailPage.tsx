import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import type { Assignment, Submission } from '../types';
import {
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

export default function AssignmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isStaff = user!.role !== 'student';

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [submissions, setSubmissions] = useState<Submission[] | null>(null);
  const [mine, setMine] = useState<Submission | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const [showSubmit, setShowSubmit] = useState(false);
  const [gradeTarget, setGradeTarget] = useState<Submission | null>(null);
  const [returnTarget, setReturnTarget] = useState<Submission | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const a = await api.get<Assignment>(`/api/assignments/${id}`);
      setAssignment(a);
      if (user!.role === 'student') {
        setMine(await api.get<Submission | null>(`/api/assignments/${id}/submissions/mine`));
        setSubmissions(null);
      } else {
        setSubmissions(await api.get<Submission[]>(`/api/assignments/${id}/submissions`));
        setMine(null);
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id, user]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSubmitWork = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api.post(`/api/assignments/${id}/submissions`, {
        content: String(form.get('content') ?? '').trim(),
        url: String(form.get('url') ?? '').trim()
      });
      setShowSubmit(false);
      setSuccess(mine ? 'Resubmission saved.' : 'Work submitted.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onGrade = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!gradeTarget) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api.post(`/api/submissions/${gradeTarget.id}/grade`, {
        score: Number(form.get('score')),
        feedback: String(form.get('feedback') ?? '').trim()
      });
      setGradeTarget(null);
      setSuccess('Submission graded.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onReturn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!returnTarget) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api.post(`/api/submissions/${returnTarget.id}/return`, {
        feedback: String(form.get('feedback') ?? '').trim()
      });
      setReturnTarget(null);
      setSuccess('Submission returned for revision.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!assignment && !error) return <LoadingBlock label="Loading assignment" />;
  if (!assignment) return <ErrorBanner message={error} />;

  const isOpen = assignment.status === 'published';
  const pastDue = Date.parse(assignment.due_at) < Date.now();
  // Mirrors the server rule: a late submit is only possible when the
  // assignment allows late work, so the button never invites a guaranteed 409.
  const canSubmit = isOpen && (!pastDue || assignment.allow_late);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{assignment.title}</h1>
          <p className="muted">
            <Link to={`/courses/${assignment.course_id}`}>
              {assignment.course_code} · {assignment.course_name}
            </Link>{' '}
            · due {dueLabel(assignment.due_at)} · {assignment.max_points} points ·{' '}
            {assignment.allow_late ? 'late work allowed' : 'no late work'}
          </p>
        </div>
        <div className="table-actions">
          <Link className="btn btn-ghost" to={`/courses/${assignment.course_id}`}>
            ← Back to course
          </Link>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      <div className="stats-grid">
        <div className="stat-card tone-default">
          <span className="stat-label">Status</span>
          <span className="stat-value" style={{ fontSize: '1.1rem' }}>
            {statusBadge(assignment.status)}
          </span>
          {pastDue && <span className="stat-hint">deadline has passed</span>}
        </div>
        {isStaff ? (
          <>
            <div className="stat-card tone-info">
              <span className="stat-label">Submissions</span>
              <span className="stat-value">{assignment.submission_count}</span>
            </div>
            <div className={`stat-card ${assignment.ungraded_count > 0 ? 'tone-warning' : 'tone-success'}`}>
              <span className="stat-label">Awaiting grade</span>
              <span className="stat-value">{assignment.ungraded_count}</span>
            </div>
          </>
        ) : (
          <>
            <div className={`stat-card ${mine ? (mine.status === 'graded' ? 'tone-success' : 'tone-info') : 'tone-warning'}`}>
              <span className="stat-label">My submission</span>
              <span className="stat-value" style={{ fontSize: '1.1rem' }}>
                {mine ? statusBadge(mine.status) : <span className="badge badge-danger">not submitted</span>}
              </span>
              {mine?.is_late && <span className="stat-hint">submitted late</span>}
            </div>
            <div className="stat-card tone-info">
              <span className="stat-label">My score</span>
              <span className="stat-value">{mine?.score ?? '—'}</span>
              {mine?.score && <span className="stat-hint">out of {assignment.max_points}</span>}
            </div>
          </>
        )}
      </div>

      {assignment.description && (
        <div className="card">
          <div className="card-header">
            <h2>Description</h2>
          </div>
          <p style={{ whiteSpace: 'pre-wrap' }}>{assignment.description}</p>
        </div>
      )}

      {!isStaff && (
        <div className="card">
          <div className="card-header">
            <h2>My work</h2>
            {!isOpen ? (
              <span className="badge badge-muted">not open</span>
            ) : mine && mine.status === 'graded' ? (
              <span className="badge badge-success">graded</span>
            ) : canSubmit ? (
              <button className="btn btn-primary btn-sm" onClick={() => setShowSubmit(true)}>
                {mine ? 'Resubmit' : 'Submit work'}
              </button>
            ) : (
              <span className="badge badge-warning">deadline passed</span>
            )}
          </div>
          {!mine ? (
            <EmptyState
              title="Nothing submitted yet"
              hint={
                !isOpen
                  ? 'This assignment is not open for submissions.'
                  : pastDue && !assignment.allow_late
                    ? 'The deadline has passed and late work is not allowed for this assignment.'
                    : 'Submit your work before the deadline.'
              }
              action={
                canSubmit ? (
                  <button className="btn btn-primary" onClick={() => setShowSubmit(true)}>
                    Submit work
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              {mine.feedback && (
                <div className={`alert ${mine.status === 'returned' ? 'alert-error' : 'alert-success'}`} role="status">
                  <span>
                    <strong>Feedback from {mine.grader_name ?? 'your teacher'}:</strong> {mine.feedback}
                  </span>
                </div>
              )}
              <div className="detail-grid">
                <div className="detail-item">
                  <span className="detail-label">Submitted</span>
                  {dueLabel(mine.created_at)} {mine.is_late && <span className="badge badge-warning">late</span>}
                </div>
                <div className="detail-item">
                  <span className="detail-label">Score</span>
                  {mine.score ?? '—'} / {assignment.max_points}
                </div>
              </div>
              <p style={{ whiteSpace: 'pre-wrap' }}>{mine.content}</p>
              {mine.url && (
                <p>
                  <a href={mine.url} target="_blank" rel="noreferrer noopener">
                    {mine.url}
                  </a>
                </p>
              )}
            </>
          )}
        </div>
      )}

      {isStaff && (
        <div className="card">
          <div className="card-header">
            <h2>Submissions</h2>
          </div>
          {!submissions ? (
            <LoadingBlock label="Loading submissions" />
          ) : submissions.length === 0 ? (
            <EmptyState title="No submissions yet" hint="Nothing has been handed in for this assignment." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Submitted</th>
                    <th>Status</th>
                    <th className="num">Score</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <td className="cell-title">
                        {s.student_name}
                        <div className="cell-sub">{s.student_email}</div>
                      </td>
                      <td>
                        {dueLabel(s.created_at)} {s.is_late && <span className="badge badge-warning">late</span>}
                      </td>
                      <td>{statusBadge(s.status)}</td>
                      <td className="num">
                        {s.score ?? '—'}
                        {s.score && <span className="cell-sub"> / {assignment.max_points}</span>}
                      </td>
                      <td className="row-actions">
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={s.status === 'graded'}
                          onClick={() => setGradeTarget(s)}
                        >
                          Grade
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={s.status === 'returned'}
                          onClick={() => setReturnTarget(s)}
                        >
                          Return
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {submissions && submissions.length > 0 && (
            <details style={{ marginTop: 14 }}>
              <summary className="muted">View submitted work ({submissions.length})</summary>
              {submissions.map((s) => (
                <div key={s.id} style={{ marginTop: 12, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
                  <strong>{s.student_name}</strong>{' '}
                  <span className="muted">· {dueLabel(s.created_at)}</span>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{s.content}</p>
                  {s.url && (
                    <p>
                      <a href={s.url} target="_blank" rel="noreferrer noopener">
                        {s.url}
                      </a>
                    </p>
                  )}
                </div>
              ))}
            </details>
          )}
        </div>
      )}

      {showSubmit && (
        <Modal title={mine ? 'Resubmit work' : 'Submit work'} onClose={() => setShowSubmit(false)} wide>
          <ErrorBanner message={error} onDismiss={() => setError('')} />
          <form onSubmit={onSubmitWork} noValidate>
            {mine && (
              <p className="muted">
                Resubmitting replaces your previous content and clears any score until your teacher grades the new
                version.
              </p>
            )}
            <Field label="Your work" htmlFor="sub-content" required hint="Plain text, up to 8000 characters">
              <textarea
                id="sub-content"
                name="content"
                required
                minLength={1}
                maxLength={8000}
                defaultValue={mine?.content ?? ''}
              />
            </Field>
            <Field label="Link (optional)" htmlFor="sub-url" hint="Repository, document or demo URL">
              <input id="sub-url" name="url" type="url" maxLength={500} defaultValue={mine?.url ?? ''} />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowSubmit(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Submitting…' : mine ? 'Save resubmission' : 'Submit'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {gradeTarget && (
        <Modal title={`Grade ${gradeTarget.student_name}`} onClose={() => setGradeTarget(null)}>
          <form onSubmit={onGrade} noValidate>
            <p className="muted" style={{ whiteSpace: 'pre-wrap' }}>
              {gradeTarget.content}
            </p>
            <Field label={`Score (0–${assignment.max_points})`} htmlFor="grade-score" required>
              <input
                id="grade-score"
                name="score"
                type="number"
                min={0}
                max={Number(assignment.max_points)}
                step="0.5"
                required
                defaultValue={assignment.max_points}
              />
            </Field>
            <Field label="Feedback" htmlFor="grade-feedback" hint="Optional">
              <textarea id="grade-feedback" name="feedback" maxLength={4000} />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setGradeTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save grade'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {returnTarget && (
        <Modal title={`Return ${returnTarget.student_name}'s work`} onClose={() => setReturnTarget(null)}>
          <form onSubmit={onReturn} noValidate>
            <p className="muted">
              The score is cleared and the student may resubmit. Explain what to improve so the revision lands.
            </p>
            <Field label="Feedback to the student" htmlFor="return-feedback" required>
              <textarea id="return-feedback" name="feedback" required maxLength={4000} />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setReturnTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Returning…' : 'Return for revision'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
