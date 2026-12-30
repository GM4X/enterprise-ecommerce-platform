import React, { useCallback, useEffect, useState } from 'react';
import { Package, Plus } from 'lucide-react';
import {
  apiFetch,
  type BranchDTO,
  type CategoryDTO,
  type ProductDTO,
} from '../../lib/api';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

interface BranchInventoryItem {
  id: string;
  branchId: string;
  branchCode: string;
  branchNameEn: string;
  branchNameAr: string;
  variantId: string;
  sku: string;
  productNameEn: string;
  productNameAr: string;
  variantTitleEn: string;
  variantTitleAr: string;
  stockQty: number;
  reservedQty: number;
  lowStockThreshold: number;
}

export function CatalogInventoryPanel({ branches }: { branches: BranchDTO[] }) {
  const { localize, formatPrice } = useI18n();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [inventory, setInventory] = useState<BranchInventoryItem[]>([]);
  const [invBranchFilter, setInvBranchFilter] = useState('');
  const [stockDrafts, setStockDrafts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [catForm, setCatForm] = useState({ slug: '', nameEn: '', nameAr: '', parentId: '' });
  const [prodForm, setProdForm] = useState({
    categoryId: '',
    slug: '',
    nameEn: '',
    nameAr: '',
    baseSku: '',
    variantSku: '',
    variantTitleEn: 'Standard',
    variantTitleAr: 'قياسي',
    priceMajor: '49.00',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [catRes, prodRes, invRes] = await Promise.all([
        apiFetch<{ categories: CategoryDTO[] }>('/api/v1/admin/categories').catch(() => ({ categories: [] })),
        apiFetch<{ items: ProductDTO[] }>('/api/v1/admin/products?limit=100').catch(() => ({ items: [] })),
        apiFetch<{ inventory: BranchInventoryItem[] }>(
          `/api/v1/admin/inventory${invBranchFilter ? `?branchId=${encodeURIComponent(invBranchFilter)}` : ''}`
        ),
      ]);
      setCategories(catRes.categories);
      setProducts(prodRes.items);
      setInventory(invRes.inventory);
      const map: Record<string, number> = {};
      for (const item of invRes.inventory) {
        map[`${item.branchId}::${item.variantId}`] = item.stockQty;
      }
      setStockDrafts(map);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [invBranchFilter, localize]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdjustStock = async (branchId: string, variantId: string) => {
    setError(null);
    setSuccess(null);
    const key = `${branchId}::${variantId}`;
    const stockQty = stockDrafts[key] ?? 0;
    try {
      await apiFetch('/api/v1/admin/inventory', {
        method: 'PUT',
        body: { branchId, variantId, stockQty },
      });
      await load();
      setSuccess(localize('Branch inventory updated.', 'تم تحديث مخزون الفرع.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/v1/admin/categories', {
        method: 'POST',
        body: {
          slug: catForm.slug.trim(),
          nameEn: catForm.nameEn,
          nameAr: catForm.nameAr,
          parentId: catForm.parentId || null,
          isActive: true,
        },
      });
      setCatForm({ slug: '', nameEn: '', nameAr: '', parentId: '' });
      await load();
      setSuccess(localize('Category created.', 'تم إنشاء القسم بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const prodRes = await apiFetch<{ product: ProductDTO }>('/api/v1/admin/products', {
        method: 'POST',
        body: {
          categoryId: prodForm.categoryId || categories[0]?.id,
          slug: prodForm.slug.trim(),
          nameEn: prodForm.nameEn,
          nameAr: prodForm.nameAr,
          baseSku: prodForm.baseSku.trim(),
          status: 'active',
          taxable: true,
        },
      });
      await apiFetch('/api/v1/admin/variants', {
        method: 'POST',
        body: {
          productId: prodRes.product.id,
          sku: prodForm.variantSku.trim() || `${prodForm.baseSku.trim()}-DEF`,
          titleEn: prodForm.variantTitleEn,
          titleAr: prodForm.variantTitleAr,
          priceMinor: Math.round(Number(prodForm.priceMajor) * 100),
          isActive: true,
        },
      });
      setProdForm({
        categoryId: '',
        slug: '',
        nameEn: '',
        nameAr: '',
        baseSku: '',
        variantSku: '',
        variantTitleEn: 'Standard',
        variantTitleAr: 'قياسي',
        priceMajor: '49.00',
      });
      await load();
      setSuccess(localize('Product & initial variant created.', 'تم إنشاء المنتج والخيار الأولي بنجاح.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      {/* Branch Inventory Manager */}
      <PanelCard
        title={localize('Branch Inventory Manager', 'إدارة مخزون الفروع')}
        subtitle={localize(
          'Adjust branch stock levels independently. Branch managers are restricted to their assigned branch.',
          'تعديل كميات المخزون لكل فرع على حدة.'
        )}
        actions={
          <select
            value={invBranchFilter}
            onChange={(e) => setInvBranchFilter(e.target.value)}
            className="rounded-lg border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <option value="">{localize('All Authorized Branches', 'جميع الفروع')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {localize(b.nameEn, b.nameAr)}
              </option>
            ))}
          </select>
        }
      >
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}>
                  <th className="py-2 pe-3">{localize('Branch', 'الفرع')}</th>
                  <th className="py-2 px-2">SKU</th>
                  <th className="py-2 px-2">{localize('Product / Variant', 'المنتج / الخيار')}</th>
                  <th className="py-2 px-2">{localize('Reserved', 'المحجوز')}</th>
                  <th className="py-2 px-2">{localize('Stock Qty', 'الكمية المتاحة')}</th>
                  <th className="py-2 ps-2">{localize('Save', 'حفظ')}</th>
                </tr>
              </thead>
              <tbody>
                {inventory.map((item) => {
                  const key = `${item.branchId}::${item.variantId}`;
                  const isLow = item.stockQty <= item.lowStockThreshold;
                  return (
                    <tr key={item.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                      <td className="py-2 pe-3 font-mono text-xs">{item.branchCode}</td>
                      <td className="py-2 px-2 font-mono text-xs">{item.sku}</td>
                      <td className="py-2 px-2">
                        <div className="font-medium">{localize(item.productNameEn, item.productNameAr)}</div>
                        <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                          {localize(item.variantTitleEn, item.variantTitleAr)}
                        </div>
                      </td>
                      <td className="py-2 px-2">{item.reservedQty}</td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          value={stockDrafts[key] ?? item.stockQty}
                          onChange={(e) =>
                            setStockDrafts({ ...stockDrafts, [key]: Math.max(0, Number(e.target.value)) })
                          }
                          className={`w-24 rounded-lg border px-2 py-1 text-sm ${isLow ? 'border-amber-500' : ''}`}
                          style={{ backgroundColor: 'var(--color-bg)', borderColor: isLow ? undefined : 'var(--color-border)' }}
                        />
                      </td>
                      <td className="py-2 ps-2">
                        <button
                          type="button"
                          onClick={() => void handleAdjustStock(item.branchId, item.variantId)}
                          className="theme-btn px-3 py-1 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--color-primary)' }}
                        >
                          {localize('Update', 'تحديث')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      {/* Catalog Products & Quick Creators */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <PanelCard title={localize('Create Category', 'إنشاء قسم جديد')}>
          <form onSubmit={handleCreateCategory} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                placeholder="slug (e.g. smart-home)"
                value={catForm.slug}
                onChange={(e) => setCatForm({ ...catForm, slug: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <select
                value={catForm.parentId}
                onChange={(e) => setCatForm({ ...catForm, parentId: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                <option value="">{localize('Root Category', 'قسم رئيسي')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {localize(c.nameEn, c.nameAr)}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder={localize('Name (EN)', 'الاسم (إنجليزي)')}
                value={catForm.nameEn}
                onChange={(e) => setCatForm({ ...catForm, nameEn: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                required
                placeholder={localize('Name (AR)', 'الاسم (عربي)')}
                value={catForm.nameAr}
                onChange={(e) => setCatForm({ ...catForm, nameAr: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
            </div>
            <button
              type="submit"
              className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="h-4 w-4" />
              {localize('Add Category', 'إضافة قسم')}
            </button>
          </form>
        </PanelCard>

        <PanelCard title={localize('Create Product + Initial Variant', 'إنشاء منتج جديد مع خيار')}>
          <form onSubmit={handleCreateProduct} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                required
                value={prodForm.categoryId || categories[0]?.id || ''}
                onChange={(e) => setProdForm({ ...prodForm, categoryId: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {localize(c.nameEn, c.nameAr)}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="slug (e.g. wireless-dock)"
                value={prodForm.slug}
                onChange={(e) => setProdForm({ ...prodForm, slug: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                required
                placeholder={localize('Product Name (EN)', 'اسم المنتج (إنجليزي)')}
                value={prodForm.nameEn}
                onChange={(e) => setProdForm({ ...prodForm, nameEn: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                required
                placeholder={localize('Product Name (AR)', 'اسم المنتج (عربي)')}
                value={prodForm.nameAr}
                onChange={(e) => setProdForm({ ...prodForm, nameAr: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                required
                placeholder={localize('Base SKU', 'رمز SKU الأساسي')}
                value={prodForm.baseSku}
                onChange={(e) => setProdForm({ ...prodForm, baseSku: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                required
                type="number"
                step="0.01"
                min="0"
                placeholder={localize('Price (major)', 'السعر')}
                value={prodForm.priceMajor}
                onChange={(e) => setProdForm({ ...prodForm, priceMajor: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
            </div>
            <button
              type="submit"
              className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Package className="h-4 w-4" />
              {localize('Create Product', 'إنشاء المنتج')}
            </button>
          </form>
        </PanelCard>
      </div>

      {/* Products List */}
      <PanelCard title={localize('Catalog Products', 'قائمة المنتجات')}>
        <div className="space-y-2">
          {products.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div>
                <span className="font-semibold">{localize(p.nameEn, p.nameAr)}</span>
                <span className="ms-2 font-mono text-xs" style={{ color: 'var(--color-muted)' }}>
                  {p.baseSku}
                </span>
              </div>
              <div className="text-xs">
                {p.variants.length} {localize('variants', 'خيارات')} — {formatPrice(p.minPriceMinor)}
              </div>
            </div>
          ))}
        </div>
      </PanelCard>
    </div>
  );
}
