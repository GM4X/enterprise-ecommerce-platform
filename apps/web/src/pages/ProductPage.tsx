import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Barcode, CheckCircle2, MapPin, Package, ShoppingCart } from 'lucide-react';
import { useI18n } from '../i18n';
import { api, ApiClientError, resolveApiUrl, type ProductDTO } from '../lib/api';
import { useTheme } from '../lib/theme';

export function ProductPage() {
  const { slug } = useParams<{ slug: string }>();
  const { dir, t, localize, formatPrice } = useI18n();
  const { businessProfile, branches, tokens, selectedBranchId, setSelectedBranchId } = useTheme();
  const currency = businessProfile?.defaultCurrency ?? 'USD';

  const [product, setProduct] = useState<ProductDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [qty, setQty] = useState(1);
  const [cartFeedback, setCartFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [adding, setAdding] = useState(false);

  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);
    setError(null);
    void api
      .getProductBySlug(slug)
      .then((res) => {
        if (!active) return;
        setProduct(res.product);
        if (res.product.variants.length > 0) {
          setSelectedVariantId(res.product.variants[0]!.id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Product not found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const activeVariant = useMemo(() => {
    if (!product) return null;
    return product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0] ?? null;
  }, [product, selectedVariantId]);

  const effectiveBranchId = selectedBranchId || branches[0]?.id || '';

  const selectedBranchStock = useMemo(() => {
    if (!activeVariant) return 0;
    if (effectiveBranchId) {
      return (
        activeVariant.branchStock.find((b) => b.branchId === effectiveBranchId)?.stockQty ?? 0
      );
    }
    return activeVariant.branchStock.reduce((s, b) => s + b.stockQty, 0);
  }, [activeVariant, effectiveBranchId]);

  const handleAddToCart = async () => {
    if (!activeVariant) return;
    setAdding(true);
    setCartFeedback(null);
    try {
      await api.addToCart(activeVariant.id, qty, effectiveBranchId || undefined);
      setCartFeedback({ type: 'ok', text: t.product.addedToCart });
    } catch (err) {
      const msg =
        err instanceof ApiClientError && err.status !== 404
          ? err.message
          : t.product.cartPendingNote;
      setCartFeedback({ type: 'err', text: msg });
    } finally {
      setAdding(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
        Loading...
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 space-y-4">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium hover:underline">
          <BackIcon className="h-4 w-4" />
          <span>{t.product.backToCatalog}</span>
        </Link>
        <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-700">
          {error ?? 'Product not found'}
        </div>
      </div>
    );
  }

  const isTopGallery = tokens.productLayout === 'gallery_top';
  const activeImageId =
    activeVariant?.imageFileId ?? product.variants.find((v) => v.imageFileId)?.imageFileId ?? null;
  const variantImages = product.variants.filter((v) => Boolean(v.imageFileId));

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
        style={{ color: 'var(--color-primary)' }}
      >
        <BackIcon className="h-4 w-4" />
        <span>{t.product.backToCatalog}</span>
      </Link>

      <div
        className={`grid gap-8 ${
          isTopGallery ? 'grid-cols-1 max-w-3xl mx-auto' : 'grid-cols-1 lg:grid-cols-2'
        }`}
      >
        {/* Visual Gallery Box */}
        <div className="space-y-3">
          <div
            className="theme-card flex min-h-[280px] sm:min-h-[380px] flex-col items-center justify-center overflow-hidden rounded-2xl border text-center"
            style={{ borderColor: 'var(--color-border)' }}
          >
            {activeImageId ? (
              <img
                src={resolveApiUrl(`/api/v1/files/${activeImageId}`)}
                alt={localize(product.nameEn, product.nameAr)}
                className="h-full max-h-[420px] w-full object-contain bg-white p-2"
              />
            ) : (
              <div className="p-8">
                <Package className="mx-auto h-20 w-20 mb-4" style={{ color: 'var(--color-primary)' }} />
                <div className="text-sm font-bold">{localize(product.nameEn, product.nameAr)}</div>
                {activeVariant && (
                  <div className="mt-1 text-xs font-mono" style={{ color: 'var(--color-muted)' }}>
                    {activeVariant.sku}
                  </div>
                )}
              </div>
            )}
          </div>
          {variantImages.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {variantImages.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVariantId(v.id)}
                  className="h-16 w-16 overflow-hidden rounded-lg border bg-white p-0.5"
                  style={{
                    borderColor: v.id === activeVariant?.id ? 'var(--color-primary)' : 'var(--color-border)',
                  }}
                >
                  <img
                    src={resolveApiUrl(`/api/v1/files/${v.imageFileId}`)}
                    alt={localize(v.titleEn, v.titleAr)}
                    className="h-full w-full object-cover rounded"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Details & Variant Selector */}
        <div className="space-y-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--color-muted)' }}>
              <span>{t.product.category}: {localize(product.categoryNameEn, product.categoryNameAr)}</span>
              {product.brand && (
                <>
                  <span>•</span>
                  <span>{t.product.brand}: {product.brand}</span>
                </>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold">
              {localize(product.nameEn, product.nameAr)}
            </h1>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--color-muted)' }}>
              {localize(product.descriptionEn, product.descriptionAr)}
            </p>
          </div>

          {activeVariant && (
            <div className="space-y-4">
              {/* Price */}
              <div className="flex items-baseline gap-3">
                <span className="text-2xl sm:text-3xl font-extrabold" style={{ color: 'var(--color-primary)' }}>
                  {formatPrice(activeVariant.priceMinor, currency)}
                </span>
                {activeVariant.compareAtPriceMinor &&
                  activeVariant.compareAtPriceMinor > activeVariant.priceMinor && (
                    <span className="text-base line-through" style={{ color: 'var(--color-muted)' }}>
                      {formatPrice(activeVariant.compareAtPriceMinor, currency)}
                    </span>
                  )}
              </div>

              {/* Variant Selector */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--color-muted)' }}>
                  {t.product.selectVariant}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {product.variants.map((v) => {
                    const selected = v.id === activeVariant.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setSelectedVariantId(v.id);
                          setQty(1);
                          setCartFeedback(null);
                        }}
                        className="theme-btn border p-3 text-start transition"
                        style={{
                          borderColor: selected ? 'var(--color-primary)' : 'var(--color-border)',
                          backgroundColor: selected ? 'var(--color-bg)' : 'var(--color-surface)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold">{localize(v.titleEn, v.titleAr)}</span>
                          <span className="text-xs font-bold" style={{ color: 'var(--color-primary)' }}>
                            {formatPrice(v.priceMinor, currency)}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] font-mono" style={{ color: 'var(--color-muted)' }}>
                          {v.sku}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Metadata: SKU, Barcode, Weight */}
              <div
                className="grid grid-cols-3 gap-2 rounded-xl border p-3 text-xs"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
              >
                <div>
                  <div style={{ color: 'var(--color-muted)' }}>{t.product.sku}</div>
                  <div className="font-mono font-semibold mt-0.5">{activeVariant.sku}</div>
                </div>
                <div>
                  <div className="flex items-center gap-1" style={{ color: 'var(--color-muted)' }}>
                    <Barcode className="h-3.5 w-3.5" />
                    <span>{t.product.barcode}</span>
                  </div>
                  <div className="font-mono font-semibold mt-0.5">{activeVariant.barcode ?? '—'}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--color-muted)' }}>{t.product.weight}</div>
                  <div className="font-semibold mt-0.5">
                    {activeVariant.weightGrams || product.weightGrams} {t.product.grams}
                  </div>
                </div>
              </div>

              {/* Branch Stock Matrix */}
              <div
                className="rounded-xl border p-4 space-y-2.5"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <MapPin className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
                    <span>{t.product.branchAvailability}</span>
                  </div>
                  {branches.length > 0 && (
                    <select
                      aria-label={t.nav.branch}
                      value={effectiveBranchId}
                      onChange={(e) => setSelectedBranchId(e.target.value)}
                      className="rounded border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--color-bg)',
                        borderColor: 'var(--color-border)',
                      }}
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {localize(b.nameEn, b.nameAr)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeVariant.branchStock.map((bs) => {
                    const isCurrent = bs.branchId === effectiveBranchId;
                    return (
                      <div
                        key={bs.branchId}
                        className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
                        style={{
                          borderColor: isCurrent ? 'var(--color-primary)' : 'var(--color-border)',
                          backgroundColor: 'var(--color-bg)',
                        }}
                      >
                        <span className="font-medium">
                          {localize(bs.branchNameEn, bs.branchNameAr)} ({bs.branchCode})
                        </span>
                        <span
                          className="font-bold"
                          style={{ color: bs.stockQty > 0 ? '#059669' : '#dc2626' }}
                        >
                          {bs.stockQty} {t.storefront.unitsAvailable}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Quantity & Add to Cart */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="qty-input" className="text-xs font-semibold">
                    {t.product.quantity}
                  </label>
                  <input
                    id="qty-input"
                    type="number"
                    min={1}
                    max={Math.max(1, selectedBranchStock)}
                    value={qty}
                    onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 rounded-lg border px-3 py-2 text-sm text-center"
                    style={{
                      backgroundColor: 'var(--color-surface)',
                      borderColor: 'var(--color-border)',
                    }}
                  />
                </div>

                <button
                  type="button"
                  disabled={adding || selectedBranchStock <= 0}
                  onClick={() => void handleAddToCart()}
                  className="theme-btn flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-45"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <ShoppingCart className="h-4 w-4" />
                  <span>
                    {selectedBranchStock <= 0 ? t.storefront.outOfStock : t.product.addToCart}
                  </span>
                </button>
              </div>

              {cartFeedback && (
                <div
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                    cartFeedback.type === 'ok'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-amber-300 bg-amber-50 text-amber-800'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{cartFeedback.text}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
