import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch, type BranchDTO } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

export function BranchManagerPanel({
  onBranchesChanged,
}: {
  onBranchesChanged?: (branches: BranchDTO[]) => void;
}) {
  const { localize } = useI18n();
  const localizeRef = useRef(localize);
  localizeRef.current = localize;
  const onBranchesChangedRef = useRef(onBranchesChanged);
  onBranchesChangedRef.current = onBranchesChanged;

  const { reloadBootstrap } = useTheme();
  const [branches, setBranches] = useState<BranchDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    code: '',
    nameEn: '',
    nameAr: '',
    governorate: '',
    district: '',
    addressEn: '',
    addressAr: '',
    phone: '',
    latitude: '',
    longitude: '',
    pickupEnabled: true,
    deliveryEnabled: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const res = await apiFetch<{ branches: BranchDTO[] }>('/api/v1/admin/branches');
      setBranches(res.branches);
      onBranchesChangedRef.current?.(res.branches);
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/admin/branches', {
        method: 'POST',
        body: {
          code: form.code.trim().toUpperCase(),
          nameEn: form.nameEn,
          nameAr: form.nameAr,
          governorate: form.governorate,
          district: form.district,
          addressEn: form.addressEn,
          addressAr: form.addressAr,
          phone: form.phone || null,
          latitude: form.latitude ? Number(form.latitude) : null,
          longitude: form.longitude ? Number(form.longitude) : null,
          pickupEnabled: form.pickupEnabled,
          deliveryEnabled: form.deliveryEnabled,
          isActive: true,
        },
      });
      setForm({
        code: '',
        nameEn: '',
        nameAr: '',
        governorate: '',
        district: '',
        addressEn: '',
        addressAr: '',
        phone: '',
        latitude: '',
        longitude: '',
        pickupEnabled: true,
        deliveryEnabled: true,
      });
      await load();
      await reloadBootstrap();
      setSuccess(localize('Branch created.', 'تم إنشاء الفرع بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const toggleActive = async (b: BranchDTO) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/branches/${b.id}`, {
        method: 'PUT',
        body: { isActive: !b.isActive },
      });
      await load();
      await reloadBootstrap();
      setSuccess(localize('Branch updated.', 'تم تحديث حالة الفرع.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/branches/${id}`, { method: 'DELETE' });
      await load();
      await reloadBootstrap();
      setSuccess(localize('Branch deleted.', 'تم حذف الفرع.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-4">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      <PanelCard title={localize('Branches', 'إدارة الفروع')}>
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}>
                  <th className="py-2 pe-3">{localize('Code', 'الرمز')}</th>
                  <th className="py-2 px-2">{localize('Name', 'الاسم')}</th>
                  <th className="py-2 px-2">{localize('Location', 'الموقع')}</th>
                  <th className="py-2 px-2">{localize('Modes', 'الخدمات')}</th>
                  <th className="py-2 px-2">{localize('Status', 'الحالة')}</th>
                  <th className="py-2 ps-2">{localize('Actions', 'إجراءات')}</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((b) => (
                  <tr key={b.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                    <td className="py-2.5 pe-3 font-mono font-semibold">{b.code}</td>
                    <td className="py-2.5 px-2">{localize(b.nameEn, b.nameAr)}</td>
                    <td className="py-2.5 px-2 text-xs">{b.governorate} / {b.district}</td>
                    <td className="py-2.5 px-2 text-xs">
                      {b.deliveryEnabled ? localize('Delivery', 'توصيل') : ''}{' '}
                      {b.pickupEnabled ? localize('+ Pickup', '+ استلام') : ''}
                    </td>
                    <td className="py-2.5 px-2">
                      <button
                        type="button"
                        onClick={() => void toggleActive(b)}
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          b.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {b.isActive ? localize('Active', 'نشط') : localize('Inactive', 'معطل')}
                      </button>
                    </td>
                    <td className="py-2.5 ps-2">
                      <button
                        type="button"
                        onClick={() => void handleDelete(b.id)}
                        className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {localize('Delete', 'حذف')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      <PanelCard title={localize('Add New Branch', 'إضافة فرع جديد')}>
        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            required
            placeholder={localize('Code (e.g. NORTH)', 'الرمز (مثلاً NORTH)')}
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            required
            placeholder={localize('Name (English)', 'الاسم (إنجليزي)')}
            value={form.nameEn}
            onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            required
            placeholder={localize('Name (Arabic)', 'الاسم (عربي)')}
            value={form.nameAr}
            onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            required
            placeholder={localize('Governorate', 'المحافظة')}
            value={form.governorate}
            onChange={(e) => setForm({ ...form, governorate: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            required
            placeholder={localize('District', 'المديرية')}
            value={form.district}
            onChange={(e) => setForm({ ...form, district: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            placeholder={localize('Phone', 'الهاتف')}
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            required
            placeholder={localize('Address (English)', 'العنوان (إنجليزي)')}
            value={form.addressEn}
            onChange={(e) => setForm({ ...form, addressEn: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            required
            placeholder={localize('Address (Arabic)', 'العنوان (عربي)')}
            value={form.addressAr}
            onChange={(e) => setForm({ ...form, addressAr: e.target.value })}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <div className="flex items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.deliveryEnabled}
                onChange={(e) => setForm({ ...form, deliveryEnabled: e.target.checked })}
              />
              {localize('Delivery', 'توصيل')}
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.pickupEnabled}
                onChange={(e) => setForm({ ...form, pickupEnabled: e.target.checked })}
              />
              {localize('Pickup', 'استلام من الفرع')}
            </label>
          </div>
          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="h-4 w-4" />
              {localize('Create Branch', 'إنشاء فرع')}
            </button>
          </div>
        </form>
      </PanelCard>
    </div>
  );
}
