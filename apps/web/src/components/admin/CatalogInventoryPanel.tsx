import React, { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Package, Plus, Save, Trash2 } from 'lucide-react';
import {
  apiFetch,
  resolveApiUrl,
  uploadMediaFile,
  type BranchDTO,
  type CategoryDTO,
  type ProductDTO,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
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
  const { hasPermission } = useAuth();
  const canWriteCatalog = hasPermission('catalog:write');
  const canReadInventory = hasPermission('inventory:read');
  const canAdjustInventory = hasPermission('inventory:adjust');
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [inventory, setInventory] = useState<BranchInventoryItem[]>([]);
  const [invBranchFilter, setInvBranchFilter] = useState('');
  const [stockDrafts, setStockDrafts] = useState<Record<string, number>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [catForm, setCatForm] = useState({
    slug: '',
    nameEn: '',
    nameAr: '',
    parentId: '',
    imageFileId: null as string | null,
  });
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
    imageFileId: null as string | null,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [catRes, prodRes, invRes] = await Promise.all([
        apiFetch<{ categories: CategoryDTO[] }>('/api/v1/admin/categories').catch(() => ({ categories: [] })),
        apiFetch<{ items: ProductDTO[] }>('/api/v1/admin/products?limit=100').catch(() => ({ items: [] })),
        canReadInventory
          ? apiFetch<{ inventory: BranchInventoryItem[] }>(
              `/api/v1/admin/inventory${invBranchFilter ? `?branchId=${encodeURIComponent(invBranchFilter)}` : ''}`
            )
          : Promise.resolve({ inventory: [] as BranchInventoryItem[] }),
      ]);
      setCategories(catRes.categories);
      setProducts(prodRes.items);
      setInventory(invRes.inventory);
      const map: Record<string, number> = {};
      for (const item of invRes.inventory) {
        map[`${item.branchId}::${item.variantId}`] = item.stockQty;
      }
      setStockDrafts(map);
      const pMap: Record<string, string> = {};
      for (const p of prodRes.items) {
        const fv = p.variants[0];
        if (fv) pMap[fv.id] = (fv.priceMinor / 100).toFixed(2);
      }
      setPriceDrafts(pMap);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [invBranchFilter, canReadInventory, localize]);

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

  const handleUploadImage = async (target: 'new-cat' | 'new-prod' | string, file: File | null, variantId?: string) => {
    if (!file) return;
    setUploadingKey(target);
    setError(null);
    setSuccess(null);
    try {
      const uploaded = await uploadMediaFile(file, 'product');
      if (target === 'new-cat') {
        setCatForm((prev) => ({ ...prev, imageFileId: uploaded.fileId }));
      } else if (target === 'new-prod') {
        setProdForm((prev) => ({ ...prev, imageFileId: uploaded.fileId }));
      } else if (variantId) {
        await apiFetch(`/api/v1/admin/variants/${variantId}`, {
          method: 'PUT',
          body: { imageFileId: uploaded.fileId },
        });
        await load();
        setSuccess(localize('Product image uploaded and saved.', 'تم رفع صورة المنتج وحفظها.'));
      }
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setUploadingKey(null);
    }
  };

  const handleUpdateVariantPrice = async (variantId: string) => {
    const raw = priceDrafts[variantId];
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/variants/${variantId}`, {
        method: 'PUT',
        body: { priceMinor: Math.round(num * 100) },
      });
      await load();
      setSuccess(localize('Product price updated.', 'تم تحديث سعر المنتج.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleDeleteProduct = async (product: ProductDTO) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/products/${product.id}`, { method: 'DELETE' });
      await load();
      setSuccess(localize('Product deleted.', 'تم حذف المنتج.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleDeleteCategory = async (cat: CategoryDTO) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/categories/${cat.id}`, { method: 'DELETE' });
      await load();
      setSuccess(localize('Category deleted.', 'تم حذف القسم.'));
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
          imageFileId: catForm.imageFileId,
          isActive: true,
        },
      });
      setCatForm({ slug: '', nameEn: '', nameAr: '', parentId: '', imageFileId: null });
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
          imageFileId: prodForm.imageFileId,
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
        imageFileId: null,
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
      {canReadInventory && (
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
                    {canAdjustInventory && <th className="py-2 ps-2">{localize('Save', 'حفظ')}</th>}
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
                          {canAdjustInventory ? (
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
                          ) : (
                            <span className="font-semibold">{item.stockQty}</span>
                          )}
                        </td>
                        {canAdjustInventory && (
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
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      )}

      {/* Catalog Products & Quick Creators */}
      {canWriteCatalog && (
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
              <div className="flex flex-wrap items-center gap-3">
                <label
                  className="theme-btn inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>
                    {uploadingKey === 'new-cat'
                      ? localize('Uploading...', 'جارٍ الرفع...')
                      : localize('Category Image (Optional)', 'صورة القسم (اختياري)')}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={uploadingKey !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      void handleUploadImage('new-cat', f);
                    }}
                  />
                </label>
                {catForm.imageFileId && (
                  <img
                    src={resolveApiUrl(`/api/v1/files/${catForm.imageFileId}`)}
                    alt="Category Preview"
                    className="h-9 w-9 rounded border object-cover bg-white"
                  />
                )}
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
              <div className="flex flex-wrap items-center gap-3">
                <label
                  className="theme-btn inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>
                    {uploadingKey === 'new-prod'
                      ? localize('Uploading...', 'جارٍ الرفع...')
                      : localize('Upload Product Image', 'رفع صورة المنتج')}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={uploadingKey !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      void handleUploadImage('new-prod', f);
                    }}
                  />
                </label>
                {prodForm.imageFileId && (
                  <img
                    src={resolveApiUrl(`/api/v1/files/${prodForm.imageFileId}`)}
                    alt="Product Preview"
                    className="h-10 w-10 rounded border object-cover bg-white"
                  />
                )}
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
      )}

      {/* Products List */}
      <PanelCard title={localize('Catalog Products & Images', 'قائمة المنتجات وصورها')}>
        <div className="space-y-2">
          {products.map((p) => {
            const firstVariant = p.variants[0];
            const imgId = firstVariant?.imageFileId ?? p.variants.find((v) => v.imageFileId)?.imageFileId ?? null;
            return (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white"
                    style={{ borderColor: 'var(--color-border)' }}
                  >
                    {imgId ? (
                      <img
                        src={resolveApiUrl(`/api/v1/files/${imgId}`)}
                        alt={localize(p.nameEn, p.nameAr)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Package className="h-5 w-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{localize(p.nameEn, p.nameAr)}</div>
                    <div className="font-mono text-xs" style={{ color: 'var(--color-muted)' }}>
                      {p.baseSku} • {p.variants.length} {localize('variants', 'خيارات')} — {formatPrice(p.minPriceMinor)}
                    </div>
                  </div>
                </div>
                {canWriteCatalog && firstVariant && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      aria-label={localize('Price', 'السعر')}
                      value={priceDrafts[firstVariant.id] ?? (firstVariant.priceMinor / 100).toFixed(2)}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [firstVariant.id]: e.target.value }))
                      }
                      className="w-24 rounded-lg border px-2 py-1 text-xs"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleUpdateVariantPrice(firstVariant.id)}
                      className="theme-btn inline-flex items-center gap-1 border px-2.5 py-1.5 text-xs font-semibold"
                      style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                    >
                      <Save className="h-3 w-3" />
                      {localize('Price', 'حفظ السعر')}
                    </button>
                    <label
                      className="theme-btn inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                      style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>
                        {uploadingKey === p.id
                          ? localize('Uploading...', 'جارٍ الرفع...')
                          : imgId
                            ? localize('Change Image', 'تغيير الصورة')
                            : localize('Upload Image', 'رفع صورة')}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={uploadingKey !== null}
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          e.target.value = '';
                          void handleUploadImage(p.id, f, firstVariant.id);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProduct(p)}
                      title={localize('Delete product', 'حذف المنتج')}
                      className="rounded-lg border p-1.5 text-red-600 hover:bg-red-50"
                      style={{ borderColor: 'var(--color-border)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </PanelCard>

      {/* Categories List */}
      <PanelCard title={localize(`Categories (${categories.length})`, `الأقسام (${categories.length})`)}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {cat.imageFileId && (
                  <img
                    src={resolveApiUrl(`/api/v1/files/${cat.imageFileId}`)}
                    alt={localize(cat.nameEn, cat.nameAr)}
                    className="h-8 w-8 rounded object-cover border bg-white shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="font-semibold truncate">{localize(cat.nameEn, cat.nameAr)}</div>
                  <div className="font-mono text-[10px]" style={{ color: 'var(--color-muted)' }}>
                    {cat.slug}
                  </div>
                </div>
              </div>
              {canWriteCatalog && (
                <button
                  type="button"
                  onClick={() => void handleDeleteCategory(cat)}
                  title={localize('Delete category', 'حذف القسم')}
                  className="rounded p-1 text-red-600 hover:bg-red-50 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </PanelCard>
    </div>
  );
}
