import { useCallback, useEffect, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { api, type ProductDTO } from '../lib/api';
import { useTheme } from '../lib/theme';
import { HomepageSectionRenderer } from '../components/storefront/HomepageSectionRenderer';
import { ProductCard } from '../components/storefront/ProductCard';

export function HomePage() {
  const { t, localize } = useI18n();
  const { categories, selectedBranchId, loading: bootstrapLoading, error: bootstrapError } = useTheme();

  const [featuredProducts, setFeaturedProducts] = useState<ProductDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState<'newest' | 'price_asc' | 'price_desc' | 'name'>('newest');

  useEffect(() => {
    let active = true;
    void api
      .getProducts({
        featured: true,
        branchId: selectedBranchId || undefined,
        limit: 4,
      })
      .then((res) => {
        if (active) setFeaturedProducts(res.items);
      })
      .catch(() => {
        if (active) setFeaturedProducts([]);
      });
    return () => {
      active = false;
    };
  }, [selectedBranchId]);

  const loadCatalog = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const minMinor = minPrice.trim() ? Math.round(Number(minPrice) * 100) : undefined;
      const maxMinor = maxPrice.trim() ? Math.round(Number(maxPrice) * 100) : undefined;

      const res = await api.getProducts({
        categoryId: selectedCategoryId || undefined,
        branchId: selectedBranchId || undefined,
        q: appliedQ || undefined,
        minPriceMinor: minMinor !== undefined && !Number.isNaN(minMinor) ? minMinor : undefined,
        maxPriceMinor: maxMinor !== undefined && !Number.isNaN(maxMinor) ? maxMinor : undefined,
        sort,
        page,
        limit: 12,
      });
      setProducts(res.items);
      setTotal(res.total);
      setTotalPages(Math.max(1, res.totalPages));
    } catch {
      setProducts([]);
      setTotal(0);
      setTotalPages(1);
    } finally {
      setLoadingProducts(false);
    }
  }, [selectedCategoryId, selectedBranchId, appliedQ, minPrice, maxPrice, sort, page]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedQ(searchInput.trim());
  };

  const handleClear = () => {
    setSearchInput('');
    setAppliedQ('');
    setSelectedCategoryId('');
    setMinPrice('');
    setMaxPrice('');
    setSort('newest');
    setPage(1);
  };

  const handleSelectCategory = (catId: string) => {
    setSelectedCategoryId(catId);
    setPage(1);
    const el = document.getElementById('catalog-section');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (bootstrapLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
        Loading storefront...
      </div>
    );
  }

  if (bootstrapError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-700">
          {bootstrapError}
        </div>
      </div>
    );
  }

  const catalogSection = (
    <section id="catalog-section" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
          <span>
            {t.storefront.newArrivalsTitle} ({total})
          </span>
        </h2>
      </div>

      {/* Search & Filter Toolbar */}
      <form
        onSubmit={handleSearchSubmit}
        className="theme-card rounded-xl border p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div className="lg:col-span-2 relative flex items-center">
          <Search
            className="h-4 w-4 absolute start-3 pointer-events-none"
            style={{ color: 'var(--color-muted)' }}
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t.storefront.searchPlaceholder}
            className="w-full rounded-lg border ps-9 pe-3 py-2 text-sm outline-none"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-text)',
            }}
          />
        </div>

        <select
          aria-label={t.storefront.allCategories}
          value={selectedCategoryId}
          onChange={(e) => {
            setSelectedCategoryId(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border px-3 py-2 text-sm outline-none"
          style={{
            backgroundColor: 'var(--color-bg)',
            borderColor: 'var(--color-border)',
            color: 'var(--color-text)',
          }}
        >
          <option value="">{t.storefront.allCategories}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.parentId ? '↳ ' : ''}
              {localize(c.nameEn, c.nameAr)}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <input
            type="number"
            min="0"
            step="0.01"
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value);
              setPage(1);
            }}
            placeholder={t.storefront.minPrice}
            className="w-1/2 rounded-lg border px-2.5 py-2 text-sm outline-none"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-text)',
            }}
          />
          <input
            type="number"
            min="0"
            step="0.01"
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value);
              setPage(1);
            }}
            placeholder={t.storefront.maxPrice}
            className="w-1/2 rounded-lg border px-2.5 py-2 text-sm outline-none"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-text)',
            }}
          />
        </div>

        <select
          aria-label="Sort products"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as typeof sort);
            setPage(1);
          }}
          className="rounded-lg border px-3 py-2 text-sm outline-none"
          style={{
            backgroundColor: 'var(--color-bg)',
            borderColor: 'var(--color-border)',
            color: 'var(--color-text)',
          }}
        >
          <option value="newest">{t.storefront.sortNewest}</option>
          <option value="price_asc">{t.storefront.sortPriceAsc}</option>
          <option value="price_desc">{t.storefront.sortPriceDesc}</option>
          <option value="name">{t.storefront.sortName}</option>
        </select>

        <div className="flex gap-2">
          <button
            type="submit"
            className="theme-btn flex-1 px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {t.storefront.searchButton}
          </button>
          {(appliedQ || selectedCategoryId || minPrice || maxPrice) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label={t.storefront.clearFilters}
              className="theme-btn border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </form>

      {/* Product Grid */}
      {loadingProducts ? (
        <div className="py-12 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
          ...
        </div>
      ) : products.length === 0 ? (
        <div
          className="rounded-xl border py-12 text-center text-sm"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
        >
          {t.storefront.noProducts}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-4">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="theme-btn border px-4 py-1.5 text-sm disabled:opacity-40"
            style={{ borderColor: 'var(--color-border)' }}
          >
            {t.storefront.previousPage}
          </button>
          <span className="text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
            {t.storefront.pageOf
              .replace('{page}', String(page))
              .replace('{total}', String(totalPages))}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="theme-btn border px-4 py-1.5 text-sm disabled:opacity-40"
            style={{ borderColor: 'var(--color-border)' }}
          >
            {t.storefront.nextPage}
          </button>
        </div>
      )}
    </section>
  );

  return (
    <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <HomepageSectionRenderer
        featuredProducts={featuredProducts}
        catalogSection={catalogSection}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={handleSelectCategory}
      />
    </main>
  );
}
