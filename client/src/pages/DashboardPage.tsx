import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import type { Dashboard } from '../types';
import { ErrorBanner, LoadingBlock, StatCard, statusBadge } from '../components/ui';

function formatDue(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function DashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<Dashboard>('/api/dashboard')
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <ErrorBanner message={error} />;
  if (!data) return <LoadingBlock label="Loading dashboard" />;

  if (data.role === 'student') {
    const t = data.totals;
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>My dashboard</h1>
            <p className="muted">Your outstanding work and grades across every course.</p>
          </div>
        </div>
        <ErrorBanner message={error} onDismiss={() => setError('')} />
        <div className="stats-grid">
          <StatCard label="Outstanding" value={t.outstanding} tone={t.outstanding > 0 ? 'warning' : 'success'} hint={`${t.assignments} published assignments`} />
          <StatCard label="Submitted" value={t.submitted} tone="info" />
          <StatCard label="Graded" value={t.graded} tone="success" />
          <StatCard label="Returned for revision" value={t.overdue_or_returned} tone={t.overdue_or_returned > 0 ? 'danger' : 'default'} />
        </div>

        <div className="card">
          <div className="card-header">
            <h2>Due next</h2>
          </div>
          {data.upcoming.length === 0 ? (
            <p className="muted">Nothing outstanding — you are all caught up.</p>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Assignment</th>
                    <th>Course</th>
                    <th>Due</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {data.upcoming.map((row) => (
                    <tr key={row.id}>
                      <td className="cell-title">{row.title}</td>
                      <td>{row.course_code}</td>
                      <td>{formatDue(row.due_at)}</td>
                      <td>{row.submission_status ? statusBadge(row.submission_status) : <span className="badge badge-danger">not submitted</span>}</td>
                      <td className="row-actions">
                        <Link className="btn btn-ghost btn-sm" to={`/assignments/${row.id}`}>
                          {row.submission_status ? 'Open' : 'Submit'}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <h2>Grades by course</h2>
            </div>
            {data.courses.length === 0 ? (
              <p className="muted">You are not enrolled in any course yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th className="num">Assignments</th>
                      <th className="num">Submitted</th>
                      <th className="num">Average</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.courses.map((c) => (
                      <tr key={c.course_id}>
                        <td>
                          <Link to={`/courses/${c.course_id}`}>{c.code}</Link>
                          <div className="cell-sub">{c.course_name}</div>
                        </td>
                        <td className="num">{c.assignment_count}</td>
                        <td className="num">{c.submitted_count}</td>
                        <td className="num">{c.average_percent === null ? '—' : `${c.average_percent}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h2>Recent activity</h2>
            </div>
            {data.recent.length === 0 ? (
              <p className="muted">No submissions yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Assignment</th>
                      <th>Status</th>
                      <th className="num">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.assignment_title}
                          <div className="cell-sub">{r.course_code}</div>
                        </td>
                        <td>
                          {statusBadge(r.status)}{' '}
                          {r.is_late && <span className="badge badge-warning">late</span>}
                        </td>
                        <td className="num">{r.score ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (data.role === 'teacher') {
    const t = data.totals;
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>Teaching dashboard</h1>
            <p className="muted">Your courses, grading workload and submission health.</p>
          </div>
        </div>
        <div className="stats-grid">
          <StatCard label="Courses" value={t.course_count} />
          <StatCard label="Students" value={t.student_count} />
          <StatCard label="Published assignments" value={t.assignment_count} />
          <StatCard label="Awaiting grading" value={t.ungraded_count} tone={t.ungraded_count > 0 ? 'warning' : 'success'} />
          <StatCard label="Graded" value={t.graded_count} tone="success" />
          <StatCard label="Late submissions" value={t.late_count} tone={t.late_count > 0 ? 'danger' : 'default'} />
        </div>

        <div className="card">
          <div className="card-header">
            <h2>Grading queue</h2>
            <Link className="btn btn-ghost btn-sm" to="/grading">
              Open grading view
            </Link>
          </div>
          {data.gradingQueue.length === 0 ? (
            <p className="muted">Nothing waiting for a grade.</p>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Assignment</th>
                    <th>Course</th>
                    <th>Submitted</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {data.gradingQueue.map((row) => (
                    <tr key={row.id}>
                      <td className="cell-title">{row.student_name}</td>
                      <td>
                        {row.assignment_title}
                        {row.is_late && (
                          <>
                            {' '}
                            <span className="badge badge-warning">late</span>
                          </>
                        )}
                      </td>
                      <td>{row.course_code}</td>
                      <td>{formatDue(row.submitted_at)}</td>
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
            <h2>My courses</h2>
          </div>
          {data.courses.length === 0 ? (
            <p className="muted">You have not created a course yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th className="num">Students</th>
                    <th className="num">Assignments</th>
                    <th className="num">Ungraded</th>
                    <th className="num">Average</th>
                  </tr>
                </thead>
                <tbody>
                  {data.courses.map((c) => (
                    <tr key={c.course_id}>
                      <td>
                        <Link to={`/courses/${c.course_id}`}>{c.code}</Link>
                        <div className="cell-sub">{c.course_name}</div>
                      </td>
                      <td className="num">{c.student_count}</td>
                      <td className="num">{c.assignment_count}</td>
                      <td className="num">{c.ungraded_count}</td>
                      <td className="num">{c.average_percent === null ? '—' : `${c.average_percent}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // admin rollup
  const t = data.totals;
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Administration dashboard</h1>
          <p className="muted">Institution-wide rollup of users, courses and submissions.</p>
        </div>
      </div>
      <div className="stats-grid">
        <StatCard label="Students" value={t.student_count} />
        <StatCard label="Teachers" value={t.teacher_count} />
        <StatCard label="Courses" value={t.course_count} />
        <StatCard label="Assignments" value={`${t.published_count}/${t.assignment_count}`} hint="published of total" />
        <StatCard label="Submissions" value={t.submission_count} />
        <StatCard label="Awaiting grading" value={t.ungraded_count} tone={t.ungraded_count > 0 ? 'warning' : 'success'} />
        <StatCard label="Late" value={t.late_count} tone={t.late_count > 0 ? 'danger' : 'default'} />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2>All courses</h2>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Course</th>
                  <th>Teacher</th>
                  <th className="num">Students</th>
                  <th className="num">Ungraded</th>
                </tr>
              </thead>
              <tbody>
                {data.courses.map((c) => (
                  <tr key={c.course_id}>
                    <td>
                      <Link to={`/courses/${c.course_id}`}>{c.code}</Link>
                      <div className="cell-sub">{c.course_name}</div>
                    </td>
                    <td>{c.teacher_name}</td>
                    <td className="num">{c.student_count}</td>
                    <td className="num">{c.ungraded_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2>Latest submissions</h2>
          </div>
          {data.recent.length === 0 ? (
            <p className="muted">No submissions yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Assignment</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id}>
                      <td>{r.student_name}</td>
                      <td>
                        {r.assignment_title}
                        <div className="cell-sub">{r.course_code}</div>
                      </td>
                      <td>
                        {statusBadge(r.status)} {r.is_late && <span className="badge badge-warning">late</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
