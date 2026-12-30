import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog } from '../security/audit.js';
import type { AuditActorMeta } from './business.js';

export type CouponType = 'percent' | 'fixed' | 'free_shipping';
export type PromotionType = 'category_discount' | 'cart_threshold' | 'bogo';

export interface CouponDTO {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  minOrderMinor: number;
  maxDiscountMinor: number | null;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number | null;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
}

export interface PromotionDTO {
  id: string;
  nameEn: string;
  nameAr: string;
  type: PromotionType;
  rules: Record<string, unknown>;
  discountBps: number;
  discountMinor: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
}

export interface FlashSaleDTO {
  id: string;
  nameEn: string;
  nameAr: string;
  variantId: string;
  variantSku?: string;
  variantTitleEn?: string;
  variantTitleAr?: string;
  productNameEn?: string;
  productNameAr?: string;
  regularPriceMinor?: number;
  salePriceMinor: number;
  maxQty: number;
  soldQty: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

export const couponCreateSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i, 'Coupon code must be alphanumeric'),
  type: z.enum(['percent', 'fixed', 'free_shipping']),
  value: z.number().int().min(0),
  minOrderMinor: z.number().int().min(0).default(0),
  maxDiscountMinor: z.number().int().min(0).nullable().optional(),
  usageLimit: z.number().int().min(1).nullable().optional(),
  perUserLimit: z.number().int().min(1).nullable().optional(),
  startsAt: z.string().trim().nullable().optional(),
  endsAt: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const couponUpdateSchema = couponCreateSchema.partial();

export const promotionCreateSchema = z.object({
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  type: z.enum(['category_discount', 'cart_threshold', 'bogo']),
  rules: z.record(z.string(), z.unknown()).default({}),
  discountBps: z.number().int().min(0).max(10000).default(0),
  discountMinor: z.number().int().min(0).default(0),
  startsAt: z.string().trim().nullable().optional(),
  endsAt: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const promotionUpdateSchema = promotionCreateSchema.partial();

export const flashSaleCreateSchema = z.object({
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  variantId: z.string().trim().min(1),
  salePriceMinor: z.number().int().min(0),
  maxQty: z.number().int().min(1),
  startsAt: z.string().trim().min(1),
  endsAt: z.string().trim().min(1),
  isActive: z.boolean().default(true),
});

export const flashSaleUpdateSchema = flashSaleCreateSchema.partial();

interface CouponRow {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  min_order_minor: number;
  max_discount_minor: number | null;
  usage_limit: number | null;
  used_count: number;
  per_user_limit: number | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: number | boolean;
}

interface PromotionRow {
  id: string;
  name_en: string;
  name_ar: string;
  type: PromotionType;
  rules_json: string;
  discount_bps: number;
  discount_minor: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: number | boolean;
}

interface FlashSaleRow {
  id: string;
  name_en: string;
  name_ar: string;
  variant_id: string;
  variant_sku?: string;
  variant_title_en?: string;
  variant_title_ar?: string;
  product_name_en?: string;
  product_name_ar?: string;
  regular_price_minor?: number;
  sale_price_minor: number;
  max_qty: number;
  sold_qty: number;
  starts_at: string;
  ends_at: string;
  is_active: number | boolean;
}

function toIsoOpt(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

function safeParseObj(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function mapCoupon(row: CouponRow): CouponDTO {
  return {
    id: row.id,
    code: row.code,
    type: row.type,
    value: Number(row.value),
    minOrderMinor: Number(row.min_order_minor),
    maxDiscountMinor: row.max_discount_minor !== null ? Number(row.max_discount_minor) : null,
    usageLimit: row.usage_limit !== null ? Number(row.usage_limit) : null,
    usedCount: Number(row.used_count),
    perUserLimit: row.per_user_limit !== null ? Number(row.per_user_limit) : null,
    startsAt: toIsoOpt(row.starts_at),
    endsAt: toIsoOpt(row.ends_at),
    isActive: Boolean(row.is_active),
  };
}

function mapPromotion(row: PromotionRow): PromotionDTO {
  return {
    id: row.id,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    type: row.type,
    rules: safeParseObj(row.rules_json),
    discountBps: Number(row.discount_bps),
    discountMinor: Number(row.discount_minor),
    startsAt: toIsoOpt(row.starts_at),
    endsAt: toIsoOpt(row.ends_at),
    isActive: Boolean(row.is_active),
  };
}

function mapFlashSale(row: FlashSaleRow): FlashSaleDTO {
  return {
    id: row.id,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    variantId: row.variant_id,
    variantSku: row.variant_sku,
    variantTitleEn: row.variant_title_en,
    variantTitleAr: row.variant_title_ar,
    productNameEn: row.product_name_en,
    productNameAr: row.product_name_ar,
    regularPriceMinor: row.regular_price_minor !== undefined ? Number(row.regular_price_minor) : undefined,
    salePriceMinor: Number(row.sale_price_minor),
    maxQty: Number(row.max_qty),
    soldQty: Number(row.sold_qty),
    startsAt: toIsoOpt(row.starts_at)!,
    endsAt: toIsoOpt(row.ends_at)!,
    isActive: Boolean(row.is_active),
  };
}

function validateWindow(startsAt?: string | null, endsAt?: string | null): void {
  if (startsAt && endsAt) {
    const s = new Date(startsAt).getTime();
    const e = new Date(endsAt).getTime();
    if (Number.isNaN(s) || Number.isNaN(e) || s >= e) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'startsAt must be strictly before endsAt');
    }
  }
}

// ======================== COUPONS ========================

export async function listCoupons(db: DbExecutor): Promise<CouponDTO[]> {
  const rows = await db.query<CouponRow>('SELECT * FROM coupons ORDER BY code ASC');
  return rows.map(mapCoupon);
}

export async function getCouponById(db: DbExecutor, id: string): Promise<CouponDTO> {
  const row = await db.get<CouponRow>('SELECT * FROM coupons WHERE id = ?', [id]);
  if (!row) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Coupon not found');
  return mapCoupon(row);
}

export async function createCoupon(
  db: DbClient,
  input: z.infer<typeof couponCreateSchema>,
  audit: AuditActorMeta
): Promise<CouponDTO> {
  const data = couponCreateSchema.parse(input);
  validateWindow(data.startsAt, data.endsAt);
  if (data.type === 'percent' && data.value > 10000) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Percent coupon value (bps) cannot exceed 10000 (100%)');
  }
  const code = data.code.toUpperCase();

  const existing = await db.get<{ id: string }>('SELECT id FROM coupons WHERE UPPER(code) = ?', [code]);
  if (existing) {
    throw new AppError(409, ErrorCodes.CONFLICT, `Coupon code '${code}' already exists`);
  }

  const id = crypto.randomUUID();
  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO coupons (
        id, code, type, value, min_order_minor, max_discount_minor,
        usage_limit, used_count, per_user_limit, starts_at, ends_at, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      [
        id,
        code,
        data.type,
        data.value,
        data.minOrderMinor,
        data.maxDiscountMinor ?? null,
        data.usageLimit ?? null,
        data.perUserLimit ?? null,
        data.startsAt ?? null,
        data.endsAt ?? null,
        data.isActive,
      ]
    );

    const created = await tx.get<CouponRow>('SELECT * FROM coupons WHERE id = ?', [id]);
    const dto = mapCoupon(created!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'coupon.create',
      resourceType: 'coupon',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updateCoupon(
  db: DbClient,
  id: string,
  input: z.infer<typeof couponUpdateSchema>,
  audit: AuditActorMeta
): Promise<CouponDTO> {
  const data = couponUpdateSchema.parse(input);
  const existing = await db.get<CouponRow>('SELECT * FROM coupons WHERE id = ?', [id]);
  if (!existing) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Coupon not found');

  const nextCode = data.code ? data.code.toUpperCase() : existing.code;
  const nextType = data.type ?? existing.type;
  const nextValue = data.value ?? Number(existing.value);
  const nextStarts = data.startsAt !== undefined ? data.startsAt : toIsoOpt(existing.starts_at);
  const nextEnds = data.endsAt !== undefined ? data.endsAt : toIsoOpt(existing.ends_at);

  validateWindow(nextStarts, nextEnds);
  if (nextType === 'percent' && nextValue > 10000) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Percent coupon value (bps) cannot exceed 10000');
  }

  if (nextCode !== existing.code) {
    const dup = await db.get<{ id: string }>(
      'SELECT id FROM coupons WHERE UPPER(code) = ? AND id != ?',
      [nextCode, id]
    );
    if (dup) {
      throw new AppError(409, ErrorCodes.CONFLICT, `Coupon code '${nextCode}' already exists`);
    }
  }

  const beforeDto = mapCoupon(existing);
  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE coupons SET
        code = ?, type = ?, value = ?, min_order_minor = ?, max_discount_minor = ?,
        usage_limit = ?, per_user_limit = ?, starts_at = ?, ends_at = ?, is_active = ?
      WHERE id = ?`,
      [
        nextCode,
        nextType,
        nextValue,
        data.minOrderMinor ?? existing.min_order_minor,
        data.maxDiscountMinor !== undefined ? data.maxDiscountMinor : existing.max_discount_minor,
        data.usageLimit !== undefined ? data.usageLimit : existing.usage_limit,
        data.perUserLimit !== undefined ? data.perUserLimit : existing.per_user_limit,
        nextStarts,
        nextEnds,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        id,
      ]
    );

    const updated = await tx.get<CouponRow>('SELECT * FROM coupons WHERE id = ?', [id]);
    const afterDto = mapCoupon(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'coupon.update',
      resourceType: 'coupon',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function deleteCoupon(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<CouponRow>('SELECT * FROM coupons WHERE id = ?', [id]);
  if (!existing) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Coupon not found');
  const beforeDto = mapCoupon(existing);

  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM coupons WHERE id = ?', [id]);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'coupon.delete',
      resourceType: 'coupon',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}

// ======================== PROMOTIONS ========================

export async function listPromotions(db: DbExecutor): Promise<PromotionDTO[]> {
  const rows = await db.query<PromotionRow>('SELECT * FROM promotions ORDER BY name_en ASC');
  return rows.map(mapPromotion);
}

export async function getPromotionById(db: DbExecutor, id: string): Promise<PromotionDTO> {
  const row = await db.get<PromotionRow>('SELECT * FROM promotions WHERE id = ?', [id]);
  if (!row) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Promotion not found');
  return mapPromotion(row);
}

export async function createPromotion(
  db: DbClient,
  input: z.infer<typeof promotionCreateSchema>,
  audit: AuditActorMeta
): Promise<PromotionDTO> {
  const data = promotionCreateSchema.parse(input);
  validateWindow(data.startsAt, data.endsAt);

  const id = crypto.randomUUID();
  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO promotions (
        id, name_en, name_ar, type, rules_json, discount_bps, discount_minor, starts_at, ends_at, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.nameEn,
        data.nameAr,
        data.type,
        JSON.stringify(data.rules ?? {}),
        data.discountBps,
        data.discountMinor,
        data.startsAt ?? null,
        data.endsAt ?? null,
        data.isActive,
      ]
    );
    const created = await tx.get<PromotionRow>('SELECT * FROM promotions WHERE id = ?', [id]);
    const dto = mapPromotion(created!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'promotion.create',
      resourceType: 'promotion',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updatePromotion(
  db: DbClient,
  id: string,
  input: z.infer<typeof promotionUpdateSchema>,
  audit: AuditActorMeta
): Promise<PromotionDTO> {
  const data = promotionUpdateSchema.parse(input);
  const existing = await db.get<PromotionRow>('SELECT * FROM promotions WHERE id = ?', [id]);
  if (!existing) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Promotion not found');

  const nextStarts = data.startsAt !== undefined ? data.startsAt : toIsoOpt(existing.starts_at);
  const nextEnds = data.endsAt !== undefined ? data.endsAt : toIsoOpt(existing.ends_at);
  validateWindow(nextStarts, nextEnds);

  const beforeDto = mapPromotion(existing);
  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE promotions SET
        name_en = ?, name_ar = ?, type = ?, rules_json = ?,
        discount_bps = ?, discount_minor = ?, starts_at = ?, ends_at = ?, is_active = ?
      WHERE id = ?`,
      [
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.type ?? existing.type,
        data.rules ? JSON.stringify(data.rules) : existing.rules_json,
        data.discountBps ?? existing.discount_bps,
        data.discountMinor ?? existing.discount_minor,
        nextStarts,
        nextEnds,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        id,
      ]
    );
    const updated = await tx.get<PromotionRow>('SELECT * FROM promotions WHERE id = ?', [id]);
    const afterDto = mapPromotion(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'promotion.update',
      resourceType: 'promotion',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function deletePromotion(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<PromotionRow>('SELECT * FROM promotions WHERE id = ?', [id]);
  if (!existing) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Promotion not found');
  const beforeDto = mapPromotion(existing);

  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM promotions WHERE id = ?', [id]);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'promotion.delete',
      resourceType: 'promotion',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}

// ======================== FLASH SALES ========================

export async function listFlashSales(db: DbExecutor): Promise<FlashSaleDTO[]> {
  const rows = await db.query<FlashSaleRow>(
    `SELECT fs.*, pv.sku AS variant_sku, pv.title_en AS variant_title_en,
            pv.title_ar AS variant_title_ar, pv.price_minor AS regular_price_minor,
            p.name_en AS product_name_en, p.name_ar AS product_name_ar
     FROM flash_sales fs
     JOIN product_variants pv ON pv.id = fs.variant_id
     JOIN products p ON p.id = pv.product_id
     ORDER BY fs.starts_at DESC`
  );
  return rows.map(mapFlashSale);
}

export async function getFlashSaleById(db: DbExecutor, id: string): Promise<FlashSaleDTO> {
  const row = await db.get<FlashSaleRow>(
    `SELECT fs.*, pv.sku AS variant_sku, pv.title_en AS variant_title_en,
            pv.title_ar AS variant_title_ar, pv.price_minor AS regular_price_minor,
            p.name_en AS product_name_en, p.name_ar AS product_name_ar
     FROM flash_sales fs
     JOIN product_variants pv ON pv.id = fs.variant_id
     JOIN products p ON p.id = pv.product_id
     WHERE fs.id = ?`,
    [id]
  );
  if (!row) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Flash sale not found');
  return mapFlashSale(row);
}

export async function createFlashSale(
  db: DbClient,
  input: z.infer<typeof flashSaleCreateSchema>,
  audit: AuditActorMeta
): Promise<FlashSaleDTO> {
  const data = flashSaleCreateSchema.parse(input);
  validateWindow(data.startsAt, data.endsAt);

  const variant = await db.get<{ id: string }>(
    'SELECT id FROM product_variants WHERE id = ?',
    [data.variantId]
  );
  if (!variant) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product variant not found');
  }

  const id = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO flash_sales (
        id, name_en, name_ar, variant_id, sale_price_minor, max_qty, sold_qty, starts_at, ends_at, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        id,
        data.nameEn,
        data.nameAr,
        data.variantId,
        data.salePriceMinor,
        data.maxQty,
        data.startsAt,
        data.endsAt,
        data.isActive,
      ]
    );
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'flash_sale.create',
      resourceType: 'flash_sale',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: { id, ...data, createdAt: nowIso() },
    });
  });

  return getFlashSaleById(db, id);
}

export async function updateFlashSale(
  db: DbClient,
  id: string,
  input: z.infer<typeof flashSaleUpdateSchema>,
  audit: AuditActorMeta
): Promise<FlashSaleDTO> {
  const data = flashSaleUpdateSchema.parse(input);
  const existing = await db.get<FlashSaleRow>('SELECT * FROM flash_sales WHERE id = ?', [id]);
  if (!existing) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Flash sale not found');

  if (data.variantId && data.variantId !== existing.variant_id) {
    const variant = await db.get<{ id: string }>(
      'SELECT id FROM product_variants WHERE id = ?',
      [data.variantId]
    );
    if (!variant) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product variant not found');
  }

  const nextStarts = data.startsAt ?? toIsoOpt(existing.starts_at)!;
  const nextEnds = data.endsAt ?? toIsoOpt(existing.ends_at)!;
  validateWindow(nextStarts, nextEnds);

  const beforeDto = mapFlashSale(existing);
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE flash_sales SET
        name_en = ?, name_ar = ?, variant_id = ?, sale_price_minor = ?,
        max_qty = ?, starts_at = ?, ends_at = ?, is_active = ?
      WHERE id = ?`,
      [
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.variantId ?? existing.variant_id,
        data.salePriceMinor ?? existing.sale_price_minor,
        data.maxQty ?? existing.max_qty,
        nextStarts,
        nextEnds,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        id,
      ]
    );
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'flash_sale.update',
      resourceType: 'flash_sale',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: data,
    });
  });

  return getFlashSaleById(db, id);
}

export async function deleteFlashSale(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<FlashSaleRow>('SELECT * FROM flash_sales WHERE id = ?', [id]);
  if (!existing) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Flash sale not found');
  const beforeDto = mapFlashSale(existing);

  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM flash_sales WHERE id = ?', [id]);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'flash_sale.delete',
      resourceType: 'flash_sale',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}
