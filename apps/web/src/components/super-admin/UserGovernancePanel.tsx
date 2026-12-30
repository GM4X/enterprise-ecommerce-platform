import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, UserCheck, UserPlus, UserX } from 'lucide-react';
import { apiFetch, setCsrfTokenCache, type BranchDTO } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from '../admin/AdminUiShared';
import type { RoleRow } from './PermissionBuilderPanel';

interface UserRow {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  preferredLocale: 'ar' | 'en';
  status: 'active' | 'suspended' | 'locked';
  mfaEnabled: boolean;
  branchId: string | null;
  branchCode: string | null;
  activeSessionsCount: number;
  roles: Array<{
    id: string;
    roleId: string;
    slug: string;
    nameEn: string;
    nameAr: string;
    branchId: string | null;
    branchCode: string | null;
    isBranchScoped: boolean;
  }>;
}

export function UserGovernancePanel({
  roles,
  branches,
}: {
  roles: RoleRow[];
  branches: BranchDTO[];
}) {
  const { user: currentUser, refreshMe } = useAuth();
  const { localize } = useI18n();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  // Create user form
  const [createForm, setCreateForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    roleId: '',
    branchId: '',
  });

  // Role assignment editor
  const [assignTargetUser, setAssignTargetUser] = useState<UserRow | null>(null);
  const [assignRoleId, setAssignRoleId] = useState('');
  const [assignBranchId, setAssignBranchId] = useState('');

  // Impersonation modal/panel
  const [impTargetUser, setImpTargetUser] = useState<UserRow | null>(null);
  const [impReason, setImpReason] = useState('');
  const [impTtl, setImpTtl] = useState(15);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await apiFetch<{ users: UserRow[] }>(`/api/v1/super-admin/users${qs}`);
      setUsers(res.users);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [query, localize]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/super-admin/users', {
        method: 'POST',
        body: {
          fullName: createForm.fullName,
          email: createForm.email || null,
          phone: createForm.phone || null,
          password: createForm.password,
          branchId: createForm.branchId || null,
          roles: createForm.roleId
            ? [{ role_id: createForm.roleId, branch_id: createForm.branchId || null }]
            : [],
        },
      });
      setCreateForm({ fullName: '', email: '', phone: '', password: '', roleId: '', branchId: '' });
      await load();
      setSuccess(localize('User account created.', 'تم إنشاء حساب المستخدم بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleAssignRoles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTargetUser || !assignRoleId) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/super-admin/users/${assignTargetUser.id}/roles`, {
        method: 'PUT',
        body: {
          roles: [{ role_id: assignRoleId, branch_id: assignBranchId || null }],
        },
      });
      setAssignTargetUser(null);
      await load();
      setSuccess(localize('User roles updated.', 'تم تحديث أدوار المستخدم.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleToggleSuspend = async (u: UserRow) => {
    setError(null);
    setSuccess(null);
    const suspend = u.status !== 'suspended';
    try {
      const res = await apiFetch<{ status: string; revokedSessionsCount: number }>(
        `/api/v1/super-admin/users/${u.id}/suspend`,
        {
          method: 'POST',
          body: { suspended: suspend, reason: suspend ? 'Suspended via Super Admin Console' : 'Reactivated' },
        }
      );
      await load();
      setSuccess(
        suspend
          ? `${localize('User suspended & active sessions revoked:', 'تم تعليق المستخدم وإلغاء الجلسات النشطة:')} ${res.revokedSessionsCount}`
          : localize('User reactivated.', 'تم إعادة تفعيل المستخدم.')
      );
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleStartImpersonation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impTargetUser) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ csrfToken: string }>('/api/v1/super-admin/impersonation/start', {
        method: 'POST',
        body: {
          targetUserId: impTargetUser.id,
          reason: impReason,
          ttlMinutes: impTtl,
        },
      });
      setCsrfTokenCache(res.csrfToken);
      setImpTargetUser(null);
      setImpReason('');
      await refreshMe();
      setSuccess(localize('Impersonation started. Top banner indicates active impersonation.', 'بدأ انتحال الهوية الإداري. يظهر الشريط العلوي لتنبيهك.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      {/* Users Table */}
      <PanelCard
        title={localize('User Governance, Branch Roles, Suspension & Impersonation', 'إدارة المستخدمين والأدوار والتعليق وانتحال الهوية')}
        actions={
          <input
            placeholder={localize('Search name, email, phone...', 'ابحث بالاسم أو البريد أو الهاتف...')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="rounded-lg border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
        }
      >
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}>
                  <th className="py-2 pe-3">{localize('User', 'المستخدم')}</th>
                  <th className="py-2 px-2">{localize('Roles & Branch Scope', 'الأدوار ونطاق الفرع')}</th>
                  <th className="py-2 px-2">{localize('Status / Sessions', 'الحالة / الجلسات')}</th>
                  <th className="py-2 ps-2">{localize('Actions', 'إجراءات')}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const isSuperAdmin = u.roles.some((r) => r.slug === 'super_admin');
                  return (
                    <tr key={u.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                      <td className="py-2.5 pe-3">
                        <div className="font-semibold">{u.fullName}</div>
                        <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                          {u.email ?? u.phone}
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="flex flex-wrap gap-1">
                          {u.roles.map((r) => (
                            <span
                              key={r.id}
                              className="rounded-full border px-2 py-0.5 text-xs"
                              style={{ borderColor: 'var(--color-border)' }}
                            >
                              {r.slug}
                              {r.branchCode ? ` @ ${r.branchCode}` : ''}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-xs">
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            u.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {u.status}
                        </span>
                        <span className="ms-2" style={{ color: 'var(--color-muted)' }}>
                          {u.activeSessionsCount} {localize('active', 'نشطة')}
                        </span>
                      </td>
                      <td className="py-2.5 ps-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAssignTargetUser(u);
                              setAssignRoleId(u.roles[0]?.roleId ?? roles[0]?.id ?? '');
                              setAssignBranchId(u.roles[0]?.branchId ?? '');
                            }}
                            className="theme-btn border px-2.5 py-1 text-xs font-semibold"
                            style={{ borderColor: 'var(--color-border)' }}
                          >
                            {localize('Assign Role', 'تعيين دور')}
                          </button>

                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => void handleToggleSuspend(u)}
                              className={`theme-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white ${
                                u.status === 'suspended' ? 'bg-emerald-600' : 'bg-red-600'
                              }`}
                            >
                              {u.status === 'suspended' ? (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" />
                                  {localize('Activate', 'تفعيل')}
                                </>
                              ) : (
                                <>
                                  <UserX className="h-3.5 w-3.5" />
                                  {localize('Suspend', 'تعليق')}
                                </>
                              )}
                            </button>
                          )}

                          {!isSelf && !isSuperAdmin && u.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => {
                                setImpTargetUser(u);
                                setImpReason('');
                              }}
                              className="theme-btn inline-flex items-center gap-1 bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              <ShieldAlert className="h-3.5 w-3.5" />
                              {localize('Impersonate', 'انتحال')}
                            </button>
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
      </PanelCard>

      {/* Role Assignment Modal/Card */}
      {assignTargetUser && (
        <PanelCard
          title={`${localize('Assign Role to', 'تعيين دور للمستخدم')}: ${assignTargetUser.fullName}`}
        >
          <form onSubmit={handleAssignRoles} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={assignRoleId}
              onChange={(e) => setAssignRoleId(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.slug} — {localize(r.nameEn, r.nameAr)}
                </option>
              ))}
            </select>
            <select
              value={assignBranchId}
              onChange={(e) => setAssignBranchId(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              <option value="">{localize('Global (No Branch Scope)', 'عالمي (بدون فرع محدد)')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {localize(b.nameEn, b.nameAr)}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="theme-btn px-4 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                {localize('Save Role', 'حفظ الدور')}
              </button>
              <button
                type="button"
                onClick={() => setAssignTargetUser(null)}
                className="theme-btn border px-4 py-2 text-sm"
                style={{ borderColor: 'var(--color-border)' }}
              >
                {localize('Cancel', 'إلغاء')}
              </button>
            </div>
          </form>
        </PanelCard>
      )}

      {/* Impersonation Launcher */}
      {impTargetUser && (
        <PanelCard
          title={`${localize('Start Audited Impersonation', 'بدء انتحال هوية إداري موثق')}: ${impTargetUser.fullName}`}
          subtitle={localize(
            'Nested impersonation and impersonating super_admin accounts are strictly blocked. Mandatory reason and TTL are logged in the immutable audit chain.',
            'يُمنع انتحال الحسابات العليا أو الانتحال المتداخل. يتم توثيق السبب والمدة في سجل التدقيق غير القابل للتعديل.'
          )}
        >
          <form onSubmit={handleStartImpersonation} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              required
              minLength={3}
              placeholder={localize('Mandatory audit reason...', 'سبب انتحال الهوية (إلزامي)...')}
              value={impReason}
              onChange={(e) => setImpReason(e.target.value)}
              className="sm:col-span-2 rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              type="number"
              min={5}
              max={120}
              value={impTtl}
              onChange={(e) => setImpTtl(Number(e.target.value))}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="theme-btn bg-amber-600 px-4 py-2 text-sm font-semibold text-white"
              >
                {localize('Launch', 'بدء')}
              </button>
              <button
                type="button"
                onClick={() => setImpTargetUser(null)}
                className="theme-btn border px-3 py-2 text-sm"
                style={{ borderColor: 'var(--color-border)' }}
              >
                {localize('Cancel', 'إلغاء')}
              </button>
            </div>
          </form>
        </PanelCard>
      )}

      {/* Create User */}
      <PanelCard title={localize('Create Staff / User Account', 'إنشاء حساب مستخدم أو موظف')}>
        <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            required
            placeholder={localize('Full Name', 'الاسم الكامل')}
            value={createForm.fullName}
            onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            type="email"
            placeholder={localize('Email', 'البريد الإلكتروني')}
            value={createForm.email}
            onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            placeholder={localize('Phone', 'الهاتف')}
            value={createForm.phone}
            onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            required
            type="password"
            minLength={8}
            placeholder={localize('Password (min 8 chars)', 'كلمة المرور (8 أحرف على الأقل)')}
            value={createForm.password}
            onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <select
            value={createForm.roleId}
            onChange={(e) => setCreateForm({ ...createForm, roleId: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <option value="">{localize('Select Initial Role...', 'اختر الدور المبدئي...')}</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>{r.slug} — {localize(r.nameEn, r.nameAr)}</option>
            ))}
          </select>
          <select
            value={createForm.branchId}
            onChange={(e) => setCreateForm({ ...createForm, branchId: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <option value="">{localize('No Branch Scope', 'بدون فرع')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.code} — {localize(b.nameEn, b.nameAr)}</option>
            ))}
          </select>
          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <UserPlus className="h-4 w-4" />
              {localize('Create User', 'إنشاء مستخدم')}
            </button>
          </div>
        </form>
      </PanelCard>
    </div>
  );
}
