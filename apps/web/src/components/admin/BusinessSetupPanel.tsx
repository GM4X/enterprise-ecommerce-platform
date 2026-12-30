import React, { useCallback, useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiFetch, type BusinessProfileDTO } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

export function BusinessSetupPanel() {
  const { localize } = useI18n();
  const { reloadBootstrap } = useTheme();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    nameEn: '',
    nameAr: '',
    taglineEn: '',
    taglineAr: '',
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
              <button
                type="submit"
                disabled={saving}
                className="theme-btn inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <Save className="h-4 w-4" />
                {saving ? localize('Saving...', 'جارٍ الحفظ...') : localize('Save Business Profile', 'حفظ بيانات المتجر')}
              </button>
            </div>
          </form>
        )}
      </PanelCard>
    </div>
  );
}
