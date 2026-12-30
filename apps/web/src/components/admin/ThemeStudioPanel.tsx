import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, History, Palette, Plus, Rocket, RotateCcw, Save, Trash2 } from 'lucide-react';
import { apiFetch, type BannerDTO, type ThemeTokens } from '../../lib/api';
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

export function ThemeStudioPanel() {
  const { localize } = useI18n();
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
    placement: 'hero' as 'hero' | 'mid' | 'promo_strip',
    sortOrder: 1,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [themesRes, bannersRes] = await Promise.all([
        apiFetch<{ themes: ThemeConfig[] }>('/api/v1/admin/themes'),
        apiFetch<{ banners: BannerDTO[] }>('/api/v1/admin/banners'),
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
  }, []);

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

  const handleSaveDraft = async () => {
    if (!selectedTheme || !draft) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/themes/${selectedTheme.id}`, {
        method: 'PUT',
        body: draft,
      });
      await load();
      setSuccess(localize('Theme draft saved (live storefront unchanged until published).', 'تم حفظ مسودة القالب دون التأثير على المتجر المنشور.'));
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
      await apiFetch(`/api/v1/admin/themes/${selectedTheme.id}/publish`, {
        method: 'POST',
        body: { note: publishNote || undefined },
      });
      setPublishNote('');
      await load();
      await reloadBootstrap();
      setSuccess(localize('Theme published live!', 'تم نشر القالب مباشرة على المتجر!'));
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

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      <PanelCard
        title={localize('Theme Studio (Draft, Preview, Publish & Rollback)', 'استوديو القوالب (مسودة، معاينة، نشر، وتراجع)')}
        actions={
          selectedTheme && (
            <div className="flex flex-wrap items-center gap-2">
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
              <button
                type="button"
                onClick={() => void handlePreview()}
                className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <Eye className="h-3.5 w-3.5" />
                {localize('Live Preview', 'معاينة المسودة')}
              </button>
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

            {/* Template, Mode, Layouts */}
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Template Preset', 'القالب')}</span>
                <select
                  value={draft.draftTemplateKey}
                  onChange={(e) => setDraft({ ...draft, draftTemplateKey: e.target.value as ThemeConfig['draftTemplateKey'] })}
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="modern">Modern</option>
                  <option value="classic">Classic</option>
                  <option value="minimal">Minimal</option>
                  <option value="editorial">Editorial</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Color Mode', 'وضع الألوان')}</span>
                <select
                  value={draft.draftMode}
                  onChange={(e) => setDraft({ ...draft, draftMode: e.target.value as ThemeConfig['draftMode'] })}
                  className="w-full rounded-lg border px-2.5 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="light">{localize('Light', 'فاتح')}</option>
                  <option value="dark">{localize('Dark', 'داكن')}</option>
                  <option value="system">{localize('System', 'تلقائي')}</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Button Style', 'شكل الأزرار')}</span>
                <select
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
                  <option value="rounded">Rounded</option>
                  <option value="pill">Pill</option>
                  <option value="sharp">Sharp</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Card Style', 'نمط البطاقات')}</span>
                <select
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
                  <option value="elevated">Elevated</option>
                  <option value="bordered">Bordered</option>
                  <option value="flat">Flat</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Header Layout', 'تخطيط الرأس')}</span>
                <select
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
                  <option value="classic">Classic</option>
                  <option value="centered">Centered</option>
                  <option value="compact">Compact</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Footer Layout', 'تخطيط التذييل')}</span>
                <select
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
                  <option value="multi_column">Multi-Column</option>
                  <option value="minimal">Minimal</option>
                  <option value="centered">Centered</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Product Layout', 'تخطيط صفحة المنتج')}</span>
                <select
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
                  <option value="gallery_left">Gallery Left</option>
                  <option value="gallery_top">Gallery Top</option>
                  <option value="compact">Compact</option>
                </select>
              </label>

              <label className="block text-xs font-medium space-y-1">
                <span>{localize('Checkout Layout', 'تخطيط الدفع')}</span>
                <select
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
                  <option value="stepped">Stepped</option>
                  <option value="two_column">Two-Column</option>
                </select>
              </label>
            </div>

            {/* Color Palette */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--color-muted)' }}>
                {localize('Brand & Surface Palette', 'لوحة الألوان')}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(['primary', 'secondary', 'accent', 'background', 'surface', 'text', 'muted', 'border'] as const).map(
                  (key) => (
                    <label key={key} className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs" style={{ borderColor: 'var(--color-border)' }}>
                      <span className="capitalize font-medium">{key}</span>
                      <input
                        type="color"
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
                        className="h-6 w-10 cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                  )
                )}
              </div>
            </div>

            {/* Homepage Section Order + Publish Note */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--color-border)' }}>
                <div className="text-xs font-semibold">{localize('Homepage Section Order', 'ترتيب أقسام الصفحة الرئيسية')}</div>
                <div className="space-y-1.5">
                  {draft.draftTokens.sectionOrder.map((sec, idx) => (
                    <div
                      key={sec}
                      className="flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs"
                      style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                    >
                      <span className="font-mono">{idx + 1}. {sec}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveSection(idx, -1)}
                          disabled={idx === 0}
                          className="rounded border p-1 disabled:opacity-30"
                          style={{ borderColor: 'var(--color-border)' }}
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(idx, 1)}
                          disabled={idx === draft.draftTokens.sectionOrder.length - 1}
                          className="rounded border p-1 disabled:opacity-30"
                          style={{ borderColor: 'var(--color-border)' }}
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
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
                <div className="max-h-48 overflow-y-auto space-y-1.5">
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
                        <button
                          type="button"
                          onClick={() => void handleRollback(v.id)}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 font-semibold hover:opacity-80"
                          style={{ borderColor: 'var(--color-border)' }}
                        >
                          <RotateCcw className="h-3 w-3" />
                          {localize('Rollback', 'استرجاع')}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </PanelCard>

      {/* Banners Manager */}
      <PanelCard title={localize('Storefront Banners', 'إدارة البنرات الترويجية')}>
        <div className="space-y-2">
          {banners.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-mono dark:bg-slate-800 me-2">
                  {b.placement}
                </span>
                <span className="font-semibold">{localize(b.titleEn, b.titleAr)}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteBanner(b.id)}
                className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {localize('Delete', 'حذف')}
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleCreateBanner} className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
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
            <option value="hero">Hero</option>
            <option value="promo_strip">Promo Strip</option>
            <option value="mid">Mid Banner</option>
          </select>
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
          <button
            type="submit"
            className="theme-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <Plus className="h-4 w-4" />
            {localize('Add Banner', 'إضافة بنر')}
          </button>
        </form>
      </PanelCard>
    </div>
  );
}
