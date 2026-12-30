import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Plus, Save, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from '../admin/AdminUiShared';

export interface PermissionRow {
  id: string;
  code: string;
  resource: string;
  action: string;
  description: string | null;
}

export interface RoleRow {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  description: string | null;
  isSystem: boolean;
  isBranchScoped: boolean;
  permissionCodes: string[];
  permissionIds: string[];
  userCount?: number;
}

export function PermissionBuilderPanel({
  onRolesChanged,
}: {
  onRolesChanged?: (roles: RoleRow[]) => void;
}) {
  const { localize } = useI18n();
  const localizeRef = useRef(localize);
  localizeRef.current = localize;
  const onRolesChangedRef = useRef(onRolesChanged);
  onRolesChangedRef.current = onRolesChanged;

  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const selectedRoleIdRef = useRef(selectedRoleId);
  selectedRoleIdRef.current = selectedRoleId;
  const [editCodes, setEditCodes] = useState<Set<string>>(new Set());
  const [editBranchScoped, setEditBranchScoped] = useState(false);

  const [newRole, setNewRole] = useState({
    slug: '',
    nameEn: '',
    nameAr: '',
    description: '',
    isBranchScoped: false,
  });
  const [newRolePerms, setNewRolePerms] = useState<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [pRes, rRes] = await Promise.all([
        apiFetch<{ permissions: PermissionRow[] }>('/api/v1/super-admin/permissions'),
        apiFetch<{ roles: RoleRow[] }>('/api/v1/super-admin/roles'),
      ]);
      setPermissions(pRes.permissions);
      setRoles(rRes.roles);
      onRolesChangedRef.current?.(rRes.roles);
      const current =
        rRes.roles.find((r) => r.id === selectedRoleIdRef.current) ?? rRes.roles[0];
      if (current) {
        setSelectedRoleId(current.id);
        setEditCodes(new Set(current.permissionCodes));
        setEditBranchScoped(current.isBranchScoped);
      }
    } catch (err) {
      const parsed = formatApiError(err, localizeRef.current);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const groupedPermissions = useMemo(() => {
    const groups = new Map<string, PermissionRow[]>();
    for (const p of permissions) {
      const list = groups.get(p.resource) ?? [];
      list.push(p);
      groups.set(p.resource, list);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [permissions]);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? null;

  const selectRole = (role: RoleRow) => {
    setSelectedRoleId(role.id);
    setEditCodes(new Set(role.permissionCodes));
    setEditBranchScoped(role.isBranchScoped);
  };

  const toggleEditPerm = (code: string) => {
    setEditCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const handleSaveRolePermissions = async () => {
    if (!selectedRole) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/super-admin/roles/${selectedRole.id}`, {
        method: 'PUT',
        body: {
          isBranchScoped: editBranchScoped,
          permissionCodes: Array.from(editCodes),
        },
      });
      await load();
      setSuccess(localize('Role permissions updated and enforced immediately.', 'تم تحديث صلاحيات الدور وتطبيقها فوراً.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ role: RoleRow }>('/api/v1/super-admin/roles', {
        method: 'POST',
        body: {
          slug: newRole.slug.trim().toLowerCase(),
          nameEn: newRole.nameEn,
          nameAr: newRole.nameAr,
          description: newRole.description || null,
          isBranchScoped: newRole.isBranchScoped,
          permissionCodes: Array.from(newRolePerms),
        },
      });
      setNewRole({ slug: '', nameEn: '', nameAr: '', description: '', isBranchScoped: false });
      setNewRolePerms(new Set());
      setSelectedRoleId(res.role.id);
      await load();
      setSuccess(localize('Custom role created.', 'تم إنشاء الدور المخصص بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = async (role: RoleRow) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/super-admin/roles/${role.id}`, { method: 'DELETE' });
      setSelectedRoleId('');
      await load();
      setSuccess(localize('Custom role deleted.', 'تم حذف الدور المخصص.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Roles List */}
        <PanelCard title={localize('Roles', 'الأدوار الوظيفية')}>
          {loading ? (
            <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
          ) : (
            <div className="space-y-2">
              {roles.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-sm"
                  style={{
                    borderColor: r.id === selectedRoleId ? 'var(--color-primary)' : 'var(--color-border)',
                    backgroundColor: r.id === selectedRoleId ? 'var(--color-bg)' : 'transparent',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => selectRole(r)}
                    className="flex-1 text-start"
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <span>{localize(r.nameEn, r.nameAr)}</span>
                      {r.isSystem && (
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] dark:bg-slate-700">
                          SYS
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono" style={{ color: 'var(--color-muted)' }}>
                      {r.slug} • {r.permissionCodes.length} perms
                    </div>
                  </button>
                  {!r.isSystem && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteRole(r)}
                      className="text-red-600 p-1 hover:opacity-80"
                      title={localize('Delete custom role', 'حذف الدور')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </PanelCard>

        {/* Permission Matrix Editor */}
        <div className="lg:col-span-2">
          <PanelCard
            title={
              selectedRole
                ? `${localize('Permissions for', 'صلاحيات الدور')}: ${localize(selectedRole.nameEn, selectedRole.nameAr)}`
                : localize('Permission Builder', 'منشئ الصلاحيات')
            }
            actions={
              selectedRole && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveRolePermissions()}
                  className="theme-btn inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Save className="h-3.5 w-3.5" />
                  {localize('Save Role Permissions', 'حفظ الصلاحيات')}
                </button>
              )
            }
          >
            {selectedRole && (
              <div className="space-y-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editBranchScoped}
                    onChange={(e) => setEditBranchScoped(e.target.checked)}
                  />
                  <span>{localize('Branch-scoped role (restricts access to assigned branch_id)', 'دور مقيد بالفرع')}</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pe-1">
                  {groupedPermissions.map(([resource, perms]) => (
                    <div key={resource} className="rounded-xl border p-3 space-y-1.5" style={{ borderColor: 'var(--color-border)' }}>
                      <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--color-primary)' }}>
                        {resource}
                      </div>
                      {perms.map((p) => (
                        <label key={p.id} className="flex items-start gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editCodes.has(p.code)}
                            onChange={() => toggleEditPerm(p.code)}
                            className="mt-0.5"
                          />
                          <span>
                            <span className="font-mono font-semibold">{p.code}</span>
                            {p.description && (
                              <span className="block text-[11px]" style={{ color: 'var(--color-muted)' }}>
                                {p.description}
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </PanelCard>
        </div>
      </div>

      {/* Create Custom Role */}
      <PanelCard title={localize('Create Custom Role', 'إنشاء دور مخصص جديد')}>
        <form onSubmit={handleCreateCustomRole} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              required
              placeholder="slug (e.g. promo_auditor)"
              value={newRole.slug}
              onChange={(e) => setNewRole({ ...newRole, slug: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              required
              placeholder={localize('Role Name (EN)', 'اسم الدور (إنجليزي)')}
              value={newRole.nameEn}
              onChange={(e) => setNewRole({ ...newRole, nameEn: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              required
              placeholder={localize('Role Name (AR)', 'اسم الدور (عربي)')}
              value={newRole.nameAr}
              onChange={(e) => setNewRole({ ...newRole, nameAr: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <label className="inline-flex items-center gap-2 text-xs font-medium px-2">
              <input
                type="checkbox"
                checked={newRole.isBranchScoped}
                onChange={(e) => setNewRole({ ...newRole, isBranchScoped: e.target.checked })}
              />
              <span>{localize('Branch-scoped', 'مقيد بفرع')}</span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto rounded-xl border p-3" style={{ borderColor: 'var(--color-border)' }}>
            {permissions.map((p) => (
              <label key={p.id} className="inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs cursor-pointer" style={{ borderColor: 'var(--color-border)' }}>
                <input
                  type="checkbox"
                  checked={newRolePerms.has(p.code)}
                  onChange={() => {
                    setNewRolePerms((prev) => {
                      const next = new Set(prev);
                      if (next.has(p.code)) next.delete(p.code);
                      else next.add(p.code);
                      return next;
                    });
                  }}
                />
                <KeyRound className="h-3 w-3" />
                <span className="font-mono">{p.code}</span>
              </label>
            ))}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <Plus className="h-4 w-4" />
            {localize('Create Role', 'إنشاء الدور')}
          </button>
        </form>
      </PanelCard>
    </div>
  );
}
