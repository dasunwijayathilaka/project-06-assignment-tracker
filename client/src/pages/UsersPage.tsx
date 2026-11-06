import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import type { User } from '../types';
import { Badge, ErrorBanner, Field, LoadingBlock, Modal, SuccessBanner } from '../components/ui';

function roleBadge(role: string) {
  const kind = role === 'admin' ? 'danger' : role === 'teacher' ? 'info' : 'muted';
  return <Badge kind={kind}>{role}</Badge>;
}

export default function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers(await api.get<User[]>('/api/auth/users'));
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
    setBusy(true);
    try {
      await api.post('/api/auth/users', {
        email: String(form.get('email') ?? '').trim(),
        password: String(form.get('password') ?? ''),
        displayName: String(form.get('displayName') ?? '').trim(),
        role: String(form.get('role') ?? 'student')
      });
      setShowCreate(false);
      setSuccess('User created.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onToggleActive = async (target: User) => {
    setBusy(true);
    try {
      await api.patch(`/api/auth/users/${target.id}`, { isActive: !(target.isActive ?? true) });
      setSuccess(target.isActive === false ? 'Account reactivated.' : 'Account deactivated; sessions revoked.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onRoleChange = async (target: User, role: string) => {
    setBusy(true);
    try {
      await api.patch(`/api/auth/users/${target.id}`, { role });
      setSuccess('Role updated.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!users) return <LoadingBlock label="Loading users" />;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Users</h1>
          <p className="muted">Accounts and roles for the whole installation.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          New user
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === me!.id;
                return (
                  <tr key={u.id}>
                    <td className="cell-title">
                      {u.displayName} {self && <span className="badge badge-info">you</span>}
                    </td>
                    <td>{u.email}</td>
                    <td>
                      {self ? (
                        roleBadge(u.role)
                      ) : (
                        <select
                          aria-label={`Role for ${u.displayName}`}
                          value={u.role}
                          disabled={busy}
                          style={{ width: 'auto', minWidth: 110 }}
                          onChange={(e) => void onRoleChange(u, e.target.value)}
                        >
                          <option value="student">student</option>
                          <option value="teacher">teacher</option>
                          <option value="admin">admin</option>
                        </select>
                      )}
                    </td>
                    <td>{u.isActive === false ? <Badge kind="muted">inactive</Badge> : <Badge kind="success">active</Badge>}</td>
                    <td className="row-actions">
                      {!self && (
                        <button
                          className={`btn btn-sm ${u.isActive === false ? 'btn-ghost' : 'btn-danger'}`}
                          disabled={busy}
                          onClick={() => void onToggleActive(u)}
                        >
                          {u.isActive === false ? 'Reactivate' : 'Deactivate'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <Modal title="New user" onClose={() => setShowCreate(false)}>
          <form onSubmit={onCreate} noValidate>
            <Field label="Display name" htmlFor="u-name" required>
              <input id="u-name" name="displayName" required minLength={2} maxLength={120} />
            </Field>
            <Field label="Email" htmlFor="u-email" required>
              <input id="u-email" name="email" type="email" required minLength={3} maxLength={254} />
            </Field>
            <Field label="Password" htmlFor="u-password" required hint="At least 8 characters">
              <input id="u-password" name="password" type="password" required minLength={8} maxLength={200} autoComplete="new-password" />
            </Field>
            <Field label="Role" htmlFor="u-role" required>
              <select id="u-role" name="role" defaultValue="student">
                <option value="student">student</option>
                <option value="teacher">teacher</option>
                <option value="admin">admin</option>
              </select>
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating…' : 'Create user'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
