import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  CreditCard,
  Lock,
  MapPin,
  Package,
  Palette,
  Store,
  Tag,
  Truck,
} from 'lucide-react';
import { apiFetch, type BranchDTO } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { useI18n } from '../i18n';
import { AnalyticsPanel } from '../components/admin/AnalyticsPanel';
import { BusinessSetupPanel } from '../components/admin/BusinessSetupPanel';
import { BranchManagerPanel } from '../components/admin/BranchManagerPanel';
import { ThemeStudioPanel } from '../components/admin/ThemeStudioPanel';
import { CatalogInventoryPanel } from '../components/admin/CatalogInventoryPanel';
import { OrdersCouriersPanel } from '../components/admin/OrdersCouriersPanel';
import { PaymentsQueuePanel } from '../components/admin/PaymentsQueuePanel';
import { DeliveryRulesPanel } from '../components/admin/DeliveryRulesPanel';
import { PromotionsLoyaltyPanel } from '../components/admin/PromotionsLoyaltyPanel';

type AdminTabKey =
  | 'analytics'
  | 'business'
  | 'branches'
  | 'themes'
  | 'catalog'
  | 'orders'
  | 'payments'
  | 'delivery'
  | 'promos';

interface TabConfig {
  key: AdminTabKey;
  labelEn: string;
  labelAr: string;
  perms: string[];
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_TABS: TabConfig[] = [
  { key: 'analytics', labelEn: 'Analytics & Exports', labelAr: 'التحليلات والتصدير', perms: ['reports:read'], icon: BarChart3 },
  { key: 'business', labelEn: 'Business Setup', labelAr: 'إعداد النشاط', perms: ['business:read'], icon: Store },
  { key: 'branches', labelEn: 'Branches', labelAr: 'الفروع', perms: ['branches:read', 'branches:write'], icon: Building2 },
  { key: 'themes', labelEn: 'Theme Studio', labelAr: 'استوديو القوالب', perms: ['themes:read', 'banners:read'], icon: Palette },
  { key: 'catalog', labelEn: 'Catalog & Inventory', labelAr: 'الكتالوج والمخزون', perms: ['catalog:read', 'inventory:read'], icon: Package },
  { key: 'orders', labelEn: 'Orders & Couriers', labelAr: 'الطلبات والمناديب', perms: ['orders:read', 'couriers:read'], icon: Truck },
  { key: 'payments', labelEn: 'Payments Queue', labelAr: 'مراجعة المدفوعات', perms: ['payments:read', 'payments:verify'], icon: CreditCard },
  { key: 'delivery', labelEn: 'Delivery Rules', labelAr: 'نطاقات وتسعير التوصيل', perms: ['delivery:read', 'delivery:write'], icon: MapPin },
  { key: 'promos', labelEn: 'Promos & Loyalty', labelAr: 'العروض والولاء', perms: ['promotions:read'], icon: Tag },
];

export function AdminDashboardPage() {
  const { user, loading, hasPermission } = useAuth();
  const { branches: bootstrapBranches } = useTheme();
  const { localize } = useI18n();
  const [adminBranches, setAdminBranches] = useState<BranchDTO[]>([]);

  const allowedTabs = useMemo(
    () =>
      ADMIN_TABS.filter((tab) => tab.perms.some((p) => hasPermission(p))),
    [hasPermission]
  );

  const [activeTab, setActiveTab] = useState<AdminTabKey>('analytics');

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.some((t) => t.key === activeTab)) {
      setActiveTab(allowedTabs[0]!.key);
    }
  }, [allowedTabs, activeTab]);

  useEffect(() => {
    if (!user || user.mfaState !== 'verified') return;
    if (hasPermission('branches:read')) {
      void apiFetch<{ branches: BranchDTO[] }>('/api/v1/admin/branches')
        .then((res) => setAdminBranches(res.branches))
        .catch(() => setAdminBranches(bootstrapBranches));
    } else {
      setAdminBranches(bootstrapBranches);
    }
  }, [user, hasPermission, bootstrapBranches]);

  const effectiveBranches = adminBranches.length > 0 ? adminBranches : bootstrapBranches;

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-12 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
        {localize('Loading console...', 'جارٍ تحميل لوحة التحكم...')}
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="theme-card rounded-2xl border p-8 space-y-4" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <Lock className="mx-auto h-8 w-8" style={{ color: 'var(--color-primary)' }} />
          <h1 className="text-xl font-bold">{localize('Sign In Required', 'مطلوب تسجيل الدخول')}</h1>
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
            {localize('Please sign in with an authorized staff account to access the Store Operations Console.', 'يرجى تسجيل الدخول بحساب موظف مخوّل للوصول إلى لوحة إدارة المتجر.')}
          </p>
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
          <h1 className="text-xl font-bold">{localize('Two-Factor Authentication Required', 'مطلوب التحقق الثنائي (MFA)')}</h1>
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
            {localize('Complete MFA setup or verification before accessing Store Operations.', 'أكمل إعداد أو التحقق من المصادقة الثنائية قبل المتابعة.')}
          </p>
          <Link
            to="/account"
            className="theme-btn inline-block px-5 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {localize('Complete MFA in Account', 'إكمال التحقق في حسابي')}
          </Link>
        </div>
      </main>
    );
  }

  if (allowedTabs.length === 0) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div
          data-testid="admin-permission-denied"
          className="theme-card rounded-2xl border border-red-300 bg-red-50 p-8 space-y-3 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <Lock className="mx-auto h-8 w-8" />
          <h1 className="text-xl font-bold">{localize('Permission Denied (403)', 'تم رفض الوصول (403)')}</h1>
          <p className="text-sm">
            {localize(
              'Your account does not hold operational permissions for the Store Admin Console.',
              'حسابك لا يمتلك صلاحيات الوصول إلى لوحة إدارة المتجر.'
            )}
          </p>
        </div>
      </main>
    );
  }

  const branchScopedOnly = !user.roles.some(
    (r) => !r.isBranchScoped && r.slug !== 'customer' && r.slug !== 'guest' && r.slug !== 'courier'
  );
  const scopedBranchObj = branchScopedOnly
    ? effectiveBranches.find(
        (b) => b.id === (user.branchId ?? user.roles.find((r) => r.branchId)?.branchId)
      )
    : null;

  return (
    <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">{localize('Store Owner & Operations Console', 'لوحة تحكم المتجر والعمليات')}</h1>
          <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--color-muted)' }}>
            {user.fullName} ({user.roles.map((r) => r.slug).join(', ')})
            {scopedBranchObj && (
              <span className="ms-2 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                {localize('Branch Scoped:', 'مقيد بالفرع:')} {scopedBranchObj.code}
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Navigation Tabs — only permitted tabs are shown */}
      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--color-border)' }}>
        {allowedTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          const label =
            tab.key === 'themes' && !hasPermission('themes:read') && hasPermission('banners:read')
              ? localize('Banners', 'البنرات الترويجية')
              : localize(tab.labelEn, tab.labelAr);
          return (
            <button
              key={tab.key}
              type="button"
              data-testid={`admin-tab-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className="theme-btn inline-flex items-center gap-1.5 border px-3 py-2 text-xs sm:text-sm font-semibold transition"
              style={{
                borderColor: isActive ? 'var(--color-primary)' : 'var(--color-border)',
                backgroundColor: isActive ? 'var(--color-primary)' : 'var(--color-surface)',
                color: isActive ? '#ffffff' : 'var(--color-text)',
              }}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      <div>
        {activeTab === 'analytics' && (
          <AnalyticsPanel branches={effectiveBranches} canExport={hasPermission('reports:export')} />
        )}
        {activeTab === 'business' && <BusinessSetupPanel />}
        {activeTab === 'branches' && (
          <BranchManagerPanel onBranchesChanged={setAdminBranches} />
        )}
        {activeTab === 'themes' && <ThemeStudioPanel />}
        {activeTab === 'catalog' && <CatalogInventoryPanel branches={effectiveBranches} />}
        {activeTab === 'orders' && <OrdersCouriersPanel branches={effectiveBranches} />}
        {activeTab === 'payments' && <PaymentsQueuePanel />}
        {activeTab === 'delivery' && <DeliveryRulesPanel branches={effectiveBranches} />}
        {activeTab === 'promos' && <PromotionsLoyaltyPanel />}
      </div>
    </main>
  );
}
