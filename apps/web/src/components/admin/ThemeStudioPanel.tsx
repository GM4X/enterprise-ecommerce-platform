import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  History,
  ImagePlus,
  Palette,
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  apiFetch,
  resolveApiUrl,
  uploadMediaFile,
  type BannerDTO,
  type ThemePalette,
  type ThemeTokens,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../lib/theme';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

interface ThemeVersion {
  id: string;
  versionNumber: number;
  templateKey: 'modern' | 'classic' | 'minimal' | 'editorial';
  mode: 'light' | 'dark' | 'system';
  note: string | null;
  createdAt: string;
}

interface ThemeConfig {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  draftTemplateKey: 'modern' | 'classic' | 'minimal' | 'editorial';
  draftMode: 'light' | 'dark' | 'system';
  draftTokens: ThemeTokens;
  publishedTemplateKey: string | null;
  publishedMode: string | null;
  isActiveLive: boolean;
  publishedVersionId: string | null;
  versions?: ThemeVersion[];
}

const ALL_HOMEPAGE_SECTIONS = [
  'hero',
  'promo_strip',
  'categories',
  'featured_products',
  'mid_banner',
  'new_arrivals',
  'policies',
] as const;

const SECTION_LABELS: Record<string, { en: string; ar: string }> = {
  hero: { en: 'Hero Welcome Banner', ar: 'البانر الترحيبي الرئيسي' },
  promo_strip: { en: 'Promotional Strip', ar: 'الشريط الترويجي' },
  categories: { en: 'Categories Grid', ar: 'شبكة الأقسام' },
  featured_products: { en: 'Featured Products', ar: 'المنتجات المميزة' },
  mid_banner: { en: 'Mid-Page Campaign Banner', ar: 'بانر الحملة الأوسط' },
  new_arrivals: { en: 'Catalog & New Arrivals', ar: 'الكتالوج وأحدث المنتجات' },
  policies: { en: 'Store Policies & Working Hours', ar: 'سياسات المتجر وساعات العمل' },
};

const COLOR_LABELS: Record<keyof ThemePalette, { en: string; ar: string }> = {
  primary: { en: 'Primary', ar: 'اللون الرئيسي' },
  secondary: { en: 'Secondary', ar: 'اللون الثانوي' },
  accent: { en: 'Accent', ar: 'لون التمييز' },
  background: { en: 'Background', ar: 'الخلفية' },
  surface: { en: 'Surface / Cards', ar: 'البطاقات والأسطح' },
  text: { en: 'Main Text', ar: 'لون النص' },
  muted: { en: 'Muted Text', ar: 'النص الثانوي' },
  border: { en: 'Borders', ar: 'الحدود' },
};

const PALETTE_PRESETS: Array<{
  key: string;
  labelEn: string;
  labelAr: string;
  colors: Partial<ThemePalette>;
}> = [
  {
    key: 'miftah',
    labelEn: 'Miftah Navy & Gold',
    labelAr: 'هوية مفتاح وإخوانه (كحلي وذهبي)',
    colors: {
      primary: '#0c3b5e',
      secondary: '#1e293b',
      accent: '#c89b3c',
      background: '#f8fafc',
      surface: '#ffffff',
      text: '#0f172a',
      muted: '#64748b',
      border: '#e2e8f0',
    },
  },
  {
    key: 'emerald',
    labelEn: 'Modern Emerald',
    labelAr: 'زمردي عصري',
    colors: {
      primary: '#0f766e',
      secondary: '#1e293b',
      accent: '#d97706',
      background: '#f8fafc',
      surface: '#ffffff',
      text: '#0f172a',
      muted: '#64748b',
      border: '#e2e8f0',
    },
  },
  {
    key: 'royal',
    labelEn: 'Royal Blue',
    labelAr: 'أزرق ملكي',
    colors: {
      primary: '#1d4ed8',
      secondary: '#0f172a',
      accent: '#f59e0b',
      background: '#f8fafc',
      surface: '#ffffff',
      text: '#0f172a',
      muted: '#64748b',
      border: '#e2e8f0',
    },
  },
  {
    key: 'luxury',
    labelEn: 'Minimal Charcoal',
    labelAr: 'أسود فاخر',
    colors: {
      primary: '#18181b',
      secondary: '#3f3f46',
      accent: '#059669',
      background: '#fafafa',
      surface: '#ffffff',
      text: '#18181b',
      muted: '#71717a',
      border: '#e4e4e7',
    },
  },
];

export function ThemeStudioPanel() {
  const { localize } = useI18n();
  const { hasPermission } = useAuth();
  const canReadThemes = hasPermission('themes:read');
  const canReadBanners = hasPermission('banners:read');
  const canWriteTheme = hasPermission('themes:write');
  const canPublishTheme = hasPermission('themes:publish');
  const canWriteBanners = hasPermission('banners:write');

  const localizeRef = useRef(localize);
  localizeRef.current = localize;
  const { reloadBootstrap } = useTheme();
  const [themes, setThemes] = useState<ThemeConfig[]>([]);
  const [banners, setBanners] = useState<BannerDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const [draft, setDraft] = useState<{
    nameEn: string;
    nameAr: string;
    draftTemplateKey: 'modern' | 'classic' | 'minimal' | 'editorial';
    draftMode: 'light' | 'dark' | 'system';
    draftTokens: ThemeTokens;
  } | null>(null);

  const [publishNote, setPublishNote] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [bannerForm, setBannerForm] = useState({
    titleEn: '',
    titleAr: '',
    subtitleEn: '',
    subtitleAr: '',
    ctaTextEn: '',
    ctaTextAr: '',
    ctaUrl: '#featured-products',
    imageFileId: null as string | null,
    placement: 'hero' as 'hero' | 'mid' | 'promo_strip',
    sortOrder: 1,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [themesRes, bannersRes] = await Promise.all([
        canReadThemes
          ? apiFetch<{ themes: ThemeConfig[] }>('/api/v1/admin/themes')
          : Promise.resolve({ themes: [] as ThemeConfig[] }),
        canReadBanners
          ? apiFetch<{ banners: BannerDTO[] }>('/api/v1/admin/banners')
          : Promise.resolve({ banners: [] as BannerDTO[] }),
      ]);
      setThemes(themesRes.themes);
      setBanners(bannersRes.banners);
      const target =
        themesRes.themes.find((t) => t.id === selectedIdRef.current) ??
        themesRes.themes.find((t) => t.isActiveLive) ??
        themesRes.themes[0];
      if (target) {
        setSelectedId(target.id);
        setDraft({
          nameEn: target.nameEn,
          nameAr: target.nameAr,
          draftTemplateKey: target.draftTemplateKey,
          draftMode: target.draftMode,
          draftTokens: structuredClone(target.draftTokens),
        });
      }
    } catch (err) {
      const parsed = formatApiError(err, localizeRef.current);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [canReadThemes, canReadBanners]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedTheme = themes.find((t) => t.id === selectedId) ?? null;

  const selectTheme = (t: ThemeConfig) => {
    setSelectedId(t.id);
    setPreviewUrl(null);
    setDraft({
      nameEn: t.nameEn,
      nameAr: t.nameAr,
      draftTemplateKey: t.draftTemplateKey,
      draftMode: t.draftMode,
      draftTokens: structuredClone(t.draftTokens),
    });
  };

  const persistDraftIfAllowed = async (): Promise<void> => {
    if (!selectedTheme || !draft || !canWriteTheme) return;
    await apiFetch(`/api/v1/admin/themes/${selectedTheme.id}`, {
      method: 'PUT',
      body: draft,
    });
  };

  const handleSaveDraft = async () => {
    if (!selectedTheme || !draft) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await persistDraftIfAllowed();
      await load();
      setSuccess(
        localize(
          'Theme draft saved (live storefront unchanged until published).',
          'تم حفظ مسودة القالب دون التأثير على المتجر المنشور.'
        )
      );
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async () => {
    if (!selectedTheme) return;
    setError(null);
    try {
      await persistDraftIfAllowed();
      const res = await apiFetch<{ themeId: string; previewToken: string }>(
        `/api/v1/admin/themes/${selectedTheme.id}/preview-token`,
        { method: 'POST', body: {} }
      );
      const url = `/?previewThemeId=${encodeURIComponent(res.themeId)}&previewToken=${encodeURIComponent(res.previewToken)}`;
      setPreviewUrl(url);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handlePublish = async () => {
    if (!selectedTheme) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      // Always save current unsaved draft edits before publishing so WYSIWYG matches live
      await persistDraftIfAllowed();
      await apiFetch(`/api/v1/admin/themes/${selectedTheme.id}/publish`, {
        method: 'POST',
        body: { note: publishNote || undefined },
      });
      setPublishNote('');
      await load();
      await reloadBootstrap();
      setSuccess(localize('Theme saved and published live!', 'تم حفظ التعديلات ونشر القالب مباشرة على المتجر!'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (versionId: string) => {
    if (!selectedTheme) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/themes/${selectedTheme.id}/rollback`, {
        method: 'POST',
        body: { version_id: versionId },
      });
      await load();
      await reloadBootstrap();
      setSuccess(localize('Theme rolled back to selected version.', 'تم التراجع إلى النسخة المحددة بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setSaving(false);
    }
  };

  const moveSection = (idx: number, dirDelta: -1 | 1) => {
    if (!draft) return;
    const order = [...draft.draftTokens.sectionOrder];
    const targetIdx = idx + dirDelta;
    if (targetIdx < 0 || targetIdx >= order.length) return;
    const tmp = order[idx]!;
    order[idx] = order[targetIdx]!;
    order[targetIdx] = tmp;
    setDraft({
      ...draft,
      draftTokens: { ...draft.draftTokens, sectionOrder: order },
    });
  };

  const toggleSectionVisibility = (sec: string) => {
    if (!draft) return;
    const order = [...draft.draftTokens.sectionOrder];
    const exists = order.includes(sec);
    const nextOrder = exists ? order.filter((s) => s !== sec) : [...order, sec];
    setDraft({
      ...draft,
      draftTokens: { ...draft.draftTokens, sectionOrder: nextOrder },
    });
  };

  const handleUploadBannerImage = async (
    target: 'new' | string,
    file: File | null
  ) => {
    if (!file) return;
    setUploadingKey(target);
    setError(null);
    setSuccess(null);
    try {
      const uploaded = await uploadMediaFile(file, 'banner');
      if (target === 'new') {
        setBannerForm((prev) => ({ ...prev, imageFileId: uploaded.fileId }));
      } else {
        await apiFetch(`/api/v1/admin/banners/${target}`, {
          method: 'PUT',
          body: { imageFileId: uploaded.fileId },
        });
        await load();
        await reloadBootstrap();
        setSuccess(localize('Banner image uploaded and updated.', 'تم رفع صورة البنر وتحديثها.'));
      }
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setUploadingKey(null);
    }
  };

  const handleToggleBannerActive = async (b: BannerDTO) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/admin/banners/${b.id}`, {
        method: 'PUT',
        body: { isActive: !b.isActive },
      });
      await load();
      await reloadBootstrap();
      setSuccess(localize('Banner visibility updated.', 'تم تحديث حالة ظهور البنر.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleCreateBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/admin/banners', {
        method: 'POST',
        body: {
          ...bannerForm,
          subtitleEn: bannerForm.subtitleEn || null,
          subtitleAr: bannerForm.subtitleAr || null,
          ctaTextEn: bannerForm.ctaTextEn || null,
          ctaTextAr: bannerForm.ctaTextAr || null,
          ctaUrl: bannerForm.ctaUrl || null,
          imageFileId: bannerForm.imageFileId,
          isActive: true,
        },
      });
      setBannerForm({
        titleEn: '',
        titleAr: '',
        subtitleEn: '',
        subtitleAr: '',
        ctaTextEn: '',
        ctaTextAr: '',
        ctaUrl: '#featured-products',
        imageFileId: null,
        placement: 'hero',
        sortOrder: 1,
      });
      await load();
      await reloadBootstrap();
      setSuccess(localize('Banner created.', 'تم إنشاء البنر بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleDeleteBanner = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/admin/banners/${id}`, { method: 'DELETE' });
      await load();
      await reloadBootstrap();
      setSuccess(localize('Banner deleted.', 'تم حذف البنر.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const hiddenSections = draft
    ? ALL_HOMEPAGE_SECTIONS.filter((s) => !draft.draftTokens.sectionOrder.includes(s))
    : [];

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      {canReadThemes && (
        <PanelCard
          title={localize('Theme Studio (Draft, Preview, Publish & Rollback)', 'استوديو القوالب (مسودة، معاينة، نشر، وتراجع)')}
        actions={
          selectedTheme && (
            <div className="flex flex-wrap items-center gap-2">
              {canWriteTheme && (
                <button
                  type="button"
                  onClick={() => void handleSaveDraft()}
                  disabled={saving}
                  className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <Save className="h-3.5 w-3.5" />
                  {localize('Save Draft', 'حفظ المسودة')}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handlePreview()}
                className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <Eye className="h-3.5 w-3.5" />
                {localize('Live Preview', 'معاينة المسودة')}
              </button>
              {canPublishTheme && (
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={saving}
                  className="theme-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Rocket className="h-3.5 w-3.5" />
                  {localize('Publish Live', 'نشر مباشر')}
                </button>
              )}
            </div>
          )
        }
      >
        {loading || !draft || !selectedTheme ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading themes...', 'جارٍ تحميل القوالب...')}</p>
        ) : (
          <div className="space-y-5">
            {/* Theme Preset Selector */}
            <div className="flex flex-wrap items-center gap-2">
              {themes.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTheme(t)}
                  className="theme-btn inline-flex items-center gap-2 border px-3 py-2 text-xs font-semibold"
                  style={{
                    borderColor: t.id === selectedTheme.id ? 'var(--color-primary)' : 'var(--color-border)',
                    backgroundColor: t.id === selectedTheme.id ? 'var(--color-bg)' : 'transparent',
                  }}
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span>{localize(t.nameEn, t.nameAr)}</span>
                  {t.isActiveLive && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] text-emerald-800">
                      {localize('LIVE', 'منشور')}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {previewUrl && (
              <div className="rounded-lg border p-2.5 text-xs" style={{ borderColor: 'var(--color-border)' }}>
                {localize('Preview link:', 'رابط المعاينة:')}{' '}
                <a href={previewUrl} target="_blank" rel="noreferrer" className="underline font-mono">
                  {previewUrl}
                </a>
              </div>
            )}

            {/* Template, Mode, Layouts & Fonts */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Template Preset', 'القالب')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTemplateKey}
                  onChange={(e) => setDraft({ ...draft, draftTemplateKey: e.target.value as ThemeConfig['draftTemplateKey'] })}
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="modern">{localize('Modern', 'عصري (Modern)')}</option>
                  <option value="classic">{localize('Classic', 'كلاسيكي (Classic)')}</option>
                  <option value="minimal">{localize('Minimal', 'بسيط (Minimal)')}</option>
                  <option value="editorial">{localize('Editorial', 'تحريري فاخر (Editorial)')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Color Mode', 'وضع الألوان')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftMode}
                  onChange={(e) => setDraft({ ...draft, draftMode: e.target.value as ThemeConfig['draftMode'] })}
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="light">{localize('Light', 'فاتح')}</option>
                  <option value="dark">{localize('Dark', 'داكن')}</option>
                  <option value="system">{localize('System', 'تلقائي حسب الجهاز')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Button Style', 'شكل الأزرار')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.buttonStyle}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: { ...draft.draftTokens, buttonStyle: e.target.value as ThemeTokens['buttonStyle'] },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="rounded">{localize('Rounded', 'حواف دائرية متوسطة')}</option>
                  <option value="pill">{localize('Pill', 'بيضاوي بالكامل')}</option>
                  <option value="sharp">{localize('Sharp', 'حواف حادة')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Card Style', 'نمط البطاقات')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.cardStyle}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: { ...draft.draftTokens, cardStyle: e.target.value as ThemeTokens['cardStyle'] },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="elevated">{localize('Elevated', 'بارزة بظل خفيف')}</option>
                  <option value="bordered">{localize('Bordered', 'محددة بإطار')}</option>
                  <option value="flat">{localize('Flat', 'مسطحة بدون ظل')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Header Layout', 'تخطيط الرأس')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.headerLayout}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: { ...draft.draftTokens, headerLayout: e.target.value as ThemeTokens['headerLayout'] },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="classic">{localize('Classic', 'كلاسيكي')}</option>
                  <option value="centered">{localize('Centered', 'شعار بالوسط')}</option>
                  <option value="compact">{localize('Compact', 'مضغوط')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Footer Layout', 'تخطيط التذييل')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.footerLayout}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: { ...draft.draftTokens, footerLayout: e.target.value as ThemeTokens['footerLayout'] },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="multi_column">{localize('Multi-Column', 'متعدد الأعمدة')}</option>
                  <option value="minimal">{localize('Minimal', 'بسيط ومختصر')}</option>
                  <option value="centered">{localize('Centered', 'متمركز بالوسط')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Product Layout', 'تخطيط صفحة المنتج')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.productLayout}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: { ...draft.draftTokens, productLayout: e.target.value as ThemeTokens['productLayout'] },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="gallery_left">{localize('Gallery Side', 'الصورة بجانب التفاصيل')}</option>
                  <option value="gallery_top">{localize('Gallery Top', 'الصورة بالأعلى')}</option>
                  <option value="compact">{localize('Compact', 'مضغوط')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Checkout Layout', 'تخطيط الدفع')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.checkoutLayout}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: { ...draft.draftTokens, checkoutLayout: e.target.value as ThemeTokens['checkoutLayout'] },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="stepped">{localize('Stepped', 'خطوات متدرجة')}</option>
                  <option value="two_column">{localize('Two-Column', 'عمودين متجاورين')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Arabic Font', 'الخط العربي')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.fonts.arabicBody}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: {
                        ...draft.draftTokens,
                        fonts: { ...draft.draftTokens.fonts, arabicBody: e.target.value },
                      },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="Cairo, Tahoma, Arial, sans-serif">Cairo</option>
                  <option value="Tajawal, Cairo, Arial, sans-serif">Tajawal</option>
                  <option value="'IBM Plex Sans Arabic', Cairo, sans-serif">IBM Plex Sans Arabic</option>
                  <option value="Almarai, Cairo, sans-serif">Almarai</option>
                  <option value="Tahoma, Arial, sans-serif">Tahoma</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('English / Heading Font', 'الخط الإنجليزي والعناوين')}</span>
                <select
                  disabled={!canWriteTheme}
                  value={draft.draftTokens.fonts.heading}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      draftTokens: {
                        ...draft.draftTokens,
                        fonts: {
                          ...draft.draftTokens.fonts,
                          heading: e.target.value,
                          body: e.target.value,
                        },
                      },
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="Inter, Cairo, Tahoma, sans-serif">Inter + Cairo</option>
                  <option value="'Plus Jakarta Sans', Cairo, sans-serif">Plus Jakarta Sans</option>
                  <option value="Georgia, Cairo, serif">Georgia Editorial</option>
                  <option value="system-ui, sans-serif">System UI</option>
                </select>
              </label>
            </div>

            {/* Color Presets + Palette + Live Mini Preview */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-muted)' }}>
                  {localize('Brand & Surface Palette', 'لوحة الألوان وتنسيق الهوية')}
                </h3>
                {canWriteTheme && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {PALETTE_PRESETS.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            draftTokens: {
                              ...draft.draftTokens,
                              colors: { ...draft.draftTokens.colors, ...preset.colors },
                            },
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold hover:opacity-85"
                        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: preset.colors.primary }}
                        />
                        <span>{localize(preset.labelEn, preset.labelAr)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(['primary', 'secondary', 'accent', 'background', 'surface', 'text', 'muted', 'border'] as const).map(
                  (key) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{ borderColor: 'var(--color-border)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {localize(COLOR_LABELS[key].en, COLOR_LABELS[key].ar)}
                        </div>
                        <div className="font-mono text-[10px]" style={{ color: 'var(--color-muted)' }}>
                          {draft.draftTokens.colors[key]}
                        </div>
                      </div>
                      <input
                        type="color"
                        disabled={!canWriteTheme}
                        value={draft.draftTokens.colors[key]}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            draftTokens: {
                              ...draft.draftTokens,
                              colors: { ...draft.draftTokens.colors, [key]: e.target.value },
                            },
                          })
                        }
                        className="h-7 w-10 shrink-0 cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                  )
                )}
              </div>

              {/* Live Mini Preview Box */}
              <div
                className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3"
                style={{
                  backgroundColor: draft.draftTokens.colors.background,
                  borderColor: draft.draftTokens.colors.border,
                  color: draft.draftTokens.colors.text,
                  fontFamily: localize(draft.draftTokens.fonts.body, draft.draftTokens.fonts.arabicBody),
                }}
              >
                <div
                  className="rounded-lg border px-4 py-2.5 space-y-1"
                  style={{
                    backgroundColor: draft.draftTokens.colors.surface,
                    borderColor: draft.draftTokens.colors.border,
                    boxShadow:
                      draft.draftTokens.cardStyle === 'elevated'
                        ? '0 4px 12px rgba(0,0,0,0.08)'
                        : 'none',
                  }}
                >
                  <div className="text-xs font-bold">
                    {localize('Live Draft Preview Card', 'معاينة فورية لشكل البطاقة والألوان')}
                  </div>
                  <div className="text-[11px]" style={{ color: draft.draftTokens.colors.muted }}>
                    {localize('Primary, Accent, Card & Button styles update instantly.', 'تتحدث الألوان والأزرار والبطاقات والخط هنا فوراً.')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className="px-4 py-1.5 text-xs font-semibold text-white"
                    style={{
                      backgroundColor: draft.draftTokens.colors.primary,
                      borderRadius:
                        draft.draftTokens.buttonStyle === 'pill'
                          ? '9999px'
                          : draft.draftTokens.buttonStyle === 'sharp'
                            ? '0.125rem'
                            : '0.5rem',
                    }}
                  >
                    {localize('Primary Button', 'زر رئيسي')}
                  </span>
                  <span
                    className="px-3 py-1.5 text-xs font-semibold text-white"
                    style={{
                      backgroundColor: draft.draftTokens.colors.accent,
                      borderRadius:
                        draft.draftTokens.buttonStyle === 'pill'
                          ? '9999px'
                          : draft.draftTokens.buttonStyle === 'sharp'
                            ? '0.125rem'
                            : '0.5rem',
                    }}
                  >
                    {localize('Accent', 'تمييز')}
                  </span>
                </div>
              </div>
            </div>

            {/* Homepage Section Order + Show/Hide + Publish Note */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border p-3 space-y-2.5" style={{ borderColor: 'var(--color-border)' }}>
                <div className="text-xs font-semibold">
                  {localize('Homepage Sections (Order & Visibility)', 'أقسام الصفحة الرئيسية (الترتيب والإظهار والإخفاء)')}
                </div>
                <div className="space-y-1.5">
                  {draft.draftTokens.sectionOrder.map((sec, idx) => {
                    const meta = SECTION_LABELS[sec];
                    return (
                      <div
                        key={sec}
                        className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs"
                        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                      >
                        <span>
                          <strong>{idx + 1}.</strong>{' '}
                          {meta ? localize(meta.en, meta.ar) : sec}
                        </span>
                        {canWriteTheme && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveSection(idx, -1)}
                              disabled={idx === 0}
                              title={localize('Move up', 'لأعلى')}
                              className="rounded border p-1 disabled:opacity-30"
                              style={{ borderColor: 'var(--color-border)' }}
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSection(idx, 1)}
                              disabled={idx === draft.draftTokens.sectionOrder.length - 1}
                              title={localize('Move down', 'لأسفل')}
                              className="rounded border p-1 disabled:opacity-30"
                              style={{ borderColor: 'var(--color-border)' }}
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSectionVisibility(sec)}
                              title={localize('Hide section', 'إخفاء القسم')}
                              className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] text-amber-700"
                              style={{ borderColor: 'var(--color-border)' }}
                            >
                              <EyeOff className="h-3 w-3" />
                              {localize('Hide', 'إخفاء')}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {hiddenSections.length > 0 && (
                  <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--color-border)' }}>
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--color-muted)' }}>
                      {localize('Hidden Sections (click Show to restore):', 'أقسام مخفية (اضغط إظهار لإعادتها):')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {hiddenSections.map((sec) => {
                        const meta = SECTION_LABELS[sec];
                        return (
                          <button
                            key={sec}
                            type="button"
                            disabled={!canWriteTheme}
                            onClick={() => toggleSectionVisibility(sec)}
                            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                          >
                            <Eye className="h-3 w-3" />
                            <span>{meta ? localize(meta.en, meta.ar) : sec}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border p-3 space-y-3" style={{ borderColor: 'var(--color-border)' }}>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <History className="h-3.5 w-3.5" />
                  {localize('Publish Note & Version Rollback', 'ملاحظة النشر وسجل الإصدارات')}
                </div>
                <input
                  placeholder={localize('Optional release note before publishing...', 'ملاحظة اختيارية عند النشر...')}
                  value={publishNote}
                  onChange={(e) => setPublishNote(e.target.value)}
                  className="w-full rounded-lg border px-3 py-1.5 text-xs"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <div className="max-h-56 overflow-y-auto space-y-1.5">
                  {(selectedTheme.versions ?? []).length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                      {localize('No published versions yet for this preset.', 'لا توجد نسخ منشورة لهذا القالب بعد.')}
                    </p>
                  ) : (
                    (selectedTheme.versions ?? []).map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs"
                        style={{ borderColor: 'var(--color-border)' }}
                      >
                        <div>
                          <div className="font-semibold">
                            v{v.versionNumber} ({v.templateKey} / {v.mode})
                          </div>
                          <div style={{ color: 'var(--color-muted)' }}>
                            {v.note ?? ''} — {v.createdAt.slice(0, 10)}
                          </div>
                        </div>
                        {canPublishTheme && (
                          <button
                            type="button"
                            onClick={() => void handleRollback(v.id)}
                            className="inline-flex items-center gap-1 rounded border px-2 py-1 font-semibold hover:opacity-80"
                            style={{ borderColor: 'var(--color-border)' }}
                          >
                            <RotateCcw className="h-3 w-3" />
                            {localize('Rollback', 'استرجاع')}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </PanelCard>
      )}

      {/* Banners Manager */}
      {canReadBanners && (
        <PanelCard title={localize('Storefront Banners & Campaign Images', 'إدارة البنرات الترويجية وصور الحملات')}>
        <div className="space-y-2">
          {banners.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  {b.imageFileId ? (
                    <img
                      src={resolveApiUrl(`/api/v1/files/${b.imageFileId}`)}
                      alt={localize(b.titleEn, b.titleAr)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ImagePlus className="h-4 w-4 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold dark:bg-slate-800">
                      {b.placement === 'hero'
                        ? localize('Hero', 'بانر رئيسي')
                        : b.placement === 'promo_strip'
                          ? localize('Promo Strip', 'شريط ترويجي')
                          : localize('Mid Banner', 'بانر أوسط')}
                    </span>
                    <span className="font-semibold truncate">{localize(b.titleEn, b.titleAr)}</span>
                  </div>
                  {(b.subtitleEn || b.subtitleAr) && (
                    <div className="text-xs truncate" style={{ color: 'var(--color-muted)' }}>
                      {localize(b.subtitleEn, b.subtitleAr)}
                    </div>
                  )}
                </div>
              </div>
              {canWriteBanners && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label
                    className="theme-btn inline-flex cursor-pointer items-center gap-1 border px-2.5 py-1 text-xs font-semibold"
                    style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>
                      {uploadingKey === b.id
                        ? localize('Uploading...', 'جارٍ الرفع...')
                        : b.imageFileId
                          ? localize('Change Image', 'تغيير الصورة')
                          : localize('Upload Image', 'رفع صورة')}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={uploadingKey !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        void handleUploadBannerImage(b.id, f);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleToggleBannerActive(b)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      b.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {b.isActive ? localize('Visible', 'ظاهر') : localize('Hidden', 'مخفي')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBanner(b.id)}
                    className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {localize('Delete', 'حذف')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {canWriteBanners && (
          <form onSubmit={handleCreateBanner} className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--color-border)' }}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder={localize('Title (EN)', 'العنوان (إنجليزي)')}
                value={bannerForm.titleEn}
                onChange={(e) => setBannerForm({ ...bannerForm, titleEn: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                required
                placeholder={localize('Title (AR)', 'العنوان (عربي)')}
                value={bannerForm.titleAr}
                onChange={(e) => setBannerForm({ ...bannerForm, titleAr: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <select
                value={bannerForm.placement}
                onChange={(e) => setBannerForm({ ...bannerForm, placement: e.target.value as 'hero' | 'mid' | 'promo_strip' })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                <option value="hero">{localize('Hero Banner', 'بانر رئيسي')}</option>
                <option value="promo_strip">{localize('Promo Strip', 'شريط ترويجي')}</option>
                <option value="mid">{localize('Mid Banner', 'بانر أوسط')}</option>
              </select>
              <input
                placeholder={localize('Subtitle (EN)', 'الوصف المختصر (إنجليزي)')}
                value={bannerForm.subtitleEn}
                onChange={(e) => setBannerForm({ ...bannerForm, subtitleEn: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                placeholder={localize('Subtitle (AR)', 'الوصف المختصر (عربي)')}
                value={bannerForm.subtitleAr}
                onChange={(e) => setBannerForm({ ...bannerForm, subtitleAr: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                placeholder={localize('CTA Link (e.g. #featured-products)', 'رابط الزر')}
                value={bannerForm.ctaUrl}
                onChange={(e) => setBannerForm({ ...bannerForm, ctaUrl: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                placeholder={localize('CTA Text (EN)', 'نص الزر (إنجليزي)')}
                value={bannerForm.ctaTextEn}
                onChange={(e) => setBannerForm({ ...bannerForm, ctaTextEn: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                placeholder={localize('CTA Text (AR)', 'نص الزر (عربي)')}
                value={bannerForm.ctaTextAr}
                onChange={(e) => setBannerForm({ ...bannerForm, ctaTextAr: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <div className="flex items-center gap-2">
                <label
                  className="theme-btn inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>
                    {uploadingKey === 'new'
                      ? localize('Uploading...', 'جارٍ الرفع...')
                      : localize('Banner Image', 'صورة البنر')}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={uploadingKey !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      void handleUploadBannerImage('new', f);
                    }}
                  />
                </label>
                {bannerForm.imageFileId && (
                  <img
                    src={resolveApiUrl(`/api/v1/files/${bannerForm.imageFileId}`)}
                    alt="Banner preview"
                    className="h-9 w-14 rounded border object-cover bg-white shrink-0"
                  />
                )}
              </div>
            </div>
            <button
              type="submit"
              className="theme-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="h-4 w-4" />
              {localize('Add Banner', 'إضافة بنر')}
            </button>
          </form>
        )}
      </PanelCard>
      )}
    </div>
  );
}
