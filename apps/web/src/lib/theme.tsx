import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  api,
  resolveApiUrl,
  type ActiveThemePayload,
  type BannerDTO,
  type BootstrapResponse,
  type BranchDTO,
  type BusinessProfileDTO,
  type CategoryDTO,
  type ThemeTokens,
} from './api';
import { useI18n } from '../i18n';

const COLOR_MODE_KEY = 'storefront_color_mode';
const BRANCH_KEY = 'storefront_selected_branch';

const FALLBACK_TOKENS: ThemeTokens = {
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
  darkColors: {
    primary: '#2dd4bf',
    secondary: '#94a3b8',
    accent: '#fbbf24',
    background: '#0b1120',
    surface: '#111827',
    text: '#f1f5f9',
    muted: '#94a3b8',
    border: '#1f2937',
  },
  fonts: {
    heading: 'Inter, Cairo, Tahoma, sans-serif',
    body: 'Inter, Cairo, Tahoma, sans-serif',
    arabicBody: 'Cairo, Tahoma, Arial, sans-serif',
  },
  buttonStyle: 'rounded',
  cardStyle: 'elevated',
  headerLayout: 'classic',
  footerLayout: 'multi_column',
  productLayout: 'gallery_left',
  checkoutLayout: 'stepped',
  sectionOrder: ['hero', 'promo_strip', 'categories', 'featured_products', 'mid_banner', 'new_arrivals', 'policies'],
};

interface ThemeContextValue {
  loading: boolean;
  error: string | null;
  bootstrap: BootstrapResponse | null;
  businessProfile: BusinessProfileDTO | null;
  branches: BranchDTO[];
  categories: CategoryDTO[];
  categoryTree: CategoryDTO[];
  banners: BannerDTO[];
  theme: ActiveThemePayload | null;
  tokens: ThemeTokens;
  isDark: boolean;
  toggleColorMode: () => void;
  selectedBranchId: string;
  setSelectedBranchId: (branchId: string) => void;
  reloadBootstrap: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyTokensToDocument(tokens: ThemeTokens, isDark: boolean, locale: 'ar' | 'en'): void {
  const root = document.documentElement;
  const palette = isDark
    ? tokens.darkColors ?? FALLBACK_TOKENS.darkColors!
    : tokens.colors;

  root.style.setProperty('--color-primary', palette.primary);
  root.style.setProperty('--color-secondary', palette.secondary);
  root.style.setProperty('--color-accent', palette.accent);
  root.style.setProperty('--color-bg', palette.background);
  root.style.setProperty('--color-surface', palette.surface);
  root.style.setProperty('--color-text', palette.text);
  root.style.setProperty('--color-muted', palette.muted);
  root.style.setProperty('--color-border', palette.border);

  root.style.setProperty('--font-heading', tokens.fonts.heading);
  root.style.setProperty(
    '--font-body',
    locale === 'ar' ? tokens.fonts.arabicBody : tokens.fonts.body
  );

  const btnRadius =
    tokens.buttonStyle === 'pill'
      ? '9999px'
      : tokens.buttonStyle === 'sharp'
        ? '0.125rem'
        : '0.5rem';
  root.style.setProperty('--radius-btn', btnRadius);

  const cardShadow =
    tokens.cardStyle === 'elevated'
      ? isDark
        ? '0 8px 24px rgba(0, 0, 0, 0.35)'
        : '0 4px 16px rgba(15, 23, 42, 0.07)'
      : 'none';
  root.style.setProperty('--shadow-card', cardShadow);

  root.classList.toggle('dark', isDark);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { locale } = useI18n();
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [colorModeOverride, setColorModeOverride] = useState<'light' | 'dark' | null>(() => {
    const saved = window.localStorage.getItem(COLOR_MODE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  });
  const [selectedBranchId, setSelectedBranchIdState] = useState<string>(() => {
    return window.localStorage.getItem(BRANCH_KEY) ?? '';
  });

  const reloadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams(window.location.search);
      const previewThemeId = sp.get('previewThemeId') ?? undefined;
      const previewToken = sp.get('previewToken') ?? undefined;
      const data = await api.getBootstrap({ previewThemeId, previewToken });
      setBootstrap(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load storefront configuration');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadBootstrap();
  }, [reloadBootstrap]);

  const tokens = bootstrap?.theme.tokens ?? FALLBACK_TOKENS;
  const themeMode = bootstrap?.theme.mode ?? 'light';
  const systemDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDark =
    colorModeOverride !== null
      ? colorModeOverride === 'dark'
      : themeMode === 'dark' || (themeMode === 'system' && systemDark);

  useEffect(() => {
    applyTokensToDocument(tokens, isDark, locale);
  }, [tokens, isDark, locale]);

  useEffect(() => {
    if (bootstrap?.businessProfile) {
      const name =
        locale === 'ar'
          ? bootstrap.businessProfile.nameAr
          : bootstrap.businessProfile.nameEn;
      document.title = name;

      const iconId = bootstrap.businessProfile.faviconFileId || bootstrap.businessProfile.logoFileId;
      if (iconId) {
        let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = resolveApiUrl(`/api/v1/files/${iconId}`);
      }
    }
  }, [bootstrap, locale]);

  const toggleColorMode = useCallback(() => {
    const next = isDark ? 'light' : 'dark';
    setColorModeOverride(next);
    window.localStorage.setItem(COLOR_MODE_KEY, next);
  }, [isDark]);

  const setSelectedBranchId = useCallback((branchId: string) => {
    setSelectedBranchIdState(branchId);
    window.localStorage.setItem(BRANCH_KEY, branchId);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      loading,
      error,
      bootstrap,
      businessProfile: bootstrap?.businessProfile ?? null,
      branches: bootstrap?.branches ?? [],
      categories: bootstrap?.categories ?? [],
      categoryTree: bootstrap?.categoryTree ?? [],
      banners: bootstrap?.banners ?? [],
      theme: bootstrap?.theme ?? null,
      tokens,
      isDark,
      toggleColorMode,
      selectedBranchId,
      setSelectedBranchId,
      reloadBootstrap,
    }),
    [
      loading,
      error,
      bootstrap,
      tokens,
      isDark,
      toggleColorMode,
      selectedBranchId,
      setSelectedBranchId,
      reloadBootstrap,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
