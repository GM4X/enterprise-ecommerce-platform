import { Link } from 'react-router-dom';
import { Package } from 'lucide-react';
import { useI18n } from '../../i18n';
import { resolveApiUrl, type ProductDTO } from '../../lib/api';
import { useTheme } from '../../lib/theme';

interface ProductCardProps {
  product: ProductDTO;
}

export function ProductCard({ product }: ProductCardProps) {
  const { t, localize, formatPrice } = useI18n();
  const { businessProfile, tokens, selectedBranchId } = useTheme();
  const currency = businessProfile?.defaultCurrency ?? 'USD';

  const firstVariant = product.variants[0];
  const imageFileId =
    firstVariant?.imageFileId ?? product.variants.find((v) => v.imageFileId)?.imageFileId ?? null;
  const priceMinor = firstVariant ? firstVariant.priceMinor : product.minPriceMinor;
  const compareMinor = firstVariant?.compareAtPriceMinor ?? null;

  const totalStock = product.variants.reduce((sum, v) => {
    const branchEntries = selectedBranchId
      ? v.branchStock.filter((bs) => bs.branchId === selectedBranchId)
      : v.branchStock;
    return sum + branchEntries.reduce((s, bs) => s + bs.stockQty, 0);
  }, 0);

  const cardClasses =
    tokens.cardStyle === 'flat'
      ? 'rounded-xl p-4 flex flex-col justify-between transition'
      : tokens.cardStyle === 'bordered'
        ? 'rounded-xl border p-4 flex flex-col justify-between transition hover:opacity-95'
        : 'theme-card rounded-xl border p-4 flex flex-col justify-between transition hover:-translate-y-0.5';

  return (
    <article
      className={cardClasses}
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
      }}
    >
      <div className="space-y-3">
        {/* Product image or visual placeholder */}
        <Link
          to={`/products/${product.slug}`}
          className="flex h-44 items-center justify-center overflow-hidden rounded-lg border"
          style={{
            backgroundColor: 'var(--color-bg)',
            borderColor: 'var(--color-border)',
          }}
        >
          {imageFileId ? (
            <img
              src={resolveApiUrl(`/api/v1/files/${imageFileId}`)}
              alt={localize(product.nameEn, product.nameAr)}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="text-center space-y-1 px-3">
              <Package className="mx-auto h-10 w-10" style={{ color: 'var(--color-primary)' }} />
              <div className="text-[11px] font-mono" style={{ color: 'var(--color-muted)' }}>
                {firstVariant?.sku ?? product.baseSku}
              </div>
            </div>
          )}
        </Link>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--color-muted)' }}>
            <span>{localize(product.categoryNameEn, product.categoryNameAr)}</span>
            {product.brand && <span>{product.brand}</span>}
          </div>

          <Link to={`/products/${product.slug}`} className="block">
            <h3 className="font-bold text-sm sm:text-base line-clamp-2 hover:underline">
              {localize(product.nameEn, product.nameAr)}
            </h3>
          </Link>

          <p className="text-xs line-clamp-2" style={{ color: 'var(--color-muted)' }}>
            {localize(product.descriptionEn, product.descriptionAr)}
          </p>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t space-y-3" style={{ borderColor: 'var(--color-border)' }}>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-base font-extrabold" style={{ color: 'var(--color-primary)' }}>
              {formatPrice(priceMinor, currency)}
            </span>
            {compareMinor && compareMinor > priceMinor && (
              <span className="text-xs line-through" style={{ color: 'var(--color-muted)' }}>
                {formatPrice(compareMinor, currency)}
              </span>
            )}
          </div>

          <span
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: totalStock > 0 ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
              color: totalStock > 0 ? '#059669' : '#dc2626',
            }}
          >
            {totalStock > 3
              ? t.storefront.inStock
              : totalStock > 0
                ? `${totalStock} ${t.storefront.lowStock}`
                : t.storefront.outOfStock}
          </span>
        </div>

        <Link
          to={`/products/${product.slug}`}
          className="theme-btn block w-full py-2 text-center text-xs sm:text-sm font-semibold text-white transition hover:opacity-90"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          {t.storefront.viewDetails} ({product.variants.length})
        </Link>
      </div>
    </article>
  );
}
