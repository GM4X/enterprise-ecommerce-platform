import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Download,
  Globe,
  MapPin,
  Menu,
  Moon,
  Shield,
  ShoppingBag,
  Store,
  Sun,
  Truck,
  User,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { resolveApiUrl } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { usePwaInstall } from '../../lib/pwa';
import { useTheme } from '../../lib/theme';

export function Header() {
  const { locale, t, localize, toggleLocale } = useI18n();
  const { user, logout, stopImpersonation, hasPermission, hasAnyRole } = useAuth();
  const { canInstall, promptInstall } = usePwaInstall();
  const {
    businessProfile,
    branches,
    theme,
    tokens,
    isDark,
    toggleColorMode,
    selectedBranchId,
    setSelectedBranchId,
  } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const brandName = businessProfile
    ? localize(businessProfile.nameEn, businessProfile.nameAr)
    : t.brandFallback;

  const handleLanguageSwitch = () => {
    const nextLocale = locale === 'ar' ? 'en' : 'ar';
    toggleLocale();
    const path = location.pathname;
    if (path === '/ar' || path.startsWith('/ar/')) {
      navigate(path.replace(/^\/ar/, `/${nextLocale}`) + location.search);
    } else if (path === '/en' || path.startsWith('/en/')) {
      navigate(path.replace(/^\/en/, `/${nextLocale}`) + location.search);
    }
  };

  const canSeeAdmin =
    !hasAnyRole(['courier']) &&
    (hasAnyRole([
      'store_owner',
      'branch_manager',
      'finance_verifier',
      'catalog_manager',
      'support_agent',
      'super_admin',
    ]) ||
      hasPermission('reports:read') ||
      hasPermission('business:read') ||
      hasPermission('branches:read') ||
      hasPermission('themes:read') ||
      hasPermission('catalog:read') ||
      hasPermission('inventory:read') ||
      hasPermission('orders:manage') ||
      hasPermission('payments:read') ||
      hasPermission('delivery:read') ||
      hasPermission('promotions:read'));
  const canSeeSuperAdmin =
    hasPermission('rbac:manage') ||
    hasPermission('roles:read') ||
    hasPermission('users:read') ||
    hasPermission('sessions:read') ||
    hasPermission('audit:read') ||
    hasPermission('impersonation:start') ||
    hasAnyRole(['super_admin']);
  const canSeeCourier =
    hasAnyRole(['courier']) || (hasPermission('courier:self') && !hasAnyRole(['super_admin']));

  const layout = tokens.headerLayout;

  return (
    <header
      className="sticky top-0 z-40 w-full max-w-full overflow-x-clip border-b"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
        color: 'var(--color-text)',
      }}
    >
      {/* Audited Administrative Impersonation Banner */}
      {user?.impersonation && (
        <div className="bg-amber-600 px-4 py-2 text-xs sm:text-sm text-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                <strong>{t.impersonation.banner}:</strong> {user.fullName} ({user.email ?? user.phone}) —{' '}
                {t.impersonation.reason}: {user.impersonation.reason}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void stopImpersonation()}
              className="rounded bg-white/20 px-3 py-1 font-semibold text-white hover:bg-white/30"
            >
              {t.impersonation.stop}
            </button>
          </div>
        </div>
      )}

      {/* Theme Draft Preview Banner */}
      {theme?.isPreview && (
        <div
          className="px-4 py-1.5 text-center text-xs font-medium text-white"
          style={{ backgroundColor: 'var(--color-accent)' }}
        >
          {t.storefront.previewBanner} ({localize(theme.nameEn, theme.nameAr)})
        </div>
      )}

      <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8">
        <div
          className={`flex items-center justify-between gap-2 sm:gap-4 min-w-0 ${
            layout === 'compact' ? 'h-14' : 'h-16 sm:h-18'
          }`}
        >
          {/* Brand Logo + Name */}
          <Link
            to="/"
            className={`flex min-w-0 flex-1 lg:flex-initial items-center gap-2 sm:gap-2.5 font-bold tracking-tight ${
              layout === 'centered' ? 'lg:order-2' : ''
            }`}
            style={{ color: 'var(--color-text)' }}
          >
            {businessProfile?.logoFileId ? (
              <span
                className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center overflow-hidden border bg-white p-0.5"
                style={{
                  borderColor: 'var(--color-border)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                <img
                  src={resolveApiUrl(`/api/v1/files/${businessProfile.logoFileId}`)}
                  alt={brandName}
                  className="h-full w-full object-contain"
                />
              </span>
            ) : (
              <span
                className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center text-white"
                style={{
                  backgroundColor: 'var(--color-primary)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                <Store className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
            )}
            <span className="min-w-0 text-sm sm:text-base font-extrabold truncate max-w-[190px] sm:max-w-[270px]">
              {brandName}
            </span>
          </Link>

          {/* Desktop Navigation */}
          <nav
            className={`hidden lg:flex items-center gap-4 text-sm font-medium ${
              layout === 'centered' ? 'lg:order-1' : ''
            }`}
          >
            <Link to="/" className="hover:opacity-80">
              {t.nav.home}
            </Link>
            <a href="/#catalog-section" className="hover:opacity-80">
              {t.nav.catalog}
            </a>
            <Link to="/track" className="hover:opacity-80">
              {t.nav.trackOrder}
            </Link>
            {canSeeCourier && (
              <Link to="/courier" className="inline-flex items-center gap-1 hover:opacity-80">
                <Truck className="h-4 w-4" />
                {t.nav.courier}
              </Link>
            )}
            {canSeeAdmin && (
              <Link to="/admin" className="hover:opacity-80">
                {t.nav.admin}
              </Link>
            )}
            {canSeeSuperAdmin && (
              <Link to="/super-admin" className="inline-flex items-center gap-1 hover:opacity-80">
                <Shield className="h-4 w-4" />
                {t.nav.superAdmin}
              </Link>
            )}
          </nav>

          {/* Controls: Branch, Locale, Mode, Account, Cart */}
          <div
            className={`flex shrink-0 items-center gap-1.5 sm:gap-3 ${
              layout === 'centered' ? 'lg:order-3' : ''
            }`}
          >
            {/* Branch Selector */}
            {branches.length > 0 && (
              <label className="hidden md:flex items-center gap-1.5 text-xs">
                <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--color-primary)' }} />
                <select
                  aria-label={t.nav.branch}
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="rounded border px-2 py-1 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--color-bg)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-text)',
                  }}
                >
                  <option value="">{t.nav.allBranches}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {localize(b.nameEn, b.nameAr)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Install App (PWA) Button */}
            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="theme-btn hidden sm:inline-flex shrink-0 items-center gap-1 border px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-85"
                style={{
                  borderColor: 'var(--color-primary)',
                  backgroundColor: 'var(--color-bg)',
                  color: 'var(--color-primary)',
                }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{localize('Install App', 'تثبيت التطبيق')}</span>
              </button>
            )}

            {/* AR / EN Switcher */}
            <button
              type="button"
              onClick={handleLanguageSwitch}
              data-testid="locale-switcher"
              className="theme-btn inline-flex shrink-0 items-center gap-1 sm:gap-1.5 whitespace-nowrap border px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold transition hover:opacity-85"
              style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-bg)',
                color: 'var(--color-text)',
              }}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>{t.nav.language}</span>
            </button>

            {/* Light / Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleColorMode}
              aria-label={isDark ? t.nav.lightMode : t.nav.darkMode}
              title={isDark ? t.nav.lightMode : t.nav.darkMode}
              className="theme-btn shrink-0 border p-1.5 transition hover:opacity-85"
              style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-bg)',
                color: 'var(--color-text)',
              }}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Cart Link */}
            <Link
              to="/cart"
              aria-label={t.nav.cart}
              className="theme-btn inline-flex shrink-0 items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold text-white transition hover:opacity-90"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <ShoppingBag className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{t.nav.cart}</span>
            </Link>

            {/* Account / Auth Links */}
            {user ? (
              <div className="hidden sm:flex items-center gap-2">
                <Link
                  to="/account"
                  className="theme-btn inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <User className="h-3.5 w-3.5" />
                  <span className="max-w-[110px] truncate">{user.fullName}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="text-xs font-medium hover:underline"
                  style={{ color: 'var(--color-muted)' }}
                >
                  {t.nav.logout}
                </button>
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-2">
                <Link
                  to="/login"
                  className="theme-btn border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  {t.nav.login}
                </Link>
              </div>
            )}

            {/* Mobile Hamburger */}
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle menu"
              className="lg:hidden shrink-0 theme-btn border p-1.5"
              style={{ borderColor: 'var(--color-border)' }}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div
            className="lg:hidden border-t py-4 space-y-3 text-sm"
            style={{ borderColor: 'var(--color-border)' }}
          >
            {branches.length > 0 && (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
                <select
                  aria-label={t.nav.branch}
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="w-full rounded border px-2 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--color-bg)',
                    borderColor: 'var(--color-border)',
                  }}
                >
                  <option value="">{t.nav.allBranches}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {localize(b.nameEn, b.nameAr)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex flex-col gap-2">
              <Link to="/" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                {t.nav.home}
              </Link>
              <Link to="/track" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                {t.nav.trackOrder}
              </Link>
              {user ? (
                <>
                  <Link to="/account" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                    {t.nav.account} ({user.fullName})
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      void logout();
                    }}
                    className="py-1 text-start font-medium"
                    style={{ color: 'var(--color-muted)' }}
                  >
                    {t.nav.logout}
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                    {t.nav.login}
                  </Link>
                  <Link to="/register" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                    {t.nav.register}
                  </Link>
                </>
              )}
              {canSeeCourier && (
                <Link to="/courier" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                  {t.nav.courier}
                </Link>
              )}
              {canSeeAdmin && (
                <Link to="/admin" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                  {t.nav.admin}
                </Link>
              )}
              {canSeeSuperAdmin && (
                <Link to="/super-admin" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                  {t.nav.superAdmin}
                </Link>
              )}
              {canInstall && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void promptInstall();
                  }}
                  className="inline-flex items-center gap-1.5 py-1 text-start font-semibold"
                  style={{ color: 'var(--color-primary)' }}
                >
                  <Download className="h-4 w-4" />
                  <span>{localize('Install App', 'تثبيت كتطبيق')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
