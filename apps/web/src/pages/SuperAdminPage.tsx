import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2, KeyRound, Lock, MonitorSmartphone, Shield, Users } from 'lucide-react';
import { apiFetch, type BranchDTO } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { useI18n } from '../i18n';
import { AuditLogPanel } from '../components/super-admin/AuditLogPanel';
import { PermissionBuilderPanel, type RoleRow } from '../components/super-admin/PermissionBuilderPanel';
import { SessionsDashboardPanel } from '../components/super-admin/SessionsDashboardPanel';
import { UserGovernancePanel } from '../components/super-admin/UserGovernancePanel';

type SuperAdminTab = 'permissions' | 'users' | 'sessions' | 'audit';

export function SuperAdminPage() {
  const { user, loading, hasPermission } = useAuth();
  const { branches: bootstrapBranches } = useTheme();
  const { localize } = useI18n();
  const [activeTab, setActiveTab] = useState<SuperAdminTab>('permissions');
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [branches, setBranches] = useState<BranchDTO[]>([]);

  const hasAnyGovernancePerm =
    hasPermission('rbac:manage') ||
    hasPermission('roles:read') ||
    hasPermission('users:read') ||
    hasPermission('sessions:read') ||
    hasPermission('audit:read') ||
    hasPermission('impersonation:start');

  useEffect(() => {
    if (!user || user.mfaState !== 'verified' || !hasAnyGovernancePerm) return;
    void apiFetch<{ branches: BranchDTO[] }>('/api/v1/branches')
      .then((res) => setBranches(res.branches))
      .catch(() => setBranches(bootstrapBranches));
    void apiFetch<{ roles: RoleRow[] }>('/api/v1/super-admin/roles')
      .then((res) => setRoles(res.roles))
      .catch(() => undefined);
  }, [user, hasAnyGovernancePerm, bootstrapBranches]);

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-12 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
        {localize('Loading governance console...', 'جارٍ تحميل لوحة الإدارة العليا...')}
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="theme-card rounded-2xl border p-8 space-y-4" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <Lock className="mx-auto h-8 w-8" style={{ color: 'var(--color-primary)' }} />
          <h1 className="text-xl font-bold">{localize('Sign In Required', 'مطلوب تسجيل الدخول')}</h1>
          <Link
            to="/login"
            className="theme-btn inline-block px-5 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {localize('Sign In', 'تسجيل الدخول')}
          </Link>
        </div>
      </main>
    );
  }

  if (user.mfaState !== 'verified') {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="theme-card rounded-2xl border p-8 space-y-4" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <Lock className="mx-auto h-8 w-8 text-amber-600" />
          <h1 className="text-xl font-bold">{localize('MFA Verification Required', 'مطلوب التحقق الثنائي')}</h1>
          <Link
            to="/account"
            className="theme-btn inline-block px-5 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {localize('Verify MFA', 'التحقق الثنائي')}
          </Link>
        </div>
      </main>
    );
  }

  if (!hasAnyGovernancePerm) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div
          data-testid="super-admin-permission-denied"
          className="theme-card rounded-2xl border border-red-300 bg-red-50 p-8 space-y-3 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <Lock className="mx-auto h-8 w-8" />
          <h1 className="text-xl font-bold">{localize('Super Admin Access Denied (403)', 'تم رفض الوصول للإدارة العليا (403)')}</h1>
          <p className="text-sm">
            {localize(
              'You do not have platform governance permissions (RBAC, Sessions, Audit, or Impersonation).',
              'لا تمتلك صلاحيات حوكمة المنصة (إدارة الصلاحيات أو الجلسات أو سجل التدقيق).'
            )}
          </p>
        </div>
      </main>
    );
  }

  const allTabs: Array<{
    key: SuperAdminTab;
    labelEn: string;
    labelAr: string;
    perms: string[];
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'permissions', labelEn: 'Permission Builder & Roles', labelAr: 'منشئ الصلاحيات والأدوار', perms: ['rbac:manage', 'roles:read', 'roles:write', 'permissions:read', 'permissions:assign'], icon: KeyRound },
    { key: 'users', labelEn: 'Users, Suspension & Impersonation', labelAr: 'المستخدمون والتعليق والانتحال', perms: ['users:read', 'users:write', 'users:suspend', 'impersonation:start'], icon: Users },
    { key: 'sessions', labelEn: 'Live Sessions Dashboard', labelAr: 'إدارة الجلسات النشطة', perms: ['sessions:read', 'sessions:revoke'], icon: MonitorSmartphone },
    { key: 'audit', labelEn: 'Immutable Audit Log', labelAr: 'سجل التدقيق غير القابل للتعديل', perms: ['audit:read'], icon: FileCheck2 },
  ];

  const allowedTabs = useMemo(
    () => allTabs.filter((t) => t.perms.some((p) => hasPermission(p))),
    [hasPermission]
  );

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.some((t) => t.key === activeTab)) {
      setActiveTab(allowedTabs[0]!.key);
    }
  }, [allowedTabs, activeTab]);

  const effectiveBranches = branches.length > 0 ? branches : bootstrapBranches;

  return (
    <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold">
              {localize('Platform Super Admin Governance Console', 'لوحة حوكمة الإدارة العليا للمنصة')}
            </h1>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
              {localize(
                'Dynamic RBAC Permission Builder, Live Server-Side Session Revocation, Immutable Audit Chain & Audited Impersonation.',
                'إدارة الصلاحيات الديناميكية، إلغاء الجلسات المباشر، سجل التدقيق المتسلسل، وانتحال الهوية الموثق.'
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--color-border)' }}>
        {allowedTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              data-testid={`super-admin-tab-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className="theme-btn inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs sm:text-sm font-semibold transition"
              style={{
                borderColor: active ? 'var(--color-primary)' : 'var(--color-border)',
                backgroundColor: active ? 'var(--color-primary)' : 'var(--color-surface)',
                color: active ? '#ffffff' : 'var(--color-text)',
              }}
            >
              <Icon className="h-4 w-4" />
              <span>{localize(tab.labelEn, tab.labelAr)}</span>
            </button>
          );
        })}
      </div>

      <div>
        {activeTab === 'permissions' && (
          <PermissionBuilderPanel onRolesChanged={setRoles} />
        )}
        {activeTab === 'users' && (
          <UserGovernancePanel roles={roles} branches={effectiveBranches} />
        )}
        {activeTab === 'sessions' && <SessionsDashboardPanel />}
        {activeTab === 'audit' && <AuditLogPanel />}
      </div>
    </main>
  );
}
