import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  ErrorCodes,
  addDaysIso,
  isExpired,
  nowIso,
} from '@ecommerce/shared';
import type { DbExecutor } from '../db/client.js';
import { mergeGuestCartOnAuth } from '../security/sessions.js';

export interface CartIdentity {
  userId: string | null;
  guestToken: string | null;
}

export interface CartItemDTO {
  id: string;
  variantId: string;
  productId: string;
  productSlug: string;
  sku: string;
  barcode: string | null;
  productNameEn: string;
  productNameAr: string;
  variantTitleEn: string;
  variantTitleAr: string;
  qty: number;
  basePriceMinor: number;
  effectiveUnitPriceMinor: number;
  flashSaleId: string | null;
  lineSubtotalMinor: number;
  weightGrams: number;
  taxable: boolean;
  availableStockQty: number;
  inStock: boolean;
}

export interface CartCouponInfoDTO {
  code: string;
  type: 'percent' | 'fixed' | 'free_shipping';
  value: number;
  valid: boolean;
  invalidReason: string | null;
}

export interface CartDTO {
  id: string;
  userId: string | null;
  guestToken: string | null;
  branchId: string | null;
  currency: string;
  couponCode: string | null;
  couponInfo: CartCouponInfoDTO | null;
  items: CartItemDTO[];
  itemCount: number;
  subtotalMinor: number;
  totalWeightGrams: number;
  updatedAt: string;
}

export const addCartItemSchema = z.object({
  variantId: z.string().trim().min(1),
  qty: z.number().int().min(1).max(999),
  branchId: z.string().trim().min(1).optional(),
});

export const updateCartItemSchema = z.object({
  qty: z.number().int().min(0).max(999),
  branchId: z.string().trim().min(1).optional(),
});

export const applyCouponSchema = z.object({
  code: z.string().trim().max(64).nullable().optional(),
  branchId: z.string().trim().min(1).optional(),
});

interface CartRow {
  id: string;
  user_id: string | null;
  guest_token: string | null;
  branch_id: string | null;
  coupon_code: string | null;
  currency: string;
  expires_at: string | null;
  updated_at: string;
}

interface CartItemJoinRow {
  id: string;
  variant_id: string;
  qty: number;
  product_id: string;
  product_slug: string;
  sku: string;
  barcode: string | null;
  product_name_en: string;
  product_name_ar: string;
  variant_title_en: string;
  variant_title_ar: string;
  price_minor: number;
  variant_weight_grams: number;
  product_weight_grams: number;
  taxable: number | boolean;
  stock_qty: number | null;
}

interface FlashSaleRow {
  id: string;
  variant_id: string;
  sale_price_minor: number;
  max_qty: number;
  sold_qty: number;
  starts_at: string;
  ends_at: string;
}

interface CouponRow {
  id: string;
  code: string;
  type: 'percent' | 'fixed' | 'free_shipping';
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

export async function mergeGuestCartToUser(
  db: DbExecutor,
  guestToken: string | null | undefined,
  userId: string
): Promise<void> {
  if (!guestToken || !guestToken.trim()) return;
  await db.transaction(async (tx) => {
    await mergeGuestCartOnAuth(tx, userId, guestToken);
  });
}

async function resolveDefaultBranchId(db: DbExecutor): Promise<string | null> {
  const main = await db.get<{ id: string }>(
    "SELECT id FROM branches WHERE is_active = ? ORDER BY CASE WHEN code = 'MAIN' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
    [true]
  );
  return main?.id ?? null;
}

async function resolveDefaultCurrency(db: DbExecutor): Promise<string> {
  const bp = await db.get<{ default_currency: string }>(
    'SELECT default_currency FROM business_profile LIMIT 1'
  );
  return bp?.default_currency ?? 'USD';
}

export async function findCartRow(
  db: DbExecutor,
  identity: CartIdentity
): Promise<CartRow | undefined> {
  if (identity.userId) {
    return db.get<CartRow>('SELECT * FROM carts WHERE user_id = ?', [identity.userId]);
  }
  if (identity.guestToken) {
    return db.get<CartRow>('SELECT * FROM carts WHERE guest_token = ?', [identity.guestToken]);
  }
  return undefined;
}

export async function getOrCreateCartRow(
  db: DbExecutor,
  identity: CartIdentity,
  branchId?: string | null
): Promise<CartRow> {
  if (!identity.userId && !identity.guestToken) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'User session or guest token required');
  }

  const existing = await findCartRow(db, identity);
  if (existing) {
    if (branchId && existing.branch_id !== branchId) {
      const now = nowIso();
      await db.run('UPDATE carts SET branch_id = ?, updated_at = ? WHERE id = ?', [
        branchId,
        now,
        existing.id,
      ]);
      return { ...existing, branch_id: branchId, updated_at: now };
    }
    return existing;
  }

  const resolvedBranchId = branchId ?? (await resolveDefaultBranchId(db));
  const currency = await resolveDefaultCurrency(db);
  const now = nowIso();
  const id = crypto.randomUUID();
  const expiresAt = identity.userId ? null : addDaysIso(14);

  await db.run(
    `INSERT INTO carts (id, user_id, guest_token, branch_id, coupon_code, currency, expires_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
    [
      id,
      identity.userId,
      identity.userId ? null : identity.guestToken,
      resolvedBranchId,
      currency,
      expiresAt,
      now,
    ]
  );

  return {
    id,
    user_id: identity.userId,
    guest_token: identity.userId ? null : identity.guestToken,
    branch_id: resolvedBranchId,
    coupon_code: null,
    currency,
    expires_at: expiresAt,
    updated_at: now,
  };
}

export async function validateCouponEligibility(
  db: DbExecutor,
  params: {
    code: string;
    subtotalMinor: number;
    userId: string | null;
    now?: Date;
  }
): Promise<{ valid: boolean; coupon: CouponRow | null; reason: string | null }> {
  const normalizedCode = params.code.trim().toUpperCase();
  if (!normalizedCode) {
    return { valid: false, coupon: null, reason: 'Empty coupon code' };
  }

  const coupon = await db.get<CouponRow>(
    'SELECT * FROM coupons WHERE UPPER(code) = ?',
    [normalizedCode]
  );
  if (!coupon || !coupon.is_active) {
    return { valid: false, coupon: null, reason: 'Coupon not found or inactive' };
  }

  const now = params.now ?? new Date();
  if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now.getTime()) {
    return { valid: false, coupon, reason: 'Coupon is not active yet' };
  }
  if (coupon.ends_at && isExpired(coupon.ends_at, now)) {
    return { valid: false, coupon, reason: 'Coupon has expired' };
  }
  if (coupon.usage_limit !== null && Number(coupon.used_count) >= Number(coupon.usage_limit)) {
    return { valid: false, coupon, reason: 'Coupon usage limit reached' };
  }
  if (coupon.per_user_limit !== null && params.userId) {
    const usedByUser = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM orders
       WHERE user_id = ? AND UPPER(coupon_code) = ? AND order_status != 'cancelled'`,
      [params.userId, normalizedCode]
    );
    if (Number(usedByUser?.cnt ?? 0) >= Number(coupon.per_user_limit)) {
      return { valid: false, coupon, reason: 'Per-user coupon usage limit reached' };
    }
  }
  if (params.subtotalMinor < Number(coupon.min_order_minor)) {
    return {
      valid: false,
      coupon,
      reason: `Minimum order subtotal of ${coupon.min_order_minor} minor units required`,
    };
  }

  return { valid: true, coupon, reason: null };
}

export async function getCart(
  db: DbExecutor,
  identity: CartIdentity,
  branchIdOverride?: string
): Promise<CartDTO> {
  if (branchIdOverride) {
    const branch = await db.get<{ id: string; is_active: number | boolean }>(
      'SELECT id, is_active FROM branches WHERE id = ?',
      [branchIdOverride]
    );
    if (!branch || !branch.is_active) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found or inactive');
    }
  }

  const cart = await getOrCreateCartRow(db, identity, branchIdOverride);
  const effectiveBranchId = branchIdOverride ?? cart.branch_id ?? (await resolveDefaultBranchId(db));
  const currency = await resolveDefaultCurrency(db);

  const rows = await db.query<CartItemJoinRow>(
    `SELECT ci.id, ci.variant_id, ci.qty,
            p.id AS product_id, p.slug AS product_slug,
            pv.sku, pv.barcode,
            p.name_en AS product_name_en, p.name_ar AS product_name_ar,
            pv.title_en AS variant_title_en, pv.title_ar AS variant_title_ar,
            pv.price_minor,
            pv.weight_grams AS variant_weight_grams,
            p.weight_grams AS product_weight_grams,
            p.taxable,
            bi.stock_qty
     FROM cart_items ci
     JOIN product_variants pv ON pv.id = ci.variant_id
     JOIN products p ON p.id = pv.product_id
     LEFT JOIN branch_inventory bi ON bi.variant_id = pv.id AND bi.branch_id = ?
     WHERE ci.cart_id = ? AND pv.is_active = ? AND p.status = 'active'
     ORDER BY ci.added_at ASC`,
    [effectiveBranchId ?? '', cart.id, true]
  );

  const nowStr = nowIso();
  const variantIds = rows.map((r) => r.variant_id);
  const flashByVariant = new Map<string, FlashSaleRow>();
  if (variantIds.length > 0) {
    const placeholders = variantIds.map(() => '?').join(', ');
    const flashRows = await db.query<FlashSaleRow>(
      `SELECT * FROM flash_sales
       WHERE is_active = ? AND variant_id IN (${placeholders})
         AND starts_at <= ? AND ends_at > ? AND sold_qty < max_qty`,
      [true, ...variantIds, nowStr, nowStr]
    );
    for (const fs of flashRows) {
      if (!flashByVariant.has(fs.variant_id)) {
        flashByVariant.set(fs.variant_id, fs);
      }
    }
  }

  let subtotalMinor = 0;
  let totalWeightGrams = 0;
  let itemCount = 0;

  const items: CartItemDTO[] = rows.map((r) => {
    const basePrice = Number(r.price_minor);
    const fs = flashByVariant.get(r.variant_id);
    const effectivePrice = fs ? Math.min(basePrice, Number(fs.sale_price_minor)) : basePrice;
    const qty = Number(r.qty);
    const lineSubtotal = effectivePrice * qty;
    const unitWeight = Number(r.variant_weight_grams) || Number(r.product_weight_grams) || 0;
    const stockQty = r.stock_qty !== null && r.stock_qty !== undefined ? Number(r.stock_qty) : 0;

    subtotalMinor += lineSubtotal;
    totalWeightGrams += unitWeight * qty;
    itemCount += qty;

    return {
      id: r.id,
      variantId: r.variant_id,
      productId: r.product_id,
      productSlug: r.product_slug,
      sku: r.sku,
      barcode: r.barcode,
      productNameEn: r.product_name_en,
      productNameAr: r.product_name_ar,
      variantTitleEn: r.variant_title_en,
      variantTitleAr: r.variant_title_ar,
      qty,
      basePriceMinor: basePrice,
      effectiveUnitPriceMinor: effectivePrice,
      flashSaleId: fs ? fs.id : null,
      lineSubtotalMinor: lineSubtotal,
      weightGrams: unitWeight,
      taxable: Boolean(r.taxable),
      availableStockQty: stockQty,
      inStock: stockQty >= qty,
    };
  });

  let couponInfo: CartCouponInfoDTO | null = null;
  if (cart.coupon_code) {
    const check = await validateCouponEligibility(db, {
      code: cart.coupon_code,
      subtotalMinor,
      userId: identity.userId,
    });
    if (check.coupon) {
      couponInfo = {
        code: check.coupon.code,
        type: check.coupon.type,
        value: Number(check.coupon.value),
        valid: check.valid,
        invalidReason: check.reason,
      };
    } else {
      couponInfo = {
        code: cart.coupon_code,
        type: 'fixed',
        value: 0,
        valid: false,
        invalidReason: check.reason,
      };
    }
  }

  return {
    id: cart.id,
    userId: cart.user_id,
    guestToken: cart.guest_token,
    branchId: effectiveBranchId,
    currency,
    couponCode: cart.coupon_code,
    couponInfo,
    items,
    itemCount,
    subtotalMinor,
    totalWeightGrams,
    updatedAt: typeof cart.updated_at === 'string' ? cart.updated_at : new Date(cart.updated_at).toISOString(),
  };
}

export async function addCartItem(
  db: DbExecutor,
  identity: CartIdentity,
  input: z.infer<typeof addCartItemSchema>
): Promise<CartDTO> {
  const data = addCartItemSchema.parse(input);

  const variant = await db.get<{
    id: string;
    is_active: number | boolean;
    product_status: string;
  }>(
    `SELECT pv.id, pv.is_active, p.status AS product_status
     FROM product_variants pv
     JOIN products p ON p.id = pv.product_id
     WHERE pv.id = ?`,
    [data.variantId]
  );
  if (!variant || !variant.is_active || variant.product_status !== 'active') {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product variant not found or unavailable');
  }

  let targetBranchId = data.branchId;
  if (targetBranchId) {
    const branch = await db.get<{ id: string; is_active: number | boolean }>(
      'SELECT id, is_active FROM branches WHERE id = ?',
      [targetBranchId]
    );
    if (!branch || !branch.is_active) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found or inactive');
    }
  }

  await db.transaction(async (tx) => {
    const cart = await getOrCreateCartRow(tx, identity, targetBranchId);
    targetBranchId = targetBranchId ?? cart.branch_id ?? (await resolveDefaultBranchId(tx)) ?? undefined;
    if (!targetBranchId) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'No active branch available');
    }

    const existingItem = await tx.get<{ id: string; qty: number }>(
      'SELECT id, qty FROM cart_items WHERE cart_id = ? AND variant_id = ?',
      [cart.id, data.variantId]
    );
    const nextQty = (existingItem ? Number(existingItem.qty) : 0) + data.qty;

    const inv = await tx.get<{ stock_qty: number }>(
      'SELECT stock_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [targetBranchId, data.variantId]
    );
    const available = inv ? Number(inv.stock_qty) : 0;
    if (available < nextQty) {
      throw new AppError(
        409,
        ErrorCodes.INSUFFICIENT_STOCK,
        `Requested quantity (${nextQty}) exceeds available branch stock (${available})`,
        { branchId: targetBranchId, variantId: data.variantId, availableQty: available, requestedQty: nextQty }
      );
    }

    const now = nowIso();
    if (existingItem) {
      await tx.run('UPDATE cart_items SET qty = ? WHERE id = ?', [nextQty, existingItem.id]);
    } else {
      await tx.run(
        `INSERT INTO cart_items (id, cart_id, variant_id, qty, added_at)
         VALUES (?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), cart.id, data.variantId, nextQty, now]
      );
    }

    await tx.run('UPDATE carts SET branch_id = ?, updated_at = ? WHERE id = ?', [
      targetBranchId,
      now,
      cart.id,
    ]);
  });

  return getCart(db, identity, targetBranchId);
}

export async function updateCartItem(
  db: DbExecutor,
  identity: CartIdentity,
  itemId: string,
  input: z.infer<typeof updateCartItemSchema>
): Promise<CartDTO> {
  const data = updateCartItemSchema.parse(input);
  const cart = await getOrCreateCartRow(db, identity, data.branchId);

  const item = await db.get<{ id: string; variant_id: string }>(
    'SELECT id, variant_id FROM cart_items WHERE id = ? AND cart_id = ?',
    [itemId, cart.id]
  );
  if (!item) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Cart item not found');
  }

  const now = nowIso();
  if (data.qty === 0) {
    await db.run('DELETE FROM cart_items WHERE id = ?', [item.id]);
    await db.run('UPDATE carts SET updated_at = ? WHERE id = ?', [now, cart.id]);
    return getCart(db, identity, data.branchId);
  }

  const branchId = data.branchId ?? cart.branch_id ?? (await resolveDefaultBranchId(db));
  if (!branchId) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'No active branch available');
  }

  const inv = await db.get<{ stock_qty: number }>(
    'SELECT stock_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
    [branchId, item.variant_id]
  );
  const available = inv ? Number(inv.stock_qty) : 0;
  if (available < data.qty) {
    throw new AppError(
      409,
      ErrorCodes.INSUFFICIENT_STOCK,
      `Requested quantity (${data.qty}) exceeds available branch stock (${available})`,
      { branchId, variantId: item.variant_id, availableQty: available, requestedQty: data.qty }
    );
  }

  await db.run('UPDATE cart_items SET qty = ? WHERE id = ?', [data.qty, item.id]);
  await db.run('UPDATE carts SET branch_id = ?, updated_at = ? WHERE id = ?', [
    branchId,
    now,
    cart.id,
  ]);

  return getCart(db, identity, branchId);
}

export async function removeCartItem(
  db: DbExecutor,
  identity: CartIdentity,
  itemId: string
): Promise<CartDTO> {
  const cart = await getOrCreateCartRow(db, identity);
  const res = await db.run('DELETE FROM cart_items WHERE id = ? AND cart_id = ?', [
    itemId,
    cart.id,
  ]);
  if (res.changes === 0) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Cart item not found');
  }
  await db.run('UPDATE carts SET updated_at = ? WHERE id = ?', [nowIso(), cart.id]);
  return getCart(db, identity);
}

export async function applyCartCoupon(
  db: DbExecutor,
  identity: CartIdentity,
  input: z.infer<typeof applyCouponSchema>
): Promise<CartDTO> {
  const data = applyCouponSchema.parse(input);
  const cart = await getOrCreateCartRow(db, identity, data.branchId);
  const code = data.code?.trim().toUpperCase() ?? '';

  if (!code) {
    await db.run('UPDATE carts SET coupon_code = NULL, updated_at = ? WHERE id = ?', [
      nowIso(),
      cart.id,
    ]);
    return getCart(db, identity, data.branchId);
  }

  const currentCart = await getCart(db, identity, data.branchId);
  const validation = await validateCouponEligibility(db, {
    code,
    subtotalMinor: currentCart.subtotalMinor,
    userId: identity.userId,
  });

  if (!validation.valid || !validation.coupon) {
    throw new AppError(
      422,
      ErrorCodes.VALIDATION_ERROR,
      validation.reason ?? 'Coupon is not valid for this cart'
    );
  }

  await db.run('UPDATE carts SET coupon_code = ?, updated_at = ? WHERE id = ?', [
    validation.coupon.code,
    nowIso(),
    cart.id,
  ]);

  return getCart(db, identity, data.branchId);
}

export async function clearCart(tx: DbExecutor, cartId: string): Promise<void> {
  await tx.run('DELETE FROM cart_items WHERE cart_id = ?', [cartId]);
  await tx.run('UPDATE carts SET coupon_code = NULL, updated_at = ? WHERE id = ?', [
    nowIso(),
    cartId,
  ]);
}
