/**
 * /admin/staff: kitchen, rider and admin accounts. Create (temporary password shown once), reset
 * password, change role, deactivate or reactivate. Never deletes. The server refuses to let an admin
 * deactivate or demote themselves, or remove the last active admin; the buttons explain the same.
 */
import { STAFF_ROLES, type AdminStaffRow, type StaffPasswordResult, type StaffRole } from '@studio-cafe/shared';
import { Copy, KeyRound, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Input } from '@/components/ui';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { shortDateTime } from '../adminText';
import { ConfirmDialog, EmptyState, ErrorBanner, errorMessage, LoadingRows, Modal, PageHeader, Panel, SelectField, tableStyles, useAsync } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';

const ROLE_LABEL: Record<StaffRole, string> = { KITCHEN: 'Kitchen', RIDER: 'Rider', ADMIN: 'Admin' };
const roleOptions = STAFF_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }));

function PasswordShown({ result, onClose }: { result: StaffPasswordResult | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal
      open={result !== null}
      title="Temporary password"
      description={result ? `For ${result.staff.fullName ?? result.staff.email}. It is shown only now: copy it and give it to them in person.` : undefined}
      onClose={onClose}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      {result && (
        <div className="space-y-3">
          <p className="rounded border border-border bg-surface px-4 py-3 text-center font-mono text-xl tracking-wider text-ink" data-testid="temporary-password">
            {result.temporaryPassword}
          </p>
          <Button
            variant="outline"
            leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void navigator.clipboard?.writeText(result.temporaryPassword).then(() => setCopied(true), () => undefined)}
          >
            {copied ? 'Copied' : 'Copy password'}
          </Button>
          <p className="text-sm text-ink-soft">They sign in with {result.staff.email} and this password.</p>
        </div>
      )}
    </Modal>
  );
}

export default function StaffPage() {
  const { user } = useAuth();
  const list = useAsync(() => adminApi.staff(), []);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ fullName: '', email: '', role: 'KITCHEN' as StaffRole });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState<StaffPasswordResult | null>(null);
  const [confirm, setConfirm] = useState<{ row: AdminStaffRow; kind: 'deactivate' | 'reset' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = list.data ?? [];
  const activeAdmins = rows.filter((r) => r.role === 'ADMIN' && r.isActive).length;

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      const result = await adminApi.createStaff({ ...form, fullName: form.fullName.trim(), email: form.email.trim() });
      setCreating(false);
      setForm({ fullName: '', email: '', role: 'KITCHEN' });
      setPassword(result);
      void list.reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function update(row: AdminStaffRow, patch: { role?: StaffRole; isActive?: boolean }) {
    setError(null);
    try {
      const next = await adminApi.updateStaff(row.id, patch);
      list.setData(rows.map((r) => (r.id === next.id ? next : r)));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'reset') setPassword(await adminApi.resetStaffPassword(confirm.row.id));
      else await update(confirm.row, { isActive: false });
      setConfirm(null);
    } catch (err) {
      setError(errorMessage(err));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Staff"
        description="Kitchen, rider and admin accounts. Accounts are deactivated, never deleted, so order history keeps who did what."
        actions={
          <Button leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />} onClick={() => setCreating(true)}>
            Add staff
          </Button>
        }
      />
      {(list.error || error) && <ErrorBanner message={(list.error || error)!} onRetry={list.error ? () => void list.reload() : undefined} />}
      <Panel>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading staff" />
        ) : rows.length === 0 ? (
          <EmptyState title="No staff yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  {['Name', 'Role', 'Last sign-in', 'Status', 'Actions'].map((h) => (
                    <th key={h} scope="col" className={tableStyles.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const self = row.id === user?.id;
                  const lastAdmin = row.role === 'ADMIN' && row.isActive && activeAdmins <= 1;
                  const locked = self || lastAdmin;
                  return (
                    <tr key={row.id}>
                      <td className={tableStyles.td}>
                        <span className="font-medium">{row.fullName ?? '—'}</span>
                        {self && <span className="ml-1 text-xs text-ink-soft">(you)</span>}
                        <span className="block text-xs text-ink-soft">{row.email ?? row.phone}</span>
                      </td>
                      <td className={tableStyles.td}>
                        <label className="sr-only" htmlFor={`role-${row.id}`}>
                          Role for {row.fullName ?? row.email}
                        </label>
                        <select
                          id={`role-${row.id}`}
                          value={row.role}
                          disabled={locked && row.role === 'ADMIN'}
                          title={locked && row.role === 'ADMIN' ? (self ? "You can't change your own role." : 'The last active admin must stay an admin.') : undefined}
                          onChange={(e) => void update(row, { role: e.target.value as StaffRole })}
                          className="min-h-[40px] rounded border border-border-strong bg-white px-2 text-sm text-ink disabled:opacity-60"
                        >
                          {roleOptions.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>{row.lastSignInAt ? shortDateTime(row.lastSignInAt) : 'Never'}</td>
                      <td className={tableStyles.td}>
                        <Badge variant={row.isActive ? 'success' : 'neutral'}>{row.isActive ? 'Active' : 'Deactivated'}</Badge>
                      </td>
                      <td className={tableStyles.td}>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" size="compact" leftIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />} onClick={() => setConfirm({ row, kind: 'reset' })}>
                            Reset password
                          </Button>
                          {row.isActive ? (
                            <Button
                              variant="outline"
                              size="compact"
                              disabled={locked}
                              title={self ? "You can't deactivate your own account." : lastAdmin ? 'The last active admin cannot be deactivated.' : undefined}
                              onClick={() => setConfirm({ row, kind: 'deactivate' })}
                            >
                              Deactivate
                            </Button>
                          ) : (
                            <Button variant="outline" size="compact" onClick={() => void update(row, { isActive: true })}>
                              Reactivate
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal
        open={creating}
        title="Add staff"
        description="They get a temporary password, shown once after you save."
        onClose={() => !busy && setCreating(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreating(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" form="staff-form" loading={busy}>
              Create account
            </Button>
          </>
        }
      >
        <form id="staff-form" onSubmit={(e) => void create(e)} className="space-y-4" noValidate>
          {formError && <ErrorBanner message={formError} />}
          <Input label="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoComplete="off" required />
          <Input label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="off" required />
          <SelectField label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole })} options={roleOptions} />
        </form>
      </Modal>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'reset' ? 'Reset password?' : 'Deactivate this account?'}
        confirmLabel={confirm?.kind === 'reset' ? 'Reset password' : 'Deactivate'}
        danger={confirm?.kind === 'deactivate'}
        busy={busy}
        onConfirm={() => void runConfirm()}
        onClose={() => setConfirm(null)}
      >
        {confirm?.kind === 'reset'
          ? `${confirm.row.fullName ?? confirm.row.email} gets a new temporary password. The old one stops working.`
          : `${confirm?.row.fullName ?? confirm?.row.email} can't sign in any more and is signed out. You can reactivate them later.`}
      </ConfirmDialog>
      <PasswordShown result={password} onClose={() => setPassword(null)} />
    </>
  );
}
