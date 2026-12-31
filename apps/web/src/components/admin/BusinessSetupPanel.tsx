import React, { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Save, Trash2 } from 'lucide-react';
import { apiFetch, resolveApiUrl, uploadMediaFile, type BusinessProfileDTO } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../lib/theme';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

export function BusinessSetupPanel() {
  const { localize } = useI18n();
  const { hasPermission } = useAuth();
  const canWriteBusiness = hasPermission('business:write');
  const { reloadBootstrap } = useTheme();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<'logo' | 'favicon' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    nameEn: '',
    nameAr: '',
    taglineEn: '',
    taglineAr: '',
    logoFileId: null as string | null,
    faviconFileId: null as string | null,
    defaultCurrency: 'USD',
    taxRateBps: 500,
    supportEmail: '',
    supportPhone: '',
    whatsappNumber: '',
    addressEn: '',
    addressAr: '',
    workingHoursDaily: '',
    termsEn: '',
    termsAr: '',
    returnsEn: '',
    returnsAr: '',
    privacyEn: '',
    privacyAr: '',
    setupCompleted: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const res = await apiFetch<{ businessProfile: BusinessProfileDTO }>(
        '/api/v1/admin/business-profile'
      );
      const p = res.businessProfile;
      setForm({
        nameEn: p.nameEn,
        nameAr: p.nameAr,
        taglineEn: p.taglineEn ?? '',
        taglineAr: p.taglineAr ?? '',
        logoFileId: p.logoFileId ?? null,
        faviconFileId: p.faviconFileId ?? null,
        defaultCurrency: p.defaultCurrency,
        taxRateBps: p.taxRateBps,
        supportEmail: p.supportEmail ?? '',
        supportPhone: p.supportPhone ?? '',
        whatsappNumber: p.whatsappNumber ?? '',
        addressEn: p.addressEn ?? '',
        addressAr: p.addressAr ?? '',
        workingHoursDaily: p.workingHours.sun_thu ?? p.workingHours.daily ?? '09:00-22:00',
        termsEn: p.policies.terms_en ?? '',
        termsAr: p.policies.terms_ar ?? '',
        returnsEn: p.policies.returns_en ?? '',
        returnsAr: p.policies.returns_ar ?? '',
        privacyEn: p.policies.privacy_en ?? '',
        privacyAr: p.policies.privacy_ar ?? '',
        setupCompleted: p.setupCompleted,
      });
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [localize]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleUploadBrandImage = async (field: 'logo' | 'favicon', file: File | null) => {
    if (!file) return;
    setUploadingField(field);
    setError(null);
    setSuccess(null);
    try {
      const uploaded = await uploadMediaFile(file, 'logo');
      const nextLogo = field === 'logo' ? uploaded.fileId : form.logoFileId;
      const nextFavicon = field === 'favicon' ? uploaded.fileId : form.faviconFileId;
      setForm((prev) => ({
        ...prev,
        logoFileId: nextLogo,
        faviconFileId: nextFavicon,
      }));
      await apiFetch('/api/v1/admin/business-profile', {
        method: 'PUT',
        body: {
          logoFileId: nextLogo,
          faviconFileId: nextFavicon,
        },
      });
      await reloadBootstrap();
      setSuccess(
        field === 'logo'
          ? localize('Company logo uploaded and applied to live storefront.', 'تم رفع شعار الشركة وتفعيله في الواجهة فوراً.')
          : localize('Favicon uploaded and saved.', 'تم رفع أيقونة الموقع وحفظها.')
      );
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setUploadingField(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    setIsForbidden(false);
    try {
      await apiFetch('/api/v1/admin/business-profile', {
        method: 'PUT',
        body: {
          nameEn: form.nameEn,
          nameAr: form.nameAr,
          taglineEn: form.taglineEn || null,
          taglineAr: form.taglineAr || null,
          logoFileId: form.logoFileId,
          faviconFileId: form.faviconFileId,
          defaultCurrency: form.defaultCurrency,
          taxRateBps: Number(form.taxRateBps),
          supportEmail: form.supportEmail || null,
          supportPhone: form.supportPhone || null,
          whatsappNumber: form.whatsappNumber || null,
          addressEn: form.addressEn || null,
          addressAr: form.addressAr || null,
          workingHours: { daily: form.workingHoursDaily || '09:00-22:00' },
          policies: {
            terms_en: form.termsEn,
            terms_ar: form.termsAr,
            returns_en: form.returnsEn,
            returns_ar: form.returnsAr,
            privacy_en: form.privacyEn,
            privacy_ar: form.privacyAr,
          },
          setupCompleted: form.setupCompleted,
        },
      });
      await reloadBootstrap();
      setSuccess(localize('Business identity saved and live storefront updated.', 'تم حفظ هوية المتجر وتحديث الواجهة.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />
      <PanelCard
        title={localize('Business Setup Wizard & Store Identity', 'معالج إعداد النشاط التجاري وهوية المتجر')}
        subtitle={localize(
          'Database-driven bilingual identity, contacts, tax, working hours, and store policies.',
          'إعدادات ثنائية اللغة لبيانات الشركة والضرائب وساعات العمل والسياسات.'
        )}
      >
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {/* Company Logo & Favicon Upload */}
            <div
              className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border p-4"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
            >
              <div className="flex items-center gap-4">
                <div
                  className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white p-1"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  {form.logoFileId ? (
                    <img
                      src={resolveApiUrl(`/api/v1/files/${form.logoFileId}`)}
                      alt="Company Logo"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <ImagePlus className="h-6 w-6 text-slate-400" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-bold">
                    {localize('Company Logo (Header & Footer)', 'شعار الشركة (الرأس والتذييل)')}
                  </div>
                  {canWriteBusiness && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className="theme-btn inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>
                          {uploadingField === 'logo'
                            ? localize('Uploading...', 'جارٍ الرفع...')
                            : localize('Upload Logo', 'رفع الشعار')}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          disabled={uploadingField !== null}
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            void handleUploadBrandImage('logo', file);
                          }}
                        />
                      </label>
                      {form.logoFileId && (
                        <button
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, logoFileId: null }))}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs text-red-600"
                          style={{ borderColor: 'var(--color-border)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                          {localize('Remove', 'إزالة')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div
                  className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white p-1"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  {form.faviconFileId ? (
                    <img
                      src={resolveApiUrl(`/api/v1/files/${form.faviconFileId}`)}
                      alt="Favicon"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <ImagePlus className="h-6 w-6 text-slate-400" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-bold">
                    {localize('Site Icon / Favicon', 'أيقونة الموقع (Favicon)')}
                  </div>
                  {canWriteBusiness && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className="theme-btn inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>
                          {uploadingField === 'favicon'
                            ? localize('Uploading...', 'جارٍ الرفع...')
                            : localize('Upload Icon', 'رفع الأيقونة')}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          disabled={uploadingField !== null}
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            void handleUploadBrandImage('favicon', file);
                          }}
                        />
                      </label>
                      {form.faviconFileId && (
                        <button
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, faviconFileId: null }))}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs text-red-600"
                          style={{ borderColor: 'var(--color-border)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                          {localize('Remove', 'إزالة')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Store Name (English)', 'اسم المتجر (إنجليزي)')}</span>
                <input
                  required
                  value={form.nameEn}
                  onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Store Name (Arabic)', 'اسم المتجر (عربي)')}</span>
                <input
                  required
                  value={form.nameAr}
                  onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Tagline (English)', 'الشعار النصي (إنجليزي)')}</span>
                <input
                  value={form.taglineEn}
                  onChange={(e) => setForm({ ...form, taglineEn: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Tagline (Arabic)', 'الشعار النصي (عربي)')}</span>
                <input
                  value={form.taglineAr}
                  onChange={(e) => setForm({ ...form, taglineAr: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Default Currency', 'العملة الافتراضية')}</span>
                <input
                  required
                  value={form.defaultCurrency}
                  onChange={(e) => setForm({ ...form, defaultCurrency: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Tax Rate (bps, 500 = 5%)', 'نسبة الضريبة (نقطة أساس)')}</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={form.taxRateBps}
                  onChange={(e) => setForm({ ...form, taxRateBps: Number(e.target.value) })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Support Email', 'بريد الدعم')}</span>
                <input
                  type="email"
                  value={form.supportEmail}
                  onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Support Phone', 'هاتف الدعم')}</span>
                <input
                  value={form.supportPhone}
                  onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('WhatsApp Number', 'رقم واتساب')}</span>
                <input
                  value={form.whatsappNumber}
                  onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Working Hours', 'ساعات العمل')}</span>
                <input
                  value={form.workingHoursDaily}
                  onChange={(e) => setForm({ ...form, workingHoursDaily: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Address (English)', 'العنوان (إنجليزي)')}</span>
                <input
                  value={form.addressEn}
                  onChange={(e) => setForm({ ...form, addressEn: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Address (Arabic)', 'العنوان (عربي)')}</span>
                <input
                  value={form.addressAr}
                  onChange={(e) => setForm({ ...form, addressAr: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Returns Policy (EN)', 'سياسة الاسترجاع (إنجليزي)')}</span>
                <textarea
                  rows={2}
                  value={form.returnsEn}
                  onChange={(e) => setForm({ ...form, returnsEn: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Returns Policy (AR)', 'سياسة الاسترجاع (عربي)')}</span>
                <textarea
                  rows={2}
                  value={form.returnsAr}
                  onChange={(e) => setForm({ ...form, returnsAr: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Terms & Conditions (EN)', 'الشروط والأحكام (إنجليزي)')}</span>
                <textarea
                  rows={2}
                  value={form.termsEn}
                  onChange={(e) => setForm({ ...form, termsEn: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Terms & Conditions (AR)', 'الشروط والأحكام (عربي)')}</span>
                <textarea
                  rows={2}
                  value={form.termsAr}
                  onChange={(e) => setForm({ ...form, termsAr: e.target.value })}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.setupCompleted}
                  onChange={(e) => setForm({ ...form, setupCompleted: e.target.checked })}
                />
                <span>{localize('Mark business setup wizard completed', 'تأكيد اكتمال معالج الإعداد')}</span>
              </label>
              {canWriteBusiness && (
                <button
                  type="submit"
                  disabled={saving}
                  className="theme-btn inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Save className="h-4 w-4" />
                  {saving ? localize('Saving...', 'جارٍ الحفظ...') : localize('Save Business Profile', 'حفظ بيانات المتجر')}
                </button>
              )}
            </div>
          </form>
        )}
      </PanelCard>
    </div>
  );
}
