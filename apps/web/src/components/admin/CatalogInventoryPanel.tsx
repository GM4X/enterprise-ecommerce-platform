import React, { useCallback, useEffect, useState } from 'react';
import { HelpCircle, ImagePlus, Package, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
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

function slugifyAscii(text: string, prefix: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (cleaned.length >= 2) return cleaned;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function generateSku(prefix = 'PRD'): string {
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return `${prefix}-${Date.now().toString(36).toUpperCase().slice(-4)}-${rand}`;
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
    descriptionEn: '',
    descriptionAr: '',
    parentId: '',
    imageFileId: null as string | null,
  });

  const [prodForm, setProdForm] = useState({
    categoryId: '',
    slug: '',
    nameEn: '',
    nameAr: '',
    descriptionEn: '',
    descriptionAr: '',
    brand: '',
    baseSku: '',
    variantSku: '',
    barcode: '',
    variantTitleEn: 'Standard',
    variantTitleAr: 'قياسي',
    priceMajor: '',
    compareAtMajor: '',
    weightGrams: '0',
    initialStock: '10',
    stockBranchId: 'ALL',
    isFeatured: false,
    status: 'active' as 'active' | 'draft',
    imageFileId: null as string | null,
  });

  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    categoryId: '',
    nameEn: '',
    nameAr: '',
    descriptionEn: '',
    descriptionAr: '',
    brand: '',
    isFeatured: false,
    status: 'active' as 'active' | 'draft' | 'archived',
    variantId: '',
    priceMajor: '',
    compareAtMajor: '',
    barcode: '',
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

  const handleUploadImage = async (
    target: 'new-cat' | 'new-prod' | string,
    file: File | null,
    variantId?: string
  ) => {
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

  const startEditingProduct = (p: ProductDTO) => {
    const fv = p.variants[0];
    setEditingProductId(p.id);
    setEditForm({
      categoryId: p.categoryId,
      nameEn: p.nameEn,
      nameAr: p.nameAr,
      descriptionEn: p.descriptionEn ?? '',
      descriptionAr: p.descriptionAr ?? '',
      brand: p.brand ?? '',
      isFeatured: p.isFeatured,
      status: p.status,
      variantId: fv?.id ?? '',
      priceMajor: fv ? (fv.priceMinor / 100).toFixed(2) : '0.00',
      compareAtMajor: fv?.compareAtPriceMinor ? (fv.compareAtPriceMinor / 100).toFixed(2) : '',
      barcode: fv?.barcode ?? '',
    });
  };

  const handleSaveEditProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProductId) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/products/${editingProductId}`, {
        method: 'PUT',
        body: {
          categoryId: editForm.categoryId,
          nameEn: editForm.nameEn.trim() || editForm.nameAr.trim(),
          nameAr: editForm.nameAr.trim() || editForm.nameEn.trim(),
          descriptionEn: editForm.descriptionEn.trim() || null,
          descriptionAr: editForm.descriptionAr.trim() || null,
          brand: editForm.brand.trim() || null,
          isFeatured: editForm.isFeatured,
          status: editForm.status,
        },
      });
      if (editForm.variantId) {
        const pNum = Number(editForm.priceMajor);
        const cmpNum = editForm.compareAtMajor.trim() ? Number(editForm.compareAtMajor) : null;
        await apiFetch(`/api/v1/admin/variants/${editForm.variantId}`, {
          method: 'PUT',
          body: {
            priceMinor: Number.isFinite(pNum) && pNum >= 0 ? Math.round(pNum * 100) : 0,
            compareAtPriceMinor:
              cmpNum !== null && Number.isFinite(cmpNum) && cmpNum >= 0
                ? Math.round(cmpNum * 100)
                : null,
            barcode: editForm.barcode.trim() || null,
          },
        });
      }
      setEditingProductId(null);
      await load();
      setSuccess(localize('Product details updated.', 'تم تحديث بيانات المنتج بنجاح.'));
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
    const nameAr = catForm.nameAr.trim() || catForm.nameEn.trim();
    const nameEn = catForm.nameEn.trim() || catForm.nameAr.trim();
    if (!nameAr && !nameEn) {
      setError(localize('Category name is required.', 'يرجى إدخال اسم القسم.'));
      return;
    }
    const slug = catForm.slug.trim()
      ? slugifyAscii(catForm.slug.trim(), 'cat')
      : slugifyAscii(nameEn, 'cat');
    try {
      await apiFetch('/api/v1/admin/categories', {
        method: 'POST',
        body: {
          slug,
          nameEn,
          nameAr,
          descriptionEn: catForm.descriptionEn.trim() || null,
          descriptionAr: catForm.descriptionAr.trim() || null,
          parentId: catForm.parentId || null,
          imageFileId: catForm.imageFileId,
          isActive: true,
        },
      });
      setCatForm({
        slug: '',
        nameEn: '',
        nameAr: '',
        descriptionEn: '',
        descriptionAr: '',
        parentId: '',
        imageFileId: null,
      });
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
    const nameAr = prodForm.nameAr.trim() || prodForm.nameEn.trim();
    const nameEn = prodForm.nameEn.trim() || prodForm.nameAr.trim();
    if (!nameAr && !nameEn) {
      setError(localize('Product name is required.', 'يرجى إدخال اسم المنتج.'));
      return;
    }
    const priceNum = Number(prodForm.priceMajor);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setError(localize('Please enter a valid price.', 'يرجى إدخال سعر صحيح.'));
      return;
    }

    const baseSku = prodForm.baseSku.trim() || generateSku('SKU');
    const variantSku = prodForm.variantSku.trim() || `${baseSku}-01`;
    const slug = prodForm.slug.trim()
      ? slugifyAscii(prodForm.slug.trim(), 'prod')
      : slugifyAscii(nameEn, 'prod');
    const cmpNum = prodForm.compareAtMajor.trim() ? Number(prodForm.compareAtMajor) : null;

    try {
      const prodRes = await apiFetch<{ product: ProductDTO }>('/api/v1/admin/products', {
        method: 'POST',
        body: {
          categoryId: prodForm.categoryId || categories[0]?.id,
          slug,
          nameEn,
          nameAr,
          descriptionEn: prodForm.descriptionEn.trim() || null,
          descriptionAr: prodForm.descriptionAr.trim() || null,
          brand: prodForm.brand.trim() || null,
          baseSku,
          status: prodForm.status,
          isFeatured: prodForm.isFeatured,
          weightGrams: Math.max(0, Math.round(Number(prodForm.weightGrams) || 0)),
          taxable: true,
        },
      });
      const varRes = await apiFetch<{ variant: { id: string } }>('/api/v1/admin/variants', {
        method: 'POST',
        body: {
          productId: prodRes.product.id,
          sku: variantSku,
          barcode: prodForm.barcode.trim() || null,
          titleEn: prodForm.variantTitleEn.trim() || 'Standard',
          titleAr: prodForm.variantTitleAr.trim() || 'قياسي',
          priceMinor: Math.round(priceNum * 100),
          compareAtPriceMinor:
            cmpNum !== null && Number.isFinite(cmpNum) && cmpNum > 0
              ? Math.round(cmpNum * 100)
              : null,
          weightGrams: Math.max(0, Math.round(Number(prodForm.weightGrams) || 0)),
          imageFileId: prodForm.imageFileId,
          isActive: true,
        },
      });

      const qty = Math.max(0, Math.round(Number(prodForm.initialStock) || 0));
      if (qty > 0 && canAdjustInventory && varRes.variant?.id && branches.length > 0) {
        const targetBranches =
          prodForm.stockBranchId === 'ALL'
            ? branches
            : branches.filter((b) => b.id === prodForm.stockBranchId);
        await Promise.all(
          targetBranches.map((b) =>
            apiFetch('/api/v1/admin/inventory', {
              method: 'PUT',
              body: { branchId: b.id, variantId: varRes.variant.id, stockQty: qty },
            }).catch(() => undefined)
          )
        );
      }

      setProdForm({
        categoryId: '',
        slug: '',
        nameEn: '',
        nameAr: '',
        descriptionEn: '',
        descriptionAr: '',
        brand: '',
        baseSku: '',
        variantSku: '',
        barcode: '',
        variantTitleEn: 'Standard',
        variantTitleAr: 'قياسي',
        priceMajor: '',
        compareAtMajor: '',
        weightGrams: '0',
        initialStock: '10',
        stockBranchId: 'ALL',
        isFeatured: false,
        status: 'active',
        imageFileId: null,
      });
      await load();
      setSuccess(localize('Product, variant & stock created successfully.', 'تم إنشاء المنتج والمخزون بنجاح وهو متاح الآن بالمتجر.'));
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
                  placeholder={localize('Category Name (AR)', 'اسم القسم (عربي)')}
                  value={catForm.nameAr}
                  onChange={(e) => setCatForm({ ...catForm, nameAr: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  placeholder={localize('Category Name (EN - optional)', 'اسم القسم (إنجليزي - اختياري)')}
                  value={catForm.nameEn}
                  onChange={(e) => setCatForm({ ...catForm, nameEn: e.target.value })}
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
                  placeholder={localize('URL Slug (optional - auto)', 'الرابط المختصر (تلقائي إذا تُرك فارغاً)')}
                  value={catForm.slug}
                  onChange={(e) => setCatForm({ ...catForm, slug: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  placeholder={localize('Description (AR - optional)', 'وصف مختصر (عربي - اختياري)')}
                  value={catForm.descriptionAr}
                  onChange={(e) => setCatForm({ ...catForm, descriptionAr: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  placeholder={localize('Description (EN - optional)', 'وصف مختصر (إنجليزي - اختياري)')}
                  value={catForm.descriptionEn}
                  onChange={(e) => setCatForm({ ...catForm, descriptionEn: e.target.value })}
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

          <PanelCard
            title={localize('Create Product + Initial Variant & Stock', 'إضافة منتج جديد مع السعر والمخزون')}
            subtitle={localize(
              'Slug and SKU are auto-generated if left blank.',
              'يتم توليد الرابط المختصر ورمز SKU تلقائياً إذا تركتهما فارغين.'
            )}
          >
            <form onSubmit={handleCreateProduct} className="space-y-3">
              <div
                className="rounded-lg border p-2.5 text-[11px] flex items-start gap-2"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
              >
                <HelpCircle className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--color-primary)' }} />
                <span>
                  <strong>SKU:</strong>{' '}
                  {localize(
                    'Stock Keeping Unit — a unique internal warehouse code for tracking inventory (e.g. RICE-5KG-01). Leave blank to auto-generate.',
                    'هو الكود الداخلي الفريد للصنف في المخزون (مثل RICE-5KG-01) لتمييز كل منتج أو مقاس. يمكنك تركه فارغاً ليتم توليده تلقائياً.'
                  )}
                </span>
              </div>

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
                  placeholder={localize('Brand (optional)', 'العلامة التجارية / الشركة المصنعة (اختياري)')}
                  value={prodForm.brand}
                  onChange={(e) => setProdForm({ ...prodForm, brand: e.target.value })}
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
                  placeholder={localize('Product Name (EN - optional)', 'اسم المنتج (إنجليزي - اختياري)')}
                  value={prodForm.nameEn}
                  onChange={(e) => setProdForm({ ...prodForm, nameEn: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <textarea
                  rows={2}
                  placeholder={localize('Description (AR)', 'وصف المنتج والمواصفات (عربي)')}
                  value={prodForm.descriptionAr}
                  onChange={(e) => setProdForm({ ...prodForm, descriptionAr: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <textarea
                  rows={2}
                  placeholder={localize('Description (EN - optional)', 'وصف المنتج (إنجليزي - اختياري)')}
                  value={prodForm.descriptionEn}
                  onChange={(e) => setProdForm({ ...prodForm, descriptionEn: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={localize('Sale Price (e.g. 25.00)', 'سعر البيع (مثال: 25.00)')}
                  value={prodForm.priceMajor}
                  onChange={(e) => setProdForm({ ...prodForm, priceMajor: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={localize('Compare-at Price (optional)', 'السعر قبل الخصم (اختياري)')}
                  value={prodForm.compareAtMajor}
                  onChange={(e) => setProdForm({ ...prodForm, compareAtMajor: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  type="number"
                  min="0"
                  placeholder={localize('Initial Stock Qty (default 10)', 'الكمية الافتتاحية بالمخزون (افتراضي 10)')}
                  value={prodForm.initialStock}
                  onChange={(e) => setProdForm({ ...prodForm, initialStock: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <select
                  value={prodForm.stockBranchId}
                  onChange={(e) => setProdForm({ ...prodForm, stockBranchId: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="ALL">{localize('Stock in All Branches', 'إضافة الكمية لجميع الفروع')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {localize(b.nameEn, b.nameAr)}
                    </option>
                  ))}
                </select>
                <input
                  placeholder={localize('Base SKU (optional - auto)', 'كود الصنف SKU (تلقائي إذا تُرك فارغاً)')}
                  value={prodForm.baseSku}
                  onChange={(e) => setProdForm({ ...prodForm, baseSku: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  placeholder={localize('Barcode (optional)', 'الباركود التجاري (اختياري)')}
                  value={prodForm.barcode}
                  onChange={(e) => setProdForm({ ...prodForm, barcode: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <input
                  type="number"
                  min="0"
                  placeholder={localize('Weight in grams (optional)', 'الوزن بالجرام (اختياري)')}
                  value={prodForm.weightGrams}
                  onChange={(e) => setProdForm({ ...prodForm, weightGrams: e.target.value })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                />
                <select
                  value={prodForm.status}
                  onChange={(e) => setProdForm({ ...prodForm, status: e.target.value as 'active' | 'draft' })}
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <option value="active">{localize('Published (Active)', 'منشور بالمتجر')}</option>
                  <option value="draft">{localize('Draft (Hidden)', 'مسودة (مخفي)')}</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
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

                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodForm.isFeatured}
                    onChange={(e) => setProdForm({ ...prodForm, isFeatured: e.target.checked })}
                  />
                  <span>{localize('Featured Product (Show in Featured)', 'منتج مميز (يظهر في قسم المميز)')}</span>
                </label>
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

      {/* Products List + Full Inline Edit */}
      <PanelCard title={localize(`Catalog Products & Images (${products.length})`, `قائمة المنتجات وصورها (${products.length})`)}>
        <div className="space-y-2.5">
          {products.map((p) => {
            const firstVariant = p.variants[0];
            const imgId = firstVariant?.imageFileId ?? p.variants.find((v) => v.imageFileId)?.imageFileId ?? null;
            const isEditing = editingProductId === p.id;
            return (
              <div
                key={p.id}
                className="rounded-xl border p-3 text-sm space-y-3"
                style={{ borderColor: isEditing ? 'var(--color-primary)' : 'var(--color-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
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
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        <span>{localize(p.nameEn, p.nameAr)}</span>
                        {p.isFeatured && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            {localize('Featured', 'مميز')}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-xs" style={{ color: 'var(--color-muted)' }}>
                        SKU: {p.baseSku} • {p.variants.length} {localize('variants', 'خيارات')} — {formatPrice(p.minPriceMinor)}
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
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingProductId(null) : startEditingProduct(p))}
                        className="theme-btn inline-flex items-center gap-1 border px-2.5 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                      >
                        {isEditing ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                        {isEditing ? localize('Close', 'إغلاق') : localize('Edit', 'تعديل')}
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

                {isEditing && (
                  <form
                    onSubmit={handleSaveEditProduct}
                    className="border-t pt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs"
                    style={{ borderColor: 'var(--color-border)' }}
                  >
                    <input
                      required
                      placeholder={localize('Name (AR)', 'الاسم (عربي)')}
                      value={editForm.nameAr}
                      onChange={(e) => setEditForm({ ...editForm, nameAr: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <input
                      required
                      placeholder={localize('Name (EN)', 'الاسم (إنجليزي)')}
                      value={editForm.nameEn}
                      onChange={(e) => setEditForm({ ...editForm, nameEn: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <select
                      value={editForm.categoryId}
                      onChange={(e) => setEditForm({ ...editForm, categoryId: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {localize(c.nameEn, c.nameAr)}
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder={localize('Brand', 'العلامة التجارية')}
                      value={editForm.brand}
                      onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder={localize('Price', 'سعر البيع')}
                      value={editForm.priceMajor}
                      onChange={(e) => setEditForm({ ...editForm, priceMajor: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder={localize('Compare-at Price', 'السعر قبل الخصم')}
                      value={editForm.compareAtMajor}
                      onChange={(e) => setEditForm({ ...editForm, compareAtMajor: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <textarea
                      rows={2}
                      placeholder={localize('Description (AR)', 'الوصف (عربي)')}
                      value={editForm.descriptionAr}
                      onChange={(e) => setEditForm({ ...editForm, descriptionAr: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <textarea
                      rows={2}
                      placeholder={localize('Description (EN)', 'الوصف (إنجليزي)')}
                      value={editForm.descriptionEn}
                      onChange={(e) => setEditForm({ ...editForm, descriptionEn: e.target.value })}
                      className="rounded-lg border px-2.5 py-1.5"
                      style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    />
                    <div className="space-y-1.5">
                      <input
                        placeholder={localize('Barcode', 'الباركود')}
                        value={editForm.barcode}
                        onChange={(e) => setEditForm({ ...editForm, barcode: e.target.value })}
                        className="w-full rounded-lg border px-2.5 py-1.5"
                        style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                      />
                      <select
                        value={editForm.status}
                        onChange={(e) => setEditForm({ ...editForm, status: e.target.value as 'active' | 'draft' | 'archived' })}
                        className="w-full rounded-lg border px-2.5 py-1.5"
                        style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                      >
                        <option value="active">{localize('Published', 'منشور')}</option>
                        <option value="draft">{localize('Draft', 'مسودة')}</option>
                        <option value="archived">{localize('Archived', 'مؤرشف')}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editForm.isFeatured}
                          onChange={(e) => setEditForm({ ...editForm, isFeatured: e.target.checked })}
                        />
                        <span>{localize('Featured Product', 'منتج مميز')}</span>
                      </label>
                      <button
                        type="submit"
                        className="theme-btn inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {localize('Save Product Changes', 'حفظ التعديلات')}
                      </button>
                    </div>
                  </form>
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
