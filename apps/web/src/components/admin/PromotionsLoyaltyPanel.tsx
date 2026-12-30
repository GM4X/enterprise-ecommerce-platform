import React, { useCallback, useEffect, useState } from 'react';
import { Award, Plus, Tag, Trash2, Zap } from 'lucide-react';
import { apiFetch, type ProductDTO } from '../../lib/api';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

interface Coupon {
  id: string;
  code: string;
  type: 'percent' | 'fixed' | 'free_shipping';
  value: number;
  minOrderMinor: number;
  maxDiscountMinor: number | null;
  usageLimit: number | null;
  usedCount: number;
  isActive: boolean;
}

interface Promotion {
  id: string;
  nameEn: string;
  nameAr: string;
  type: 'category_discount' | 'cart_threshold' | 'bogo';
  discountBps: number;
  discountMinor: number;
  isActive: boolean;
}

interface FlashSale {
  id: string;
  nameEn: string;
  nameAr: string;
  variantId: string;
  variantSku?: string;
  productNameEn?: string;
  productNameAr?: string;
  salePriceMinor: number;
  maxQty: number;
  soldQty: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

interface LoyaltyOverview {
  settings: {
    loyaltyEnabled: boolean;
    loyaltyEarnRateBps: number;
    loyaltyRedeemMinorPerPoint: number;
  };
  summary: {
    totalAccounts: number;
    totalPointsBalance: number;
    totalLifetimeEarned: number;
    totalLifetimeRedeemed: number;
  };
  accounts: Array<{
    id: string;
    userId: string;
    fullName: string;
    email: string | null;
    pointsBalance: number;
    lifetimeEarned: number;
    lifetimeRedeemed: number;
  }>;
  recentLedger: Array<{
    id: string;
    fullName: string;
    deltaPoints: number;
    reason: string;
    createdAt: string;
  }>;
}

export function PromotionsLoyaltyPanel() {
  const { localize, formatPrice } = useI18n();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [flashSales, setFlashSales] = useState<FlashSale[]>([]);
  const [loyalty, setLoyalty] = useState<LoyaltyOverview | null>(null);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [couponForm, setCouponForm] = useState({
    code: '',
    type: 'percent' as 'percent' | 'fixed' | 'free_shipping',
    value: '1000',
    minOrderMinor: '0',
    maxDiscountMinor: '',
    usageLimit: '',
  });

  const [promoForm, setPromoForm] = useState({
    nameEn: '',
    nameAr: '',
    type: 'cart_threshold' as 'category_discount' | 'cart_threshold' | 'bogo',
    discountBps: '0',
    discountMinor: '1000',
    minSubtotalMinor: '20000',
  });

  const [flashForm, setFlashForm] = useState({
    nameEn: '',
    nameAr: '',
    variantId: '',
    salePriceMinor: '9900',
    maxQty: '10',
    days: '7',
  });

  const [loyaltySettings, setLoyaltySettings] = useState({
    loyaltyEnabled: true,
    loyaltyEarnRateBps: 100,
    loyaltyRedeemMinorPerPoint: 10,
  });

  const [adjustForm, setAdjustForm] = useState({
    userId: '',
    deltaPoints: '50',
    reason: 'Store owner manual adjustment',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [cRes, pRes, fRes, lRes, prodRes] = await Promise.all([
        apiFetch<{ coupons: Coupon[] }>('/api/v1/admin/coupons'),
        apiFetch<{ promotions: Promotion[] }>('/api/v1/admin/promotions'),
        apiFetch<{ flashSales: FlashSale[] }>('/api/v1/admin/flash-sales'),
        apiFetch<LoyaltyOverview>('/api/v1/admin/loyalty'),
        apiFetch<{ items: ProductDTO[] }>('/api/v1/products?limit=50').catch(() => ({ items: [] })),
      ]);
      setCoupons(cRes.coupons);
      setPromotions(pRes.promotions);
      setFlashSales(fRes.flashSales);
      setLoyalty(lRes);
      setLoyaltySettings(lRes.settings);
      setProducts(prodRes.items);
      if (!flashForm.variantId && prodRes.items[0]?.variants[0]?.id) {
        setFlashForm((prev) => ({ ...prev, variantId: prodRes.items[0]!.variants[0]!.id }));
      }
      if (!adjustForm.userId && lRes.accounts[0]?.userId) {
        setAdjustForm((prev) => ({ ...prev, userId: lRes.accounts[0]!.userId }));
      }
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

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/admin/coupons', {
        method: 'POST',
        body: {
          code: couponForm.code.trim().toUpperCase(),
          type: couponForm.type,
          value: Number(couponForm.value),
          minOrderMinor: Number(couponForm.minOrderMinor || 0),
          maxDiscountMinor: couponForm.maxDiscountMinor ? Number(couponForm.maxDiscountMinor) : null,
          usageLimit: couponForm.usageLimit ? Number(couponForm.usageLimit) : null,
          isActive: true,
        },
      });
      setCouponForm({
        code: '',
        type: 'percent',
        value: '1000',
        minOrderMinor: '0',
        maxDiscountMinor: '',
        usageLimit: '',
      });
      await load();
      setSuccess(localize('Coupon created.', 'تم إنشاء الكوبون بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const toggleCoupon = async (c: Coupon) => {
    try {
      await apiFetch(`/api/v1/admin/coupons/${c.id}`, {
        method: 'PUT',
        body: { isActive: !c.isActive },
      });
      await load();
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const deleteCoupon = async (id: string) => {
    try {
      await apiFetch(`/api/v1/admin/coupons/${id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/admin/promotions', {
        method: 'POST',
        body: {
          nameEn: promoForm.nameEn,
          nameAr: promoForm.nameAr,
          type: promoForm.type,
          discountBps: Number(promoForm.discountBps || 0),
          discountMinor: Number(promoForm.discountMinor || 0),
          rules: { minSubtotalMinor: Number(promoForm.minSubtotalMinor || 0) },
          isActive: true,
        },
      });
      setPromoForm({
        nameEn: '',
        nameAr: '',
        type: 'cart_threshold',
        discountBps: '0',
        discountMinor: '1000',
        minSubtotalMinor: '20000',
      });
      await load();
      setSuccess(localize('Promotion created.', 'تم إنشاء العرض الترويجي بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleCreateFlashSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const now = new Date();
    const ends = new Date(now.getTime() + Number(flashForm.days || 7) * 86_400_000);
    try {
      await apiFetch('/api/v1/admin/flash-sales', {
        method: 'POST',
        body: {
          nameEn: flashForm.nameEn,
          nameAr: flashForm.nameAr,
          variantId: flashForm.variantId,
          salePriceMinor: Number(flashForm.salePriceMinor),
          maxQty: Number(flashForm.maxQty),
          startsAt: now.toISOString(),
          endsAt: ends.toISOString(),
          isActive: true,
        },
      });
      setFlashForm((prev) => ({ ...prev, nameEn: '', nameAr: '' }));
      await load();
      setSuccess(localize('Flash sale created.', 'تم إنشاء العرض الخاطف.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleSaveLoyaltySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/admin/loyalty/settings', {
        method: 'PUT',
        body: loyaltySettings,
      });
      await load();
      setSuccess(localize('Loyalty program settings updated.', 'تم تحديث إعدادات برنامج الولاء.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleAdjustPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustForm.userId) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/loyalty/accounts/${adjustForm.userId}/adjust`, {
        method: 'POST',
        body: {
          deltaPoints: Number(adjustForm.deltaPoints),
          reason: adjustForm.reason,
        },
      });
      await load();
      setSuccess(localize('Customer loyalty points adjusted.', 'تم تعديل نقاط العميل.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const allVariants = products.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      label: `${localize(p.nameEn, p.nameAr)} — ${v.sku} (${formatPrice(v.priceMinor)})`,
    }))
  );

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      {/* Coupons */}
      <PanelCard title={localize('Coupons', 'كوبونات الخصم')}>
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-start text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}>
                    <th className="py-2 pe-3">{localize('Code', 'الكود')}</th>
                    <th className="py-2 px-2">{localize('Type', 'النوع')}</th>
                    <th className="py-2 px-2">{localize('Value', 'القيمة')}</th>
                    <th className="py-2 px-2">{localize('Used', 'الاستخدام')}</th>
                    <th className="py-2 px-2">{localize('Status', 'الحالة')}</th>
                    <th className="py-2 ps-2">{localize('Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody>
                  {coupons.map((c) => (
                    <tr key={c.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                      <td className="py-2 pe-3 font-mono font-bold">{c.code}</td>
                      <td className="py-2 px-2">{c.type}</td>
                      <td className="py-2 px-2">
                        {c.type === 'percent'
                          ? `${(c.value / 100).toFixed(1)}%`
                          : c.type === 'fixed'
                            ? formatPrice(c.value)
                            : localize('Free Shipping', 'شحن مجاني')}
                      </td>
                      <td className="py-2 px-2">
                        {c.usedCount} / {c.usageLimit ?? '∞'}
                      </td>
                      <td className="py-2 px-2">
                        <button
                          type="button"
                          onClick={() => void toggleCoupon(c)}
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            c.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {c.isActive ? localize('Active', 'نشط') : localize('Inactive', 'معطل')}
                        </button>
                      </td>
                      <td className="py-2 ps-2">
                        <button
                          type="button"
                          onClick={() => void deleteCoupon(c.id)}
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

            <form onSubmit={handleCreateCoupon} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
              <input
                required
                placeholder={localize('Code (SAVE15)', 'الكود')}
                value={couponForm.code}
                onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <select
                value={couponForm.type}
                onChange={(e) => setCouponForm({ ...couponForm, type: e.target.value as Coupon['type'] })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                <option value="percent">{localize('Percent (bps)', 'نسبة مئوية')}</option>
                <option value="fixed">{localize('Fixed (minor)', 'مبلغ ثابت')}</option>
                <option value="free_shipping">{localize('Free Shipping', 'شحن مجاني')}</option>
              </select>
              <input
                type="number"
                min={0}
                placeholder={localize('Value (1000=10%)', 'القيمة')}
                value={couponForm.value}
                onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="number"
                min={0}
                placeholder={localize('Min Order (minor)', 'الحد الأدنى')}
                value={couponForm.minOrderMinor}
                onChange={(e) => setCouponForm({ ...couponForm, minOrderMinor: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="number"
                min={1}
                placeholder={localize('Usage Limit', 'حد الاستخدام')}
                value={couponForm.usageLimit}
                onChange={(e) => setCouponForm({ ...couponForm, usageLimit: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <button
                type="submit"
                className="theme-btn inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <Tag className="h-4 w-4" />
                {localize('Add', 'إضافة')}
              </button>
            </form>
          </div>
        )}
      </PanelCard>

      {/* Promotions & Flash Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <PanelCard title={localize('Promotions', 'العروض الترويجية')}>
          <div className="space-y-2">
            {promotions.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'var(--color-border)' }}>
                <div>
                  <div className="font-semibold">{localize(p.nameEn, p.nameAr)}</div>
                  <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                    {p.type} — {p.discountBps > 0 ? `${p.discountBps / 100}%` : formatPrice(p.discountMinor)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void apiFetch(`/api/v1/admin/promotions/${p.id}`, { method: 'DELETE' })
                      .then(load)
                      .catch((err) => {
                        const parsed = formatApiError(err, localize);
                        setError(parsed.message);
                        setIsForbidden(parsed.isForbidden);
                      })
                  }
                  className="text-xs text-red-600 hover:underline"
                >
                  {localize('Delete', 'حذف')}
                </button>
              </div>
            ))}
          </div>
          <form onSubmit={handleCreatePromo} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
            <input
              required
              placeholder={localize('Name (EN)', 'الاسم (إنجليزي)')}
              value={promoForm.nameEn}
              onChange={(e) => setPromoForm({ ...promoForm, nameEn: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              required
              placeholder={localize('Name (AR)', 'الاسم (عربي)')}
              value={promoForm.nameAr}
              onChange={(e) => setPromoForm({ ...promoForm, nameAr: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <select
              value={promoForm.type}
              onChange={(e) => setPromoForm({ ...promoForm, type: e.target.value as Promotion['type'] })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              <option value="cart_threshold">Cart Threshold</option>
              <option value="category_discount">Category Discount</option>
              <option value="bogo">BOGO</option>
            </select>
            <input
              type="number"
              min={0}
              placeholder={localize('Discount minor', 'الخصم (أصغر وحدة)')}
              value={promoForm.discountMinor}
              onChange={(e) => setPromoForm({ ...promoForm, discountMinor: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <button
              type="submit"
              className="sm:col-span-2 theme-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="h-4 w-4" />
              {localize('Create Promotion', 'إنشاء عرض')}
            </button>
          </form>
        </PanelCard>

        <PanelCard title={localize('Flash Sales', 'العروض الخاطفة')}>
          <div className="space-y-2">
            {flashSales.map((f) => (
              <div key={f.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'var(--color-border)' }}>
                <div>
                  <div className="font-semibold">{localize(f.nameEn, f.nameAr)}</div>
                  <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                    {f.variantSku} — {formatPrice(f.salePriceMinor)} ({f.soldQty}/{f.maxQty})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void apiFetch(`/api/v1/admin/flash-sales/${f.id}`, { method: 'DELETE' })
                      .then(load)
                      .catch((err) => {
                        const parsed = formatApiError(err, localize);
                        setError(parsed.message);
                        setIsForbidden(parsed.isForbidden);
                      })
                  }
                  className="text-xs text-red-600 hover:underline"
                >
                  {localize('Delete', 'حذف')}
                </button>
              </div>
            ))}
          </div>
          <form onSubmit={handleCreateFlashSale} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
            <input
              required
              placeholder={localize('Name (EN)', 'الاسم (إنجليزي)')}
              value={flashForm.nameEn}
              onChange={(e) => setFlashForm({ ...flashForm, nameEn: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              required
              placeholder={localize('Name (AR)', 'الاسم (عربي)')}
              value={flashForm.nameAr}
              onChange={(e) => setFlashForm({ ...flashForm, nameAr: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <select
              required
              value={flashForm.variantId}
              onChange={(e) => setFlashForm({ ...flashForm, variantId: e.target.value })}
              className="sm:col-span-2 rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              {allVariants.map((v) => (
                <option key={v.id} value={v.id}>{v.label}</option>
              ))}
            </select>
            <input
              required
              type="number"
              min={0}
              placeholder={localize('Sale Price (minor)', 'سعر العرض (أصغر وحدة)')}
              value={flashForm.salePriceMinor}
              onChange={(e) => setFlashForm({ ...flashForm, salePriceMinor: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              required
              type="number"
              min={1}
              placeholder={localize('Max Qty', 'الحد الأقصى للكمية')}
              value={flashForm.maxQty}
              onChange={(e) => setFlashForm({ ...flashForm, maxQty: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <button
              type="submit"
              className="sm:col-span-2 theme-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Zap className="h-4 w-4" />
              {localize('Create Flash Sale', 'إنشاء عرض خاطف')}
            </button>
          </form>
        </PanelCard>
      </div>

      {/* Loyalty Program */}
      {loyalty && (
        <PanelCard title={localize('Loyalty Program & Points Ledger', 'برنامج الولاء وسجل النقاط')}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form onSubmit={handleSaveLoyaltySettings} className="space-y-3 rounded-xl border p-4" style={{ borderColor: 'var(--color-border)' }}>
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Award className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
                {localize('Program Configuration', 'إعدادات برنامج الولاء')}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={loyaltySettings.loyaltyEnabled}
                  onChange={(e) => setLoyaltySettings({ ...loyaltySettings, loyaltyEnabled: e.target.checked })}
                />
                <span>{localize('Enable Customer Loyalty Opt-In', 'تفعيل نظام نقاط الولاء للعملاء')}</span>
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block text-xs space-y-1">
                  <span>{localize('Earn Rate (bps)', 'نسبة الكسب (bps)')}</span>
                  <input
                    type="number"
                    min={0}
                    value={loyaltySettings.loyaltyEarnRateBps}
                    onChange={(e) => setLoyaltySettings({ ...loyaltySettings, loyaltyEarnRateBps: Number(e.target.value) })}
                    className="w-full rounded-lg border px-3 py-1.5 text-sm"
                    style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span>{localize('Minor Value / Point', 'قيمة النقطة (minor)')}</span>
                  <input
                    type="number"
                    min={0}
                    value={loyaltySettings.loyaltyRedeemMinorPerPoint}
                    onChange={(e) => setLoyaltySettings({ ...loyaltySettings, loyaltyRedeemMinorPerPoint: Number(e.target.value) })}
                    className="w-full rounded-lg border px-3 py-1.5 text-sm"
                    style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  />
                </label>
              </div>
              <button
                type="submit"
                className="theme-btn px-4 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                {localize('Save Loyalty Settings', 'حفظ الإعدادات')}
              </button>
            </form>

            <form onSubmit={handleAdjustPoints} className="space-y-3 rounded-xl border p-4" style={{ borderColor: 'var(--color-border)' }}>
              <div className="font-semibold text-sm">
                {localize('Adjust Customer Points', 'تعديل نقاط عميل')} ({loyalty.summary.totalPointsBalance} {localize('pts total', 'نقطة إجمالية')})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={adjustForm.userId}
                  onChange={(e) => setAdjustForm({ ...adjustForm, userId: e.target.value })}
                  className="rounded-lg border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  {loyalty.accounts.map((a) => (
                    <option key={a.userId} value={a.userId}>
                      {a.fullName} ({a.pointsBalance} pts)
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  required
                  placeholder={localize('Delta (+/-)', 'التغيير (+/-)')}
                  value={adjustForm.deltaPoints}
                  onChange={(e) => setAdjustForm({ ...adjustForm, deltaPoints: e.target.value })}
                  className="rounded-lg border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
              </div>
              <input
                required
                placeholder={localize('Adjustment reason', 'سبب التعديل')}
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
                className="w-full rounded-lg border px-3 py-1.5 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <button
                type="submit"
                className="theme-btn px-4 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                {localize('Apply Adjustment', 'تطبيق التعديل')}
              </button>
            </form>
          </div>
        </PanelCard>
      )}
    </div>
  );
}
