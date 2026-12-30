import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog } from '../security/audit.js';
import type { AuditActorMeta } from './business.js';

export interface CategoryDTO {
  id: string;
  parentId: string | null;
  slug: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  imageFileId: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  children?: CategoryDTO[];
}

export interface VariantBranchStockDTO {
  branchId: string;
  branchCode: string;
  branchNameEn: string;
  branchNameAr: string;
  stockQty: number;
  reservedQty: number;
  lowStockThreshold: number;
}

export interface ProductVariantDTO {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  titleEn: string;
  titleAr: string;
  attributes: Record<string, string>;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  costMinor: number | null;
  weightGrams: number;
  imageFileId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  branchStock: VariantBranchStockDTO[];
}

export interface ProductDTO {
  id: string;
  categoryId: string;
  categorySlug: string;
  categoryNameEn: string;
  categoryNameAr: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  brand: string | null;
  baseSku: string;
  status: 'draft' | 'active' | 'archived';
  isFeatured: boolean;
  taxable: boolean;
  weightGrams: number;
  meta: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  minPriceMinor: number;
  maxPriceMinor: number;
  variants: ProductVariantDTO[];
}

export const categoryCreateSchema = z.object({
  parentId: z.string().trim().nullable().optional(),
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/i),
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  descriptionEn: z.string().trim().max(500).nullable().optional(),
  descriptionAr: z.string().trim().max(500).nullable().optional(),
  imageFileId: z.string().trim().nullable().optional(),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

export const categoryUpdateSchema = categoryCreateSchema.partial();

export const productCreateSchema = z.object({
  categoryId: z.string().trim().min(1),
  slug: z.string().trim().min(2).max(160).regex(/^[a-z0-9-]+$/i),
  nameEn: z.string().trim().min(1).max(200),
  nameAr: z.string().trim().min(1).max(200),
  descriptionEn: z.string().trim().max(4000).nullable().optional(),
  descriptionAr: z.string().trim().max(4000).nullable().optional(),
  brand: z.string().trim().max(120).nullable().optional(),
  baseSku: z.string().trim().min(1).max(80),
  status: z.enum(['draft', 'active', 'archived']).default('active'),
  isFeatured: z.boolean().default(false),
  taxable: z.boolean().default(true),
  weightGrams: z.number().int().min(0).default(0),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const productUpdateSchema = productCreateSchema.partial();

export const variantCreateSchema = z.object({
  productId: z.string().trim().min(1),
  sku: z.string().trim().min(1).max(80),
  barcode: z.string().trim().max(80).nullable().optional(),
  titleEn: z.string().trim().min(1).max(160),
  titleAr: z.string().trim().min(1).max(160),
  attributes: z.record(z.string(), z.string()).optional().default({}),
  priceMinor: z.number().int().min(0),
  compareAtPriceMinor: z.number().int().min(0).nullable().optional(),
  costMinor: z.number().int().min(0).nullable().optional(),
  weightGrams: z.number().int().min(0).default(0),
  imageFileId: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const variantUpdateSchema = variantCreateSchema.omit({ productId: true }).partial();

export interface ProductQueryFilters {
  categoryId?: string;
  categorySlug?: string;
  branchId?: string;
  q?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
  featured?: boolean;
  status?: 'draft' | 'active' | 'archived' | 'all';
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'name';
  page?: number;
  limit?: number;
}

interface CategoryRow {
  id: string;
  parent_id: string | null;
  slug: string;
  name_en: string;
  name_ar: string;
  description_en: string | null;
  description_ar: string | null;
  image_file_id: string | null;
  sort_order: number;
  is_active: number | boolean;
  created_at: string;
  updated_at: string;
}

interface ProductRow {
  id: string;
  category_id: string;
  category_slug: string;
  category_name_en: string;
  category_name_ar: string;
  slug: string;
  name_en: string;
  name_ar: string;
  description_en: string | null;
  description_ar: string | null;
  brand: string | null;
  base_sku: string;
  status: 'draft' | 'active' | 'archived';
  is_featured: number | boolean;
  taxable: number | boolean;
  weight_grams: number;
  meta_json: string;
  created_at: string;
  updated_at: string;
}

interface VariantRow {
  id: string;
  product_id: string;
  sku: string;
  barcode: string | null;
  title_en: string;
  title_ar: string;
  attributes_json: string;
  price_minor: number;
  compare_at_price_minor: number | null;
  cost_minor: number | null;
  weight_grams: number;
  image_file_id: string | null;
  is_active: number | boolean;
  created_at: string;
  updated_at: string;
}

function toIso(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapCategory(row: CategoryRow): CategoryDTO {
  return {
    id: row.id,
    parentId: row.parent_id,
    slug: row.slug,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    descriptionEn: row.description_en,
    descriptionAr: row.description_ar,
    imageFileId: row.image_file_id,
    sortOrder: Number(row.sort_order),
    isActive: Boolean(row.is_active),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listCategories(
  db: DbExecutor,
  options: { activeOnly?: boolean } = {}
): Promise<CategoryDTO[]> {
  const rows = options.activeOnly
    ? await db.query<CategoryRow>(
        'SELECT * FROM categories WHERE is_active = ? ORDER BY sort_order ASC, name_en ASC',
        [true]
      )
    : await db.query<CategoryRow>('SELECT * FROM categories ORDER BY sort_order ASC, name_en ASC');
  return rows.map(mapCategory);
}

export function buildCategoryTree(flat: CategoryDTO[]): CategoryDTO[] {
  const byId = new Map<string, CategoryDTO>();
  const roots: CategoryDTO[] = [];
  for (const cat of flat) {
    byId.set(cat.id, { ...cat, children: [] });
  }
  for (const cat of byId.values()) {
    if (cat.parentId && byId.has(cat.parentId)) {
      byId.get(cat.parentId)!.children!.push(cat);
    } else {
      roots.push(cat);
    }
  }
  return roots;
}

function collectDescendantCategoryIds(flat: CategoryDTO[], rootId: string): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const c of flat) {
    if (c.parentId) {
      const arr = childrenMap.get(c.parentId) ?? [];
      arr.push(c.id);
      childrenMap.set(c.parentId, arr);
    }
  }
  const result: string[] = [];
  const stack = [rootId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    result.push(cur);
    for (const childId of childrenMap.get(cur) ?? []) {
      stack.push(childId);
    }
  }
  return result;
}

export async function createCategory(
  db: DbClient,
  input: z.infer<typeof categoryCreateSchema>,
  audit: AuditActorMeta
): Promise<CategoryDTO> {
  const data = categoryCreateSchema.parse(input);
  const slug = data.slug.toLowerCase();
  const dup = await db.get<{ id: string }>('SELECT id FROM categories WHERE LOWER(slug) = ?', [slug]);
  if (dup) {
    throw new AppError(409, ErrorCodes.CONFLICT, `Category slug '${slug}' already exists`);
  }
  if (data.parentId) {
    const parent = await db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [data.parentId]);
    if (!parent) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Parent category not found');
    }
  }

  const id = crypto.randomUUID();
  const now = nowIso();
  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO categories (
        id, parent_id, slug, name_en, name_ar, description_en, description_ar,
        image_file_id, sort_order, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.parentId ?? null,
        slug,
        data.nameEn,
        data.nameAr,
        data.descriptionEn ?? null,
        data.descriptionAr ?? null,
        data.imageFileId ?? null,
        data.sortOrder,
        data.isActive,
        now,
        now,
      ]
    );
    const created = await tx.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
    const dto = mapCategory(created!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'category.create',
      resourceType: 'category',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updateCategory(
  db: DbClient,
  id: string,
  input: z.infer<typeof categoryUpdateSchema>,
  audit: AuditActorMeta
): Promise<CategoryDTO> {
  const data = categoryUpdateSchema.parse(input);
  const existing = await db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Category not found');
  }
  const nextSlug = data.slug ? data.slug.toLowerCase() : existing.slug;
  if (nextSlug !== existing.slug) {
    const dup = await db.get<{ id: string }>(
      'SELECT id FROM categories WHERE LOWER(slug) = ? AND id != ?',
      [nextSlug, id]
    );
    if (dup) {
      throw new AppError(409, ErrorCodes.CONFLICT, `Category slug '${nextSlug}' already exists`);
    }
  }
  if (data.parentId === id) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Category cannot be its own parent');
  }

  const beforeDto = mapCategory(existing);
  const now = nowIso();

  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE categories SET
        parent_id = ?, slug = ?, name_en = ?, name_ar = ?,
        description_en = ?, description_ar = ?, image_file_id = ?,
        sort_order = ?, is_active = ?, updated_at = ?
      WHERE id = ?`,
      [
        data.parentId !== undefined ? data.parentId : existing.parent_id,
        nextSlug,
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.descriptionEn !== undefined ? data.descriptionEn : existing.description_en,
        data.descriptionAr !== undefined ? data.descriptionAr : existing.description_ar,
        data.imageFileId !== undefined ? data.imageFileId : existing.image_file_id,
        data.sortOrder ?? existing.sort_order,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        now,
        id,
      ]
    );
    const updated = await tx.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
    const afterDto = mapCategory(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'category.update',
      resourceType: 'category',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function deleteCategory(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Category not found');
  }
  const beforeDto = mapCategory(existing);

  await db.transaction(async (tx) => {
    try {
      await tx.run('DELETE FROM categories WHERE id = ?', [id]);
    } catch {
      throw new AppError(
        409,
        ErrorCodes.CONFLICT,
        'Cannot delete category that still contains products'
      );
    }
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'category.delete',
      resourceType: 'category',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}

async function hydrateProducts(
  db: DbExecutor,
  productRows: ProductRow[],
  options: { branchId?: string; activeVariantsOnly?: boolean } = {}
): Promise<ProductDTO[]> {
  if (productRows.length === 0) return [];
  const productIds = productRows.map((p) => p.id);
  const placeholders = productIds.map(() => '?').join(',');

  const variantSql = options.activeVariantsOnly
    ? `SELECT * FROM product_variants WHERE product_id IN (${placeholders}) AND is_active = ? ORDER BY price_minor ASC, sku ASC`
    : `SELECT * FROM product_variants WHERE product_id IN (${placeholders}) ORDER BY price_minor ASC, sku ASC`;
  const variantParams: unknown[] = options.activeVariantsOnly ? [...productIds, true] : [...productIds];
  const variantRows = await db.query<VariantRow>(variantSql, variantParams);

  const variantIds = variantRows.map((v) => v.id);
  const stockByVariant = new Map<string, VariantBranchStockDTO[]>();

  if (variantIds.length > 0) {
    const vPlaceholders = variantIds.map(() => '?').join(',');
    const stockParams: unknown[] = [...variantIds];
    let branchFilter = '';
    if (options.branchId) {
      branchFilter = 'AND bi.branch_id = ?';
      stockParams.push(options.branchId);
    }
    const stockRows = await db.query<{
      variant_id: string;
      branch_id: string;
      branch_code: string;
      branch_name_en: string;
      branch_name_ar: string;
      stock_qty: number;
      reserved_qty: number;
      low_stock_threshold: number;
    }>(
      `SELECT bi.variant_id, bi.branch_id, b.code AS branch_code,
              b.name_en AS branch_name_en, b.name_ar AS branch_name_ar,
              bi.stock_qty, bi.reserved_qty, bi.low_stock_threshold
       FROM branch_inventory bi
       JOIN branches b ON b.id = bi.branch_id
       WHERE bi.variant_id IN (${vPlaceholders}) ${branchFilter}
       ORDER BY b.code ASC`,
      stockParams
    );

    for (const s of stockRows) {
      const arr = stockByVariant.get(s.variant_id) ?? [];
      arr.push({
        branchId: s.branch_id,
        branchCode: s.branch_code,
        branchNameEn: s.branch_name_en,
        branchNameAr: s.branch_name_ar,
        stockQty: Number(s.stock_qty),
        reservedQty: Number(s.reserved_qty),
        lowStockThreshold: Number(s.low_stock_threshold),
      });
      stockByVariant.set(s.variant_id, arr);
    }
  }

  const variantsByProduct = new Map<string, ProductVariantDTO[]>();
  for (const v of variantRows) {
    const list = variantsByProduct.get(v.product_id) ?? [];
    list.push({
      id: v.id,
      productId: v.product_id,
      sku: v.sku,
      barcode: v.barcode,
      titleEn: v.title_en,
      titleAr: v.title_ar,
      attributes: parseJson<Record<string, string>>(v.attributes_json, {}),
      priceMinor: Number(v.price_minor),
      compareAtPriceMinor: v.compare_at_price_minor !== null ? Number(v.compare_at_price_minor) : null,
      costMinor: v.cost_minor !== null ? Number(v.cost_minor) : null,
      weightGrams: Number(v.weight_grams),
      imageFileId: v.image_file_id,
      isActive: Boolean(v.is_active),
      createdAt: toIso(v.created_at),
      updatedAt: toIso(v.updated_at),
      branchStock: stockByVariant.get(v.id) ?? [],
    });
    variantsByProduct.set(v.product_id, list);
  }

  return productRows.map((p) => {
    const variants = variantsByProduct.get(p.id) ?? [];
    const prices = variants.map((v) => v.priceMinor);
    const minPriceMinor = prices.length > 0 ? Math.min(...prices) : 0;
    const maxPriceMinor = prices.length > 0 ? Math.max(...prices) : 0;

    return {
      id: p.id,
      categoryId: p.category_id,
      categorySlug: p.category_slug,
      categoryNameEn: p.category_name_en,
      categoryNameAr: p.category_name_ar,
      slug: p.slug,
      nameEn: p.name_en,
      nameAr: p.name_ar,
      descriptionEn: p.description_en,
      descriptionAr: p.description_ar,
      brand: p.brand,
      baseSku: p.base_sku,
      status: p.status,
      isFeatured: Boolean(p.is_featured),
      taxable: Boolean(p.taxable),
      weightGrams: Number(p.weight_grams),
      meta: parseJson<Record<string, unknown>>(p.meta_json, {}),
      createdAt: toIso(p.created_at),
      updatedAt: toIso(p.updated_at),
      minPriceMinor,
      maxPriceMinor,
      variants,
    };
  });
}

export async function listProducts(
  db: DbExecutor,
  filters: ProductQueryFilters = {}
): Promise<{
  items: ProductDTO[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 24));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.status && filters.status !== 'all') {
    where.push('p.status = ?');
    params.push(filters.status);
  } else if (!filters.status) {
    where.push("p.status = 'active'");
  }

  if (filters.featured !== undefined) {
    where.push('p.is_featured = ?');
    params.push(filters.featured);
  }

  if (filters.categoryId || filters.categorySlug) {
    const allCats = await listCategories(db, { activeOnly: false });
    let rootCat: CategoryDTO | undefined;
    if (filters.categoryId) {
      rootCat = allCats.find((c) => c.id === filters.categoryId);
    } else if (filters.categorySlug) {
      rootCat = allCats.find((c) => c.slug.toLowerCase() === filters.categorySlug!.toLowerCase());
    }
    if (!rootCat) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }
    const catIds = collectDescendantCategoryIds(allCats, rootCat.id);
    const placeholders = catIds.map(() => '?').join(',');
    where.push(`p.category_id IN (${placeholders})`);
    params.push(...catIds);
  }

  if (filters.q && filters.q.trim()) {
    const term = `%${filters.q.trim().toLowerCase()}%`;
    where.push(`(
      LOWER(p.name_en) LIKE ? OR
      LOWER(p.name_ar) LIKE ? OR
      LOWER(COALESCE(p.brand, '')) LIKE ? OR
      LOWER(p.base_sku) LIKE ? OR
      EXISTS (
        SELECT 1 FROM product_variants pv_q
        WHERE pv_q.product_id = p.id AND (
          LOWER(pv_q.sku) LIKE ? OR
          LOWER(COALESCE(pv_q.barcode, '')) LIKE ? OR
          LOWER(pv_q.title_en) LIKE ? OR
          LOWER(pv_q.title_ar) LIKE ?
        )
      )
    )`);
    params.push(term, term, term, term, term, term, term, term);
  }

  if (filters.minPriceMinor !== undefined) {
    where.push(`EXISTS (
      SELECT 1 FROM product_variants pv_min
      WHERE pv_min.product_id = p.id AND pv_min.is_active = ? AND pv_min.price_minor >= ?
    )`);
    params.push(true, filters.minPriceMinor);
  }

  if (filters.maxPriceMinor !== undefined) {
    where.push(`EXISTS (
      SELECT 1 FROM product_variants pv_max
      WHERE pv_max.product_id = p.id AND pv_max.is_active = ? AND pv_max.price_minor <= ?
    )`);
    params.push(true, filters.maxPriceMinor);
  }

  if (filters.branchId) {
    where.push(`EXISTS (
      SELECT 1 FROM product_variants pv_b
      JOIN branch_inventory bi_b ON bi_b.variant_id = pv_b.id
      WHERE pv_b.product_id = p.id AND bi_b.branch_id = ?
    )`);
    params.push(filters.branchId);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM products p ${whereClause}`,
    params
  );
  const total = Number(countRow?.cnt ?? 0);

  let orderBy = 'p.created_at DESC, p.id ASC';
  if (filters.sort === 'price_asc') {
    orderBy = 'min_v_price ASC, p.created_at DESC';
  } else if (filters.sort === 'price_desc') {
    orderBy = 'min_v_price DESC, p.created_at DESC';
  } else if (filters.sort === 'name') {
    orderBy = 'p.name_en ASC';
  }

  const rows = await db.query<ProductRow>(
    `SELECT p.*, c.slug AS category_slug, c.name_en AS category_name_en, c.name_ar AS category_name_ar,
            COALESCE((SELECT MIN(pv_s.price_minor) FROM product_variants pv_s WHERE pv_s.product_id = p.id), 0) AS min_v_price
     FROM products p
     JOIN categories c ON c.id = p.category_id
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const items = await hydrateProducts(db, rows, {
    branchId: filters.branchId,
    activeVariantsOnly: filters.status !== 'all',
  });

  return {
    items,
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export async function getProductBySlug(
  db: DbExecutor,
  slug: string,
  options: { branchId?: string; includeDraft?: boolean } = {}
): Promise<ProductDTO> {
  const row = await db.get<ProductRow>(
    `SELECT p.*, c.slug AS category_slug, c.name_en AS category_name_en, c.name_ar AS category_name_ar
     FROM products p
     JOIN categories c ON c.id = p.category_id
     WHERE LOWER(p.slug) = ?`,
    [slug.trim().toLowerCase()]
  );
  if (!row || (!options.includeDraft && row.status !== 'active')) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product not found');
  }
  const hydrated = await hydrateProducts(db, [row], {
    branchId: options.branchId,
    activeVariantsOnly: !options.includeDraft,
  });
  return hydrated[0]!;
}

export async function getProductById(db: DbExecutor, id: string): Promise<ProductDTO> {
  const row = await db.get<ProductRow>(
    `SELECT p.*, c.slug AS category_slug, c.name_en AS category_name_en, c.name_ar AS category_name_ar
     FROM products p
     JOIN categories c ON c.id = p.category_id
     WHERE p.id = ?`,
    [id]
  );
  if (!row) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product not found');
  }
  const hydrated = await hydrateProducts(db, [row], { activeVariantsOnly: false });
  return hydrated[0]!;
}

export async function createProduct(
  db: DbClient,
  input: z.infer<typeof productCreateSchema>,
  audit: AuditActorMeta
): Promise<ProductDTO> {
  const data = productCreateSchema.parse(input);
  const slug = data.slug.toLowerCase();

  const dup = await db.get<{ id: string }>('SELECT id FROM products WHERE LOWER(slug) = ?', [slug]);
  if (dup) {
    throw new AppError(409, ErrorCodes.CONFLICT, `Product slug '${slug}' already exists`);
  }
  const cat = await db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [data.categoryId]);
  if (!cat) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Category not found');
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO products (
        id, category_id, slug, name_en, name_ar, description_en, description_ar,
        brand, base_sku, status, is_featured, taxable, weight_grams, meta_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.categoryId,
        slug,
        data.nameEn,
        data.nameAr,
        data.descriptionEn ?? null,
        data.descriptionAr ?? null,
        data.brand ?? null,
        data.baseSku,
        data.status,
        data.isFeatured,
        data.taxable,
        data.weightGrams,
        JSON.stringify(data.meta ?? {}),
        now,
        now,
      ]
    );
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'product.create',
      resourceType: 'product',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: { id, slug, nameEn: data.nameEn, baseSku: data.baseSku },
    });
  });

  return getProductById(db, id);
}

export async function updateProduct(
  db: DbClient,
  id: string,
  input: z.infer<typeof productUpdateSchema>,
  audit: AuditActorMeta
): Promise<ProductDTO> {
  const data = productUpdateSchema.parse(input);
  const existing = await db.get<ProductRow>(
    `SELECT p.*, c.slug AS category_slug, c.name_en AS category_name_en, c.name_ar AS category_name_ar
     FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?`,
    [id]
  );
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product not found');
  }
  const nextSlug = data.slug ? data.slug.toLowerCase() : existing.slug;
  if (nextSlug !== existing.slug) {
    const dup = await db.get<{ id: string }>(
      'SELECT id FROM products WHERE LOWER(slug) = ? AND id != ?',
      [nextSlug, id]
    );
    if (dup) {
      throw new AppError(409, ErrorCodes.CONFLICT, `Product slug '${nextSlug}' already exists`);
    }
  }
  if (data.categoryId) {
    const cat = await db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [data.categoryId]);
    if (!cat) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Category not found');
    }
  }

  const now = nowIso();
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE products SET
        category_id = ?, slug = ?, name_en = ?, name_ar = ?,
        description_en = ?, description_ar = ?, brand = ?, base_sku = ?,
        status = ?, is_featured = ?, taxable = ?, weight_grams = ?, meta_json = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        data.categoryId ?? existing.category_id,
        nextSlug,
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.descriptionEn !== undefined ? data.descriptionEn : existing.description_en,
        data.descriptionAr !== undefined ? data.descriptionAr : existing.description_ar,
        data.brand !== undefined ? data.brand : existing.brand,
        data.baseSku ?? existing.base_sku,
        data.status ?? existing.status,
        data.isFeatured !== undefined ? data.isFeatured : Boolean(existing.is_featured),
        data.taxable !== undefined ? data.taxable : Boolean(existing.taxable),
        data.weightGrams ?? existing.weight_grams,
        data.meta ? JSON.stringify(data.meta) : existing.meta_json,
        now,
        id,
      ]
    );
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'product.update',
      resourceType: 'product',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { slug: existing.slug, nameEn: existing.name_en, status: existing.status },
      after: { slug: nextSlug, nameEn: data.nameEn ?? existing.name_en, status: data.status ?? existing.status },
    });
  });

  return getProductById(db, id);
}

export async function deleteProduct(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<{ id: string; slug: string }>(
    'SELECT id, slug FROM products WHERE id = ?',
    [id]
  );
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product not found');
  }

  await db.transaction(async (tx) => {
    try {
      await tx.run('DELETE FROM products WHERE id = ?', [id]);
    } catch {
      throw new AppError(
        409,
        ErrorCodes.CONFLICT,
        'Cannot delete product with existing order history; archive it instead'
      );
    }
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'product.delete',
      resourceType: 'product',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: existing,
    });
  });
}

export async function createVariant(
  db: DbClient,
  input: z.infer<typeof variantCreateSchema>,
  audit: AuditActorMeta
): Promise<ProductVariantDTO> {
  const data = variantCreateSchema.parse(input);
  const product = await db.get<{ id: string }>('SELECT id FROM products WHERE id = ?', [data.productId]);
  if (!product) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product not found');
  }

  const dupSku = await db.get<{ id: string }>('SELECT id FROM product_variants WHERE sku = ?', [
    data.sku,
  ]);
  if (dupSku) {
    throw new AppError(409, ErrorCodes.CONFLICT, `SKU '${data.sku}' already exists`);
  }
  if (data.barcode) {
    const dupBc = await db.get<{ id: string }>('SELECT id FROM product_variants WHERE barcode = ?', [
      data.barcode,
    ]);
    if (dupBc) {
      throw new AppError(409, ErrorCodes.CONFLICT, `Barcode '${data.barcode}' already exists`);
    }
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO product_variants (
        id, product_id, sku, barcode, title_en, title_ar, attributes_json,
        price_minor, compare_at_price_minor, cost_minor, weight_grams, image_file_id,
        is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.productId,
        data.sku,
        data.barcode ?? null,
        data.titleEn,
        data.titleAr,
        JSON.stringify(data.attributes ?? {}),
        data.priceMinor,
        data.compareAtPriceMinor ?? null,
        data.costMinor ?? null,
        data.weightGrams,
        data.imageFileId ?? null,
        data.isActive,
        now,
        now,
      ]
    );
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'variant.create',
      resourceType: 'product_variant',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: { id, productId: data.productId, sku: data.sku, priceMinor: data.priceMinor },
    });
  });

  const prod = await getProductById(db, data.productId);
  return prod.variants.find((v) => v.id === id)!;
}

export async function updateVariant(
  db: DbClient,
  id: string,
  input: z.infer<typeof variantUpdateSchema>,
  audit: AuditActorMeta
): Promise<ProductVariantDTO> {
  const data = variantUpdateSchema.parse(input);
  const existing = await db.get<VariantRow>('SELECT * FROM product_variants WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Variant not found');
  }

  if (data.sku && data.sku !== existing.sku) {
    const dupSku = await db.get<{ id: string }>(
      'SELECT id FROM product_variants WHERE sku = ? AND id != ?',
      [data.sku, id]
    );
    if (dupSku) {
      throw new AppError(409, ErrorCodes.CONFLICT, `SKU '${data.sku}' already exists`);
    }
  }
  if (data.barcode && data.barcode !== existing.barcode) {
    const dupBc = await db.get<{ id: string }>(
      'SELECT id FROM product_variants WHERE barcode = ? AND id != ?',
      [data.barcode, id]
    );
    if (dupBc) {
      throw new AppError(409, ErrorCodes.CONFLICT, `Barcode '${data.barcode}' already exists`);
    }
  }

  const now = nowIso();
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE product_variants SET
        sku = ?, barcode = ?, title_en = ?, title_ar = ?, attributes_json = ?,
        price_minor = ?, compare_at_price_minor = ?, cost_minor = ?, weight_grams = ?,
        image_file_id = ?, is_active = ?, updated_at = ?
      WHERE id = ?`,
      [
        data.sku ?? existing.sku,
        data.barcode !== undefined ? data.barcode : existing.barcode,
        data.titleEn ?? existing.title_en,
        data.titleAr ?? existing.title_ar,
        data.attributes ? JSON.stringify(data.attributes) : existing.attributes_json,
        data.priceMinor ?? existing.price_minor,
        data.compareAtPriceMinor !== undefined ? data.compareAtPriceMinor : existing.compare_at_price_minor,
        data.costMinor !== undefined ? data.costMinor : existing.cost_minor,
        data.weightGrams ?? existing.weight_grams,
        data.imageFileId !== undefined ? data.imageFileId : existing.image_file_id,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        now,
        id,
      ]
    );
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'variant.update',
      resourceType: 'product_variant',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { sku: existing.sku, priceMinor: existing.price_minor },
      after: { sku: data.sku ?? existing.sku, priceMinor: data.priceMinor ?? existing.price_minor },
    });
  });

  const prod = await getProductById(db, existing.product_id);
  return prod.variants.find((v) => v.id === id)!;
}

export async function deleteVariant(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<VariantRow>('SELECT * FROM product_variants WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Variant not found');
  }

  await db.transaction(async (tx) => {
    try {
      await tx.run('DELETE FROM product_variants WHERE id = ?', [id]);
    } catch {
      throw new AppError(
        409,
        ErrorCodes.CONFLICT,
        'Cannot delete variant referenced by orders; deactivate it instead'
      );
    }
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'variant.delete',
      resourceType: 'product_variant',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { id, sku: existing.sku, productId: existing.product_id },
    });
  });
}
