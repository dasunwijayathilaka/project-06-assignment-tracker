import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import type { TeacherDashboard } from '../types';
import { EmptyState, ErrorBanner, LoadingBlock, StatCard, statusBadge } from '../components/ui';

function submittedLabel(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * Dedicated grading queue for teachers and admins: the oldest ungraded work
 * first, with a direct link into the assignment where grading happens.
 */
export default function GradingPage() {
  const [data, setData] = useState<TeacherDashboard | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<TeacherDashboard>('/api/dashboard')
      .then((d) => {
        if (!cancelled && d.role === 'teacher') setData(d);
        else if (!cancelled) setError('The grading queue is only available to teachers.');
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <ErrorBanner message={error} />;
  if (!data) return <LoadingBlock label="Loading grading queue" />;

  const t = data.totals;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Grading</h1>
          <p className="muted">Oldest waiting work first across all of your courses.</p>
        </div>
      </div>

      <div className="stats-grid">
        <StatCard label="Awaiting grade" value={t.ungraded_count} tone={t.ungraded_count > 0 ? 'warning' : 'success'} />
        <StatCard label="Graded" value={t.graded_count} tone="success" />
        <StatCard label="Late" value={t.late_count} tone={t.late_count > 0 ? 'danger' : 'default'} />
        <StatCard label="Published assignments" value={t.assignment_count} />
      </div>

      <div className="card">
        <div className="card-header">
          <h2>Queue</h2>
        </div>
        {data.gradingQueue.length === 0 ? (
          <EmptyState title="All caught up" hint="No ungraded submissions are waiting for you." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Assignment</th>
                  <th>Course</th>
                  <th>Submitted</th>
                  <th>Preview</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.gradingQueue.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-title">{row.student_name}</td>
                    <td>
                      <Link to={`/assignments/${row.assignment_id}`}>{row.assignment_title}</Link>
                      {row.is_late && (
                        <>
                          {' '}
                          <span className="badge badge-warning">late</span>
                        </>
                      )}
                    </td>
                    <td>{row.course_code}</td>
                    <td>{submittedLabel(row.submitted_at)}</td>
                    <td>
                      <span className="cell-sub">{row.content.slice(0, 90)}{row.content.length > 90 ? '…' : ''}</span>
                    </td>
                    <td className="row-actions">
                      <Link className="btn btn-primary btn-sm" to={`/assignments/${row.assignment_id}`}>
                        Grade
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2>Submission status legend</h2>
        </div>
        <p className="muted" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {statusBadge('submitted')} waiting for a grade
          {statusBadge('graded')} finished
          {statusBadge('returned')} sent back for revision
        </p>
      </div>
    </div>
  );
}
