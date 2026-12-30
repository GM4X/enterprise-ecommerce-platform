import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiFetch, ApiClientError } from '../lib/api';
import { useTheme } from '../lib/theme';
import type { CartDTO } from '../components/checkout/types';

export function CartPage() {
  const { dir, localize, formatPrice } = useI18n();
  const { branches, selectedBranchId, setSelectedBranchId, businessProfile } = useTheme();
  const currency = businessProfile?.defaultCurrency ?? 'USD';
  const ForwardIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  const [cart, setCart] = useState<CartDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [couponMsg, setCouponMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const loadCart = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = selectedBranchId ? `?branchId=${encodeURIComponent(selectedBranchId)}` : '';
      const res = await apiFetch<{ cart: CartDTO }>(`/api/v1/cart${qs}`);
      setCart(res.cart);
      if (res.cart.couponCode) {
        setCouponInput(res.cart.couponCode);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Unable to load cart.', 'تعذر تحميل سلة التسوق.')
      );
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId, localize]);

  useEffect(() => {
    void loadCart();
  }, [loadCart]);

  const handleQtyChange = async (itemId: string, nextQty: number) => {
    setBusyItemId(itemId);
    setError(null);
    try {
      const res = await apiFetch<{ cart: CartDTO }>(`/api/v1/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'PATCH',
        body: { qty: Math.max(0, nextQty), branchId: selectedBranchId || cart?.branchId || undefined },
      });
      setCart(res.cart);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Could not update quantity.', 'تعذر تحديث الكمية.')
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    setBusyItemId(itemId);
    setError(null);
    try {
      const res = await apiFetch<{ cart: CartDTO }>(`/api/v1/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
      });
      setCart(res.cart);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Could not remove item.', 'تعذر حذف المنتج.')
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setCouponMsg(null);
    try {
      const res = await apiFetch<{ cart: CartDTO }>('/api/v1/cart/coupon', {
        method: 'POST',
        body: {
          code: couponInput.trim() || null,
          branchId: selectedBranchId || cart?.branchId || undefined,
        },
      });
      setCart(res.cart);
      if (res.cart.couponCode) {
        setCouponMsg({
          type: 'ok',
          text: localize(`Coupon ${res.cart.couponCode} applied.`, `تم تطبيق الكوبون ${res.cart.couponCode}.`),
        });
      } else {
        setCouponMsg({
          type: 'ok',
          text: localize('Coupon removed.', 'تم إزالة الكوبون.'),
        });
      }
    } catch (err) {
      setCouponMsg({
        type: 'err',
        text:
          err instanceof ApiClientError
            ? err.message
            : localize('Invalid coupon code.', 'كود الكوبون غير صالح.'),
      });
    }
  };

  const hasOutOfStock = Boolean(cart?.items.some((i) => !i.inStock));

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <ShoppingBag className="h-6 w-6" style={{ color: 'var(--color-primary)' }} />
          <h1 className="text-2xl font-extrabold">
            {localize('Shopping Cart', 'سلة التسوق')}
          </h1>
        </div>

        {branches.length > 0 && (
          <label className="flex items-center gap-2 text-xs font-semibold">
            <MapPin className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
            <span>{localize('Fulfillment Branch:', 'فرع التجهيز:')}</span>
            <select
              value={selectedBranchId || cart?.branchId || ''}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border)',
              }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {localize(b.nameEn, b.nameAr)} ({b.code})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
          {localize('Loading your cart...', 'جاري تحميل سلة التسوق...')}
        </div>
      ) : !cart || cart.items.length === 0 ? (
        <div
          className="theme-card rounded-2xl border p-10 text-center space-y-4"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <ShoppingBag className="mx-auto h-12 w-12" style={{ color: 'var(--color-muted)' }} />
          <div className="text-lg font-bold">
            {localize('Your shopping cart is empty', 'سلة التسوق فارغة حالياً')}
          </div>
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
            {localize(
              'Explore our multi-branch catalog to add products.',
              'تصفح المنتجات المتوفرة في فروعنا لإضافتها إلى السلة.'
            )}
          </p>
          <Link
            to="/"
            className="theme-btn inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <span>{localize('Browse Products', 'تصفح المنتجات')}</span>
            <ForwardIcon className="h-4 w-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Items List */}
          <div className="lg:col-span-2 space-y-3">
            {cart.items.map((item) => (
              <div
                key={item.id}
                data-testid={`cart-item-${item.variantId}`}
                className="theme-card rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <Link
                    to={`/products/${item.productSlug}`}
                    className="font-bold text-base hover:underline block truncate"
                  >
                    {localize(item.productNameEn, item.productNameAr)}
                  </Link>
                  <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                    {localize(item.variantTitleEn, item.variantTitleAr)} •{' '}
                    <span className="font-mono">{item.sku}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span className="font-bold" style={{ color: 'var(--color-primary)' }}>
                      {formatPrice(item.effectiveUnitPriceMinor, currency)}
                    </span>
                    {item.effectiveUnitPriceMinor < item.basePriceMinor && (
                      <span className="line-through" style={{ color: 'var(--color-muted)' }}>
                        {formatPrice(item.basePriceMinor, currency)}
                      </span>
                    )}
                    {!item.inStock && (
                      <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                        <AlertTriangle className="h-3 w-3" />
                        {localize(
                          `Only ${item.availableStockQty} left in branch`,
                          `المتوفر في الفرع ${item.availableStockQty} فقط`
                        )}
                      </span>
                    )}
                  </div>
                </div>

                {/* Quantity & Delete */}
                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <div
                    className="inline-flex items-center rounded-lg border"
                    style={{ borderColor: 'var(--color-border)' }}
                  >
                    <button
                      type="button"
                      disabled={busyItemId === item.id}
                      aria-label={localize('Decrease quantity', 'إنقاص الكمية')}
                      onClick={() => void handleQtyChange(item.id, item.qty - 1)}
                      className="p-2 hover:opacity-70 disabled:opacity-40"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[2.25rem] text-center text-sm font-bold">
                      {item.qty}
                    </span>
                    <button
                      type="button"
                      disabled={busyItemId === item.id || item.qty >= item.availableStockQty}
                      aria-label={localize('Increase quantity', 'زيادة الكمية')}
                      onClick={() => void handleQtyChange(item.id, item.qty + 1)}
                      className="p-2 hover:opacity-70 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="text-end min-w-[85px]">
                    <div className="text-sm font-extrabold">
                      {formatPrice(item.lineSubtotalMinor, currency)}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyItemId === item.id}
                    aria-label={localize('Remove item', 'حذف المنتج')}
                    onClick={() => void handleRemoveItem(item.id)}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Summary & Coupon Sidebar */}
          <aside
            className="theme-card rounded-2xl border p-5 space-y-5"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <h2 className="text-lg font-extrabold">
              {localize('Order Summary', 'ملخص السلة')}
            </h2>

            {/* Coupon Form */}
            <form onSubmit={(e) => void handleApplyCoupon(e)} className="space-y-2">
              <label className="block text-xs font-semibold">
                {localize('Promo / Coupon Code', 'كود الخصم / الكوبون')}
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag
                    className="h-3.5 w-3.5 absolute top-1/2 -translate-y-1/2 start-3"
                    style={{ color: 'var(--color-muted)' }}
                  />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                    placeholder="SAVE10"
                    className="w-full rounded-lg border ps-8 pe-3 py-2 text-xs uppercase font-mono"
                    style={{
                      backgroundColor: 'var(--color-bg)',
                      borderColor: 'var(--color-border)',
                    }}
                  />
                </div>
                <button
                  type="submit"
                  className="theme-btn border px-3 py-2 text-xs font-bold"
                  style={{
                    borderColor: 'var(--color-primary)',
                    color: 'var(--color-primary)',
                  }}
                >
                  {localize('Apply', 'تطبيق')}
                </button>
              </div>
              {couponMsg && (
                <div
                  className={`text-xs ${
                    couponMsg.type === 'ok' ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {couponMsg.text}
                </div>
              )}
              {cart.couponInfo && !cart.couponInfo.valid && (
                <div className="text-xs text-amber-700">{cart.couponInfo.invalidReason}</div>
              )}
            </form>

            <div
              className="space-y-2 border-t pt-4 text-sm"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="flex justify-between">
                <span style={{ color: 'var(--color-muted)' }}>
                  {localize('Items', 'عدد القطع')}
                </span>
                <span className="font-semibold">{cart.itemCount}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--color-muted)' }}>
                  {localize('Estimated Weight', 'الوزن التقديري')}
                </span>
                <span className="font-semibold">{(cart.totalWeightGrams / 1000).toFixed(2)} kg</span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-2">
                <span>{localize('Subtotal', 'المجموع الفرعي')}</span>
                <span style={{ color: 'var(--color-primary)' }}>
                  {formatPrice(cart.subtotalMinor, currency)}
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--color-muted)' }}>
                {localize(
                  'Taxes, promotions, loyalty discounts, and delivery fees are calculated authoritatively at checkout.',
                  'يتم احتساب الضرائب والعروض ونقاط الولاء ورسوم التوصيل بدقة في خطوة إتمام الطلب.'
                )}
              </p>
            </div>

            {hasOutOfStock ? (
              <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
                {localize(
                  'Adjust out-of-stock quantities before proceeding to checkout.',
                  'يرجى تعديل الكميات غير المتوفرة في الفرع قبل المتابعة.'
                )}
              </div>
            ) : (
              <Link
                to="/checkout"
                data-testid="proceed-to-checkout-btn"
                className="theme-btn flex w-full items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white transition hover:opacity-90"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <span>{localize('Proceed to Checkout', 'إتمام الطلب')}</span>
                <ForwardIcon className="h-4 w-4" />
              </Link>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
