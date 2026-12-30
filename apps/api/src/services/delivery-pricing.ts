import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  ErrorCodes,
  computePercentageBps,
  isExpired,
  nowIso,
  type FulfillmentType,
  type PinSource,
} from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import {
  computeHaversineKm,
  isPointInGeoJsonPolygon,
  normalizeGeoName,
} from '../integrations/maps/haversine.js';
import { writeAuditLog } from '../security/audit.js';
import type { AuditActorMeta } from './business.js';
import { validateCouponEligibility } from './cart.js';

export interface QuoteItemInput {
  variantId: string;
  qty: number;
}

export interface ShippingAddressInput {
  governorate?: string | null;
  district?: string | null;
  area?: string | null;
  street?: string | null;
  building?: string | null;
  notes?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  pinSource?: PinSource;
}

export interface PricedLineItem {
  productId: string;
  variantId: string;
  categoryId: string;
  sku: string;
  titleEn: string;
  titleAr: string;
  productNameEn: string;
  productNameAr: string;
  qty: number;
  baseUnitPriceMinor: number;
  effectiveUnitPriceMinor: number;
  lineSubtotalMinor: number;
  lineDiscountMinor: number;
  lineTotalMinor: number;
  weightGrams: number;
  taxable: boolean;
  flashSaleId: string | null;
  flashSaleQtyUsed: number;
}

export interface DeliveryZoneDTO {
  id: string;
  branchId: string;
  nameEn: string;
  nameAr: string;
  governorate: string | null;
  district: string | null;
  area: string | null;
  polygonGeojson: string | null;
  centerLat: number | null;
  centerLng: number | null;
  radiusKm: number | null;
  isActive: boolean;
}

export interface DeliveryRuleDTO {
  id: string;
  zoneId: string | null;
  branchId: string;
  ruleType: 'flat' | 'distance_per_km' | 'weight_tiered' | 'free_threshold';
  baseFeeMinor: number;
  perKmMinor: number;
  perKgMinor: number;
  freeAboveMinor: number | null;
  urgentSurchargeMinor: number;
  minOrderMinor: number;
  maxWeightGrams: number | null;
  priority: number;
  isActive: boolean;
}

export interface PricingQuoteResult {
  branchId: string;
  currency: string;
  fulfillmentType: FulfillmentType;
  isUrgent: boolean;
  items: PricedLineItem[];
  totalWeightGrams: number;
  subtotalMinor: number;
  promoDiscountMinor: number;
  couponDiscountMinor: number;
  discountMinor: number;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountMinor: number;
  taxRateBps: number;
  taxMinor: number;
  baseDeliveryFeeMinor: number;
  urgentSurchargeMinor: number;
  deliveryFeeMinor: number;
  freeShippingApplied: boolean;
  totalMinor: number;
  appliedCouponCode: string | null;
  appliedCouponId: string | null;
  appliedCouponType: 'percent' | 'fixed' | 'free_shipping' | null;
  matchedZone: DeliveryZoneDTO | null;
  matchedRule: DeliveryRuleDTO | null;
  distanceKm: number;
}

interface DeliveryZoneRow {
  id: string;
  branch_id: string;
  name_en: string;
  name_ar: string;
  governorate: string | null;
  district: string | null;
  area: string | null;
  polygon_geojson: string | null;
  center_lat: number | null;
  center_lng: number | null;
  radius_km: number | null;
  is_active: number | boolean;
}

interface DeliveryRuleRow {
  id: string;
  zone_id: string | null;
  branch_id: string;
  rule_type: 'flat' | 'distance_per_km' | 'weight_tiered' | 'free_threshold';
  base_fee_minor: number;
  per_km_minor: number;
  per_kg_minor: number;
  free_above_minor: number | null;
  urgent_surcharge_minor: number;
  min_order_minor: number;
  max_weight_grams: number | null;
  priority: number;
  is_active: number | boolean;
}

interface VariantJoinRow {
  variant_id: string;
  product_id: string;
  category_id: string;
  sku: string;
  product_name_en: string;
  product_name_ar: string;
  title_en: string;
  title_ar: string;
  price_minor: number;
  variant_weight_grams: number;
  product_weight_grams: number;
  taxable: number | boolean;
  variant_active: number | boolean;
  product_status: string;
}

interface FlashSaleRow {
  id: string;
  variant_id: string;
  sale_price_minor: number;
  max_qty: number;
  sold_qty: number;
}

interface PromotionRow {
  id: string;
  name_en: string;
  name_ar: string;
  type: 'category_discount' | 'cart_threshold' | 'bogo';
  rules_json: string;
  discount_bps: number;
  discount_minor: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: number | boolean;
}

function mapZone(r: DeliveryZoneRow): DeliveryZoneDTO {
  return {
    id: r.id,
    branchId: r.branch_id,
    nameEn: r.name_en,
    nameAr: r.name_ar,
    governorate: r.governorate,
    district: r.district,
    area: r.area,
    polygonGeojson: r.polygon_geojson,
    centerLat: r.center_lat !== null ? Number(r.center_lat) : null,
    centerLng: r.center_lng !== null ? Number(r.center_lng) : null,
    radiusKm: r.radius_km !== null ? Number(r.radius_km) : null,
    isActive: Boolean(r.is_active),
  };
}

function mapRule(r: DeliveryRuleRow): DeliveryRuleDTO {
  return {
    id: r.id,
    zoneId: r.zone_id,
    branchId: r.branch_id,
    ruleType: r.rule_type,
    baseFeeMinor: Number(r.base_fee_minor),
    perKmMinor: Number(r.per_km_minor),
    perKgMinor: Number(r.per_kg_minor),
    freeAboveMinor: r.free_above_minor !== null ? Number(r.free_above_minor) : null,
    urgentSurchargeMinor: Number(r.urgent_surcharge_minor),
    minOrderMinor: Number(r.min_order_minor),
    maxWeightGrams: r.max_weight_grams !== null ? Number(r.max_weight_grams) : null,
    priority: Number(r.priority),
    isActive: Boolean(r.is_active),
  };
}

export async function resolveDeliveryQuote(
  db: DbExecutor,
  params: {
    branchId: string;
    fulfillmentType: FulfillmentType;
    address?: ShippingAddressInput;
    discountedItemsSubtotalMinor: number;
    totalWeightGrams: number;
    isUrgent: boolean;
    hasFreeShippingCoupon: boolean;
  }
): Promise<{
  matchedZone: DeliveryZoneDTO | null;
  matchedRule: DeliveryRuleDTO | null;
  distanceKm: number;
  baseDeliveryFeeMinor: number;
  urgentSurchargeMinor: number;
  deliveryFeeMinor: number;
  freeShippingApplied: boolean;
}> {
  const branch = await db.get<{
    id: string;
    latitude: number | null;
    longitude: number | null;
    pickup_enabled: number | boolean;
    delivery_enabled: number | boolean;
    is_active: number | boolean;
  }>(
    'SELECT id, latitude, longitude, pickup_enabled, delivery_enabled, is_active FROM branches WHERE id = ?',
    [params.branchId]
  );
  if (!branch || !branch.is_active) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found or inactive');
  }

  // SPEC 6.6 Precedence Rule 1: branch_pickup -> delivery_fee_minor = 0 & bypass geofence
  if (params.fulfillmentType === 'branch_pickup') {
    if (!branch.pickup_enabled) {
      throw new AppError(422, ErrorCodes.VALIDATION_ERROR, 'Branch pickup is not enabled for this branch');
    }
    return {
      matchedZone: null,
      matchedRule: null,
      distanceKm: 0,
      baseDeliveryFeeMinor: 0,
      urgentSurchargeMinor: 0,
      deliveryFeeMinor: 0,
      freeShippingApplied: false,
    };
  }

  if (!branch.delivery_enabled) {
    throw new AppError(422, ErrorCodes.VALIDATION_ERROR, 'Delivery is not enabled for this branch');
  }

  const addr = params.address ?? {};
  const pinSource: PinSource =
    addr.pinSource && addr.pinSource !== 'none' && addr.latitude != null && addr.longitude != null
      ? addr.pinSource
      : addr.latitude != null && addr.longitude != null && addr.pinSource !== 'none'
        ? 'manual'
        : 'none';

  const zoneRows = await db.query<DeliveryZoneRow>(
    'SELECT * FROM delivery_zones WHERE branch_id = ? AND is_active = ?',
    [params.branchId, true]
  );

  let matchedZone: DeliveryZoneDTO | null = null;
  let distanceKm = 0;

  if (zoneRows.length > 0) {
    if (pinSource !== 'none' && addr.latitude != null && addr.longitude != null) {
      const point = { latitude: Number(addr.latitude), longitude: Number(addr.longitude) };
      let bestDist = Infinity;

      for (const zr of zoneRows) {
        if (zr.polygon_geojson && isPointInGeoJsonPolygon(point, zr.polygon_geojson)) {
          matchedZone = mapZone(zr);
          break;
        }
        if (zr.center_lat !== null && zr.center_lng !== null && zr.radius_km !== null) {
          const distFromCenter = computeHaversineKm(point, {
            latitude: Number(zr.center_lat),
            longitude: Number(zr.center_lng),
          });
          if (distFromCenter <= Number(zr.radius_km) && distFromCenter < bestDist) {
            bestDist = distFromCenter;
            matchedZone = mapZone(zr);
          }
        }
      }
    } else {
      const nGov = normalizeGeoName(addr.governorate);
      const nDist = normalizeGeoName(addr.district);
      const nArea = normalizeGeoName(addr.area);

      let bestScore = 0;
      for (const zr of zoneRows) {
        const zGov = normalizeGeoName(zr.governorate);
        const zDist = normalizeGeoName(zr.district);
        const zArea = normalizeGeoName(zr.area);

        if (!zGov || zGov !== nGov) continue;

        let score = 0;
        if (zDist && zArea) {
          if (nDist === zDist && nArea === zArea) score = 3;
        } else if (zDist && !zArea) {
          if (nDist === zDist) score = 2;
        } else if (!zDist && !zArea) {
          score = 1;
        }

        if (score > bestScore) {
          bestScore = score;
          matchedZone = mapZone(zr);
        }
      }
    }

    if (!matchedZone) {
      throw new AppError(
        422,
        ErrorCodes.OUTSIDE_DELIVERY_ZONE,
        'Delivery address or map pin is outside the active delivery zones for this branch'
      );
    }
  }

  if (
    branch.latitude !== null &&
    branch.longitude !== null &&
    addr.latitude != null &&
    addr.longitude != null
  ) {
    distanceKm = computeHaversineKm(
      { latitude: Number(branch.latitude), longitude: Number(branch.longitude) },
      { latitude: Number(addr.latitude), longitude: Number(addr.longitude) }
    );
  } else if (
    branch.latitude !== null &&
    branch.longitude !== null &&
    matchedZone?.centerLat != null &&
    matchedZone?.centerLng != null
  ) {
    distanceKm = computeHaversineKm(
      { latitude: Number(branch.latitude), longitude: Number(branch.longitude) },
      { latitude: matchedZone.centerLat, longitude: matchedZone.centerLng }
    );
  }

  const ruleRows = await db.query<DeliveryRuleRow>(
    `SELECT * FROM delivery_rules
     WHERE branch_id = ? AND is_active = ?
       AND (zone_id = ? OR zone_id IS NULL)
     ORDER BY priority ASC, CASE WHEN zone_id IS NOT NULL THEN 0 ELSE 1 END ASC`,
    [params.branchId, true, matchedZone?.id ?? '__none__']
  );

  const eligibleRuleRow = ruleRows.find(
    (r) =>
      params.discountedItemsSubtotalMinor >= Number(r.min_order_minor) &&
      (r.max_weight_grams === null || params.totalWeightGrams <= Number(r.max_weight_grams))
  );

  if (!eligibleRuleRow) {
    return {
      matchedZone,
      matchedRule: null,
      distanceKm,
      baseDeliveryFeeMinor: 0,
      urgentSurchargeMinor: 0,
      deliveryFeeMinor: 0,
      freeShippingApplied: params.hasFreeShippingCoupon,
    };
  }

  const rule = mapRule(eligibleRuleRow);
  let baseFeeMinor = 0;

  switch (rule.ruleType) {
    case 'flat':
      baseFeeMinor = rule.baseFeeMinor;
      break;
    case 'distance_per_km':
      baseFeeMinor = rule.baseFeeMinor + Math.round(distanceKm * rule.perKmMinor);
      break;
    case 'weight_tiered': {
      const billedKg = Math.ceil(Math.max(0, params.totalWeightGrams) / 1000);
      baseFeeMinor = rule.baseFeeMinor + billedKg * rule.perKgMinor;
      break;
    }
    case 'free_threshold':
      baseFeeMinor =
        rule.freeAboveMinor !== null && params.discountedItemsSubtotalMinor >= rule.freeAboveMinor
          ? 0
          : rule.baseFeeMinor;
      break;
  }

  let freeShippingApplied = false;
  if (rule.freeAboveMinor !== null && params.discountedItemsSubtotalMinor >= rule.freeAboveMinor) {
    baseFeeMinor = 0;
    freeShippingApplied = true;
  }
  if (params.hasFreeShippingCoupon) {
    baseFeeMinor = 0;
    freeShippingApplied = true;
  }

  const urgentSurchargeMinor = params.isUrgent ? rule.urgentSurchargeMinor : 0;
  const deliveryFeeMinor = Math.max(0, baseFeeMinor + urgentSurchargeMinor);

  return {
    matchedZone,
    matchedRule: rule,
    distanceKm,
    baseDeliveryFeeMinor: baseFeeMinor,
    urgentSurchargeMinor,
    deliveryFeeMinor,
    freeShippingApplied,
  };
}

/**
 * Authoritative 6-Step Server-Side Pricing & Delivery Engine.
 */
export async function calculateOrderPricingQuote(
  db: DbExecutor,
  params: {
    branchId: string;
    items: QuoteItemInput[];
    fulfillmentType: FulfillmentType;
    address?: ShippingAddressInput;
    couponCode?: string | null;
    userId?: string | null;
    redeemLoyaltyPoints?: number;
    isUrgent?: boolean;
  }
): Promise<PricingQuoteResult> {
  if (!params.items || params.items.length === 0) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'At least one item is required for pricing quote');
  }

  // Merge duplicate variantIds cleanly
  const qtyByVariant = new Map<string, number>();
  for (const it of params.items) {
    if (!Number.isInteger(it.qty) || it.qty <= 0) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Item quantity must be a positive integer');
    }
    qtyByVariant.set(it.variantId, (qtyByVariant.get(it.variantId) ?? 0) + it.qty);
  }

  const bp = await db.get<{
    default_currency: string;
    tax_rate_bps: number;
    loyalty_enabled: number | boolean;
    loyalty_redeem_minor_per_point: number;
  }>(
    'SELECT default_currency, tax_rate_bps, loyalty_enabled, loyalty_redeem_minor_per_point FROM business_profile LIMIT 1'
  );
  const currency = bp?.default_currency ?? 'USD';
  const taxRateBps = bp ? Number(bp.tax_rate_bps) : 0;
  const loyaltyEnabled = Boolean(bp?.loyalty_enabled);
  const loyaltyRedeemMinorPerPoint = bp ? Number(bp.loyalty_redeem_minor_per_point) : 10;

  const variantIds = Array.from(qtyByVariant.keys());
  const placeholders = variantIds.map(() => '?').join(', ');
  const variantRows = await db.query<VariantJoinRow>(
    `SELECT pv.id AS variant_id, p.id AS product_id, p.category_id, pv.sku,
            p.name_en AS product_name_en, p.name_ar AS product_name_ar,
            pv.title_en, pv.title_ar, pv.price_minor,
            pv.weight_grams AS variant_weight_grams, p.weight_grams AS product_weight_grams,
            p.taxable, pv.is_active AS variant_active, p.status AS product_status
     FROM product_variants pv
     JOIN products p ON p.id = pv.product_id
     WHERE pv.id IN (${placeholders})`,
    variantIds
  );

  const variantMap = new Map(variantRows.map((r) => [r.variant_id, r]));
  for (const vid of variantIds) {
    const v = variantMap.get(vid);
    if (!v || !v.variant_active || v.product_status !== 'active') {
      throw new AppError(404, ErrorCodes.NOT_FOUND, `Product variant '${vid}' not found or inactive`);
    }
  }

  // Step 1: Flash sale unit price -> regular variant unit price
  const nowStr = nowIso();
  const flashRows = await db.query<FlashSaleRow>(
    `SELECT id, variant_id, sale_price_minor, max_qty, sold_qty
     FROM flash_sales
     WHERE is_active = ? AND variant_id IN (${placeholders})
       AND starts_at <= ? AND ends_at > ? AND sold_qty < max_qty`,
    [true, ...variantIds, nowStr, nowStr]
  );
  const flashMap = new Map<string, FlashSaleRow>();
  for (const fs of flashRows) {
    if (!flashMap.has(fs.variant_id)) {
      flashMap.set(fs.variant_id, fs);
    }
  }

  let subtotalMinor = 0;
  let totalWeightGrams = 0;
  const lineItems: PricedLineItem[] = [];

  for (const [vid, qty] of qtyByVariant.entries()) {
    const v = variantMap.get(vid)!;
    const basePrice = Number(v.price_minor);
    const fs = flashMap.get(vid);
    let flashQtyUsed = 0;
    let lineSubtotal = basePrice * qty;
    let effectiveUnitPrice = basePrice;

    if (fs) {
      const remainingFlash = Math.max(0, Number(fs.max_qty) - Number(fs.sold_qty));
      const flashPrice = Math.min(basePrice, Number(fs.sale_price_minor));
      flashQtyUsed = Math.min(qty, remainingFlash);
      const regularQty = qty - flashQtyUsed;
      lineSubtotal = flashQtyUsed * flashPrice + regularQty * basePrice;
      effectiveUnitPrice = Math.round(lineSubtotal / qty);
    }

    const weightGrams = Number(v.variant_weight_grams) || Number(v.product_weight_grams) || 0;
    subtotalMinor += lineSubtotal;
    totalWeightGrams += weightGrams * qty;

    lineItems.push({
      productId: v.product_id,
      variantId: vid,
      categoryId: v.category_id,
      sku: v.sku,
      titleEn: v.title_en,
      titleAr: v.title_ar,
      productNameEn: v.product_name_en,
      productNameAr: v.product_name_ar,
      qty,
      baseUnitPriceMinor: basePrice,
      effectiveUnitPriceMinor: effectiveUnitPrice,
      lineSubtotalMinor: lineSubtotal,
      lineDiscountMinor: 0,
      lineTotalMinor: lineSubtotal,
      weightGrams,
      taxable: Boolean(v.taxable),
      flashSaleId: fs && flashQtyUsed > 0 ? fs.id : null,
      flashSaleQtyUsed: flashQtyUsed,
    });
  }

  // Step 2: Active Promotions (line-level category_discount & bogo, then cart_threshold)
  const promoRows = await db.query<PromotionRow>(
    `SELECT * FROM promotions WHERE is_active = ?`,
    [true]
  );
  const nowDate = new Date();
  const activePromos = promoRows.filter((p) => {
    if (p.starts_at && new Date(p.starts_at).getTime() > nowDate.getTime()) return false;
    if (p.ends_at && isExpired(p.ends_at, nowDate)) return false;
    return true;
  });

  // Build parent -> children map if any active promotion uses category_discount + includeSubcategories
  const childrenByParent = new Map<string, string[]>();
  const needsCategoryTree = activePromos.some((p) => {
    if (p.type !== 'category_discount') return false;
    try {
      const parsed = JSON.parse(p.rules_json || '{}') as Record<string, unknown>;
      return parsed.includeSubcategories === true;
    } catch {
      return false;
    }
  });
  if (needsCategoryTree) {
    const catRows = await db.query<{ id: string; parent_id: string | null }>(
      'SELECT id, parent_id FROM categories'
    );
    for (const c of catRows) {
      if (c.parent_id) {
        const list = childrenByParent.get(c.parent_id) ?? [];
        list.push(c.id);
        childrenByParent.set(c.parent_id, list);
      }
    }
  }

  const expandCategoryIds = (seedIds: string[], includeSubs: boolean): Set<string> => {
    const out = new Set<string>(seedIds);
    if (!includeSubs || seedIds.length === 0) return out;
    const queue = [...seedIds];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const kids = childrenByParent.get(cur) ?? [];
      for (const kid of kids) {
        if (!out.has(kid)) {
          out.add(kid);
          queue.push(kid);
        }
      }
    }
    return out;
  };

  let linePromoDiscountTotal = 0;
  for (const item of lineItems) {
    let bestLineDiscount = 0;
    for (const p of activePromos) {
      let rules: Record<string, unknown> = {};
      try {
        rules = JSON.parse(p.rules_json || '{}') as Record<string, unknown>;
      } catch {
        rules = {};
      }

      if (p.type === 'category_discount') {
        const catIds: string[] = [];
        if (typeof rules.categoryId === 'string') catIds.push(rules.categoryId);
        if (Array.isArray(rules.categoryIds)) {
          for (const cid of rules.categoryIds) {
            if (typeof cid === 'string') catIds.push(cid);
          }
        }
        const expandedCats = expandCategoryIds(catIds, rules.includeSubcategories === true);
        if (catIds.length === 0 || expandedCats.has(item.categoryId)) {
          const disc =
            Number(p.discount_bps) > 0
              ? computePercentageBps(item.lineSubtotalMinor, Number(p.discount_bps))
              : Math.min(item.lineSubtotalMinor, Number(p.discount_minor) * item.qty);
          if (disc > bestLineDiscount) bestLineDiscount = disc;
        }
      } else if (p.type === 'bogo') {
        const matchVariant =
          typeof rules.variantId === 'string' ? rules.variantId === item.variantId : true;
        const matchCategory =
          typeof rules.categoryId === 'string' ? rules.categoryId === item.categoryId : true;
        if (matchVariant && matchCategory) {
          const buyQty = Math.max(1, Number(rules.buyQty ?? 1));
          const getQty = Math.max(1, Number(rules.getQty ?? 1));
          const groupSize = buyQty + getQty;
          const freeUnits = Math.floor(item.qty / groupSize) * getQty;
          if (freeUnits > 0) {
            const bps = Number(p.discount_bps) > 0 ? Number(p.discount_bps) : 10000;
            const disc = computePercentageBps(
              freeUnits * item.effectiveUnitPriceMinor,
              bps
            );
            if (disc > bestLineDiscount) bestLineDiscount = disc;
          }
        }
      }
    }

    bestLineDiscount = Math.min(item.lineSubtotalMinor, bestLineDiscount);
    item.lineDiscountMinor = bestLineDiscount;
    item.lineTotalMinor = item.lineSubtotalMinor - bestLineDiscount;
    linePromoDiscountTotal += bestLineDiscount;
  }

  const afterLinePromosSubtotal = Math.max(0, subtotalMinor - linePromoDiscountTotal);
  let cartThresholdPromoDiscount = 0;
  for (const p of activePromos) {
    if (p.type !== 'cart_threshold') continue;
    let rules: Record<string, unknown> = {};
    try {
      rules = JSON.parse(p.rules_json || '{}') as Record<string, unknown>;
    } catch {
      rules = {};
    }
    const minOrderMinor = Number(rules.minSubtotalMinor ?? rules.minOrderMinor ?? 0);
    if (afterLinePromosSubtotal >= minOrderMinor) {
      const disc =
        Number(p.discount_bps) > 0
          ? computePercentageBps(afterLinePromosSubtotal, Number(p.discount_bps))
          : Math.min(afterLinePromosSubtotal, Number(p.discount_minor));
      if (disc > cartThresholdPromoDiscount) {
        cartThresholdPromoDiscount = disc;
      }
    }
  }
  cartThresholdPromoDiscount = Math.min(afterLinePromosSubtotal, cartThresholdPromoDiscount);
  const promoDiscountMinor = linePromoDiscountTotal + cartThresholdPromoDiscount;
  const afterPromosSubtotal = Math.max(0, subtotalMinor - promoDiscountMinor);

  // Step 3: Coupon discount
  let couponDiscountMinor = 0;
  let appliedCouponCode: string | null = null;
  let appliedCouponId: string | null = null;
  let appliedCouponType: 'percent' | 'fixed' | 'free_shipping' | null = null;

  if (params.couponCode && params.couponCode.trim().length > 0) {
    const check = await validateCouponEligibility(db, {
      code: params.couponCode,
      subtotalMinor: afterPromosSubtotal,
      userId: params.userId ?? null,
    });
    if (!check.valid || !check.coupon) {
      throw new AppError(
        422,
        ErrorCodes.VALIDATION_ERROR,
        check.reason ?? 'Coupon is invalid'
      );
    }
    appliedCouponCode = check.coupon.code;
    appliedCouponId = check.coupon.id;
    appliedCouponType = check.coupon.type;

    if (check.coupon.type === 'percent') {
      couponDiscountMinor = computePercentageBps(afterPromosSubtotal, Number(check.coupon.value));
      if (check.coupon.max_discount_minor !== null) {
        couponDiscountMinor = Math.min(couponDiscountMinor, Number(check.coupon.max_discount_minor));
      }
    } else if (check.coupon.type === 'fixed') {
      couponDiscountMinor = Math.min(afterPromosSubtotal, Number(check.coupon.value));
      if (check.coupon.max_discount_minor !== null) {
        couponDiscountMinor = Math.min(couponDiscountMinor, Number(check.coupon.max_discount_minor));
      }
    }
    couponDiscountMinor = Math.min(afterPromosSubtotal, Math.max(0, couponDiscountMinor));
  }

  const discountMinor = promoDiscountMinor + couponDiscountMinor;
  const afterCouponSubtotal = Math.max(0, subtotalMinor - discountMinor);

  // Step 4: Loyalty points redemption
  let loyaltyPointsRedeemed = 0;
  let loyaltyDiscountMinor = 0;
  const requestedPoints = Math.max(0, Math.floor(params.redeemLoyaltyPoints ?? 0));

  if (requestedPoints > 0) {
    if (!loyaltyEnabled) {
      throw new AppError(422, ErrorCodes.VALIDATION_ERROR, 'Loyalty program is not enabled');
    }
    if (!params.userId) {
      throw new AppError(401, ErrorCodes.UNAUTHORIZED, 'Authentication required to redeem loyalty points');
    }
    const loyaltyAcc = await db.get<{ points_balance: number }>(
      'SELECT points_balance FROM loyalty_accounts WHERE user_id = ?',
      [params.userId]
    );
    const balance = loyaltyAcc ? Number(loyaltyAcc.points_balance) : 0;
    if (requestedPoints > balance) {
      throw new AppError(
        422,
        ErrorCodes.VALIDATION_ERROR,
        `Insufficient loyalty points balance (requested ${requestedPoints}, available ${balance})`
      );
    }
    const rawLoyaltyValue = requestedPoints * loyaltyRedeemMinorPerPoint;
    loyaltyDiscountMinor = Math.min(afterCouponSubtotal, rawLoyaltyValue);
    loyaltyPointsRedeemed =
      loyaltyRedeemMinorPerPoint > 0
        ? Math.min(requestedPoints, Math.ceil(loyaltyDiscountMinor / loyaltyRedeemMinorPerPoint))
        : 0;
  }

  const discountedItemsSubtotalMinor = Math.max(0, afterCouponSubtotal - loyaltyDiscountMinor);

  // Step 5: Tax rounding over taxable discounted items
  const taxableAfterLinePromos = lineItems
    .filter((i) => i.taxable)
    .reduce((sum, i) => sum + i.lineTotalMinor, 0);

  let taxableDiscountedItemsMinor = 0;
  if (afterLinePromosSubtotal > 0 && taxableAfterLinePromos > 0) {
    const cartLevelDiscounts =
      cartThresholdPromoDiscount + couponDiscountMinor + loyaltyDiscountMinor;
    const taxableShare = taxableAfterLinePromos / afterLinePromosSubtotal;
    const taxableCartDiscount = Math.round(cartLevelDiscounts * taxableShare);
    taxableDiscountedItemsMinor = Math.max(0, taxableAfterLinePromos - taxableCartDiscount);
  }

  const taxMinor = Math.round((taxableDiscountedItemsMinor * taxRateBps) / 10000);

  // Delivery pricing precedence
  const delivery = await resolveDeliveryQuote(db, {
    branchId: params.branchId,
    fulfillmentType: params.fulfillmentType,
    address: params.address,
    discountedItemsSubtotalMinor,
    totalWeightGrams,
    isUrgent: Boolean(params.isUrgent),
    hasFreeShippingCoupon: appliedCouponType === 'free_shipping',
  });

  // Step 6: Grand total
  const totalMinor = Math.max(
    0,
    subtotalMinor - discountMinor - loyaltyDiscountMinor + taxMinor + delivery.deliveryFeeMinor
  );

  return {
    branchId: params.branchId,
    currency,
    fulfillmentType: params.fulfillmentType,
    isUrgent: Boolean(params.isUrgent),
    items: lineItems,
    totalWeightGrams,
    subtotalMinor,
    promoDiscountMinor,
    couponDiscountMinor,
    discountMinor,
    loyaltyPointsRedeemed,
    loyaltyDiscountMinor,
    taxRateBps,
    taxMinor,
    baseDeliveryFeeMinor: delivery.baseDeliveryFeeMinor,
    urgentSurchargeMinor: delivery.urgentSurchargeMinor,
    deliveryFeeMinor: delivery.deliveryFeeMinor,
    freeShippingApplied: delivery.freeShippingApplied,
    totalMinor,
    appliedCouponCode,
    appliedCouponId,
    appliedCouponType,
    matchedZone: delivery.matchedZone,
    matchedRule: delivery.matchedRule,
    distanceKm: delivery.distanceKm,
  };
}

// ---------------- Admin CRUD for Delivery Zones & Rules ----------------

export const deliveryZoneCreateSchema = z.object({
  branchId: z.string().trim().min(1),
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  governorate: z.string().trim().max(100).nullable().optional(),
  district: z.string().trim().max(100).nullable().optional(),
  area: z.string().trim().max(120).nullable().optional(),
  polygonGeojson: z.string().trim().nullable().optional(),
  centerLat: z.number().min(-90).max(90).nullable().optional(),
  centerLng: z.number().min(-180).max(180).nullable().optional(),
  radiusKm: z.number().positive().max(1000).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

export const deliveryZoneUpdateSchema = deliveryZoneCreateSchema.partial();

export const deliveryRuleCreateSchema = z.object({
  zoneId: z.string().trim().nullable().optional(),
  branchId: z.string().trim().min(1),
  ruleType: z.enum(['flat', 'distance_per_km', 'weight_tiered', 'free_threshold']),
  baseFeeMinor: z.number().int().min(0).default(0),
  perKmMinor: z.number().int().min(0).default(0),
  perKgMinor: z.number().int().min(0).default(0),
  freeAboveMinor: z.number().int().min(0).nullable().optional(),
  urgentSurchargeMinor: z.number().int().min(0).default(0),
  minOrderMinor: z.number().int().min(0).default(0),
  maxWeightGrams: z.number().int().min(0).nullable().optional(),
  priority: z.number().int().min(0).default(100),
  isActive: z.boolean().optional().default(true),
});

export const deliveryRuleUpdateSchema = deliveryRuleCreateSchema.partial();

export async function listDeliveryZones(
  db: DbExecutor,
  branchId?: string,
  allowedBranchIds?: string[] | null
): Promise<DeliveryZoneDTO[]> {
  if (branchId) {
    const rows = await db.query<DeliveryZoneRow>(
      'SELECT * FROM delivery_zones WHERE branch_id = ? ORDER BY name_en ASC',
      [branchId]
    );
    return rows.map(mapZone);
  }
  if (allowedBranchIds !== undefined && allowedBranchIds !== null) {
    if (allowedBranchIds.length === 0) return [];
    const ph = allowedBranchIds.map(() => '?').join(', ');
    const rows = await db.query<DeliveryZoneRow>(
      `SELECT * FROM delivery_zones WHERE branch_id IN (${ph}) ORDER BY name_en ASC`,
      allowedBranchIds
    );
    return rows.map(mapZone);
  }
  const rows = await db.query<DeliveryZoneRow>('SELECT * FROM delivery_zones ORDER BY name_en ASC');
  return rows.map(mapZone);
}

export async function getDeliveryZoneById(
  db: DbExecutor,
  id: string
): Promise<DeliveryZoneDTO> {
  const row = await db.get<DeliveryZoneRow>('SELECT * FROM delivery_zones WHERE id = ?', [id]);
  if (!row) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Delivery zone not found');
  }
  return mapZone(row);
}

export async function createDeliveryZone(
  db: DbClient,
  input: z.infer<typeof deliveryZoneCreateSchema>,
  audit: AuditActorMeta
): Promise<DeliveryZoneDTO> {
  const data = deliveryZoneCreateSchema.parse(input);
  const id = crypto.randomUUID();
  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO delivery_zones (
        id, branch_id, name_en, name_ar, governorate, district, area,
        polygon_geojson, center_lat, center_lng, radius_km, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.branchId,
        data.nameEn,
        data.nameAr,
        data.governorate ?? null,
        data.district ?? null,
        data.area ?? null,
        data.polygonGeojson ?? null,
        data.centerLat ?? null,
        data.centerLng ?? null,
        data.radiusKm ?? null,
        data.isActive,
      ]
    );
    const created = await tx.get<DeliveryZoneRow>('SELECT * FROM delivery_zones WHERE id = ?', [id]);
    const dto = mapZone(created!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'delivery_zone.create',
      resourceType: 'delivery_zone',
      resourceId: id,
      branchId: data.branchId,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updateDeliveryZone(
  db: DbClient,
  id: string,
  input: z.infer<typeof deliveryZoneUpdateSchema>,
  audit: AuditActorMeta
): Promise<DeliveryZoneDTO> {
  const data = deliveryZoneUpdateSchema.parse(input);
  const existing = await db.get<DeliveryZoneRow>('SELECT * FROM delivery_zones WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Delivery zone not found');
  }
  const beforeDto = mapZone(existing);

  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE delivery_zones SET
        branch_id = ?, name_en = ?, name_ar = ?, governorate = ?, district = ?, area = ?,
        polygon_geojson = ?, center_lat = ?, center_lng = ?, radius_km = ?, is_active = ?
       WHERE id = ?`,
      [
        data.branchId ?? existing.branch_id,
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.governorate !== undefined ? data.governorate : existing.governorate,
        data.district !== undefined ? data.district : existing.district,
        data.area !== undefined ? data.area : existing.area,
        data.polygonGeojson !== undefined ? data.polygonGeojson : existing.polygon_geojson,
        data.centerLat !== undefined ? data.centerLat : existing.center_lat,
        data.centerLng !== undefined ? data.centerLng : existing.center_lng,
        data.radiusKm !== undefined ? data.radiusKm : existing.radius_km,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        id,
      ]
    );
    const updated = await tx.get<DeliveryZoneRow>('SELECT * FROM delivery_zones WHERE id = ?', [id]);
    const afterDto = mapZone(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'delivery_zone.update',
      resourceType: 'delivery_zone',
      resourceId: id,
      branchId: afterDto.branchId,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function deleteDeliveryZone(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<DeliveryZoneRow>('SELECT * FROM delivery_zones WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Delivery zone not found');
  }
  const beforeDto = mapZone(existing);
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM delivery_zones WHERE id = ?', [id]);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'delivery_zone.delete',
      resourceType: 'delivery_zone',
      resourceId: id,
      branchId: existing.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}

export async function listDeliveryRules(
  db: DbExecutor,
  branchId?: string,
  allowedBranchIds?: string[] | null
): Promise<DeliveryRuleDTO[]> {
  if (branchId) {
    const rows = await db.query<DeliveryRuleRow>(
      'SELECT * FROM delivery_rules WHERE branch_id = ? ORDER BY priority ASC',
      [branchId]
    );
    return rows.map(mapRule);
  }
  if (allowedBranchIds !== undefined && allowedBranchIds !== null) {
    if (allowedBranchIds.length === 0) return [];
    const ph = allowedBranchIds.map(() => '?').join(', ');
    const rows = await db.query<DeliveryRuleRow>(
      `SELECT * FROM delivery_rules WHERE branch_id IN (${ph}) ORDER BY priority ASC`,
      allowedBranchIds
    );
    return rows.map(mapRule);
  }
  const rows = await db.query<DeliveryRuleRow>('SELECT * FROM delivery_rules ORDER BY priority ASC');
  return rows.map(mapRule);
}

export async function getDeliveryRuleById(
  db: DbExecutor,
  id: string
): Promise<DeliveryRuleDTO> {
  const row = await db.get<DeliveryRuleRow>('SELECT * FROM delivery_rules WHERE id = ?', [id]);
  if (!row) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Delivery rule not found');
  }
  return mapRule(row);
}

export async function createDeliveryRule(
  db: DbClient,
  input: z.infer<typeof deliveryRuleCreateSchema>,
  audit: AuditActorMeta
): Promise<DeliveryRuleDTO> {
  const data = deliveryRuleCreateSchema.parse(input);
  const id = crypto.randomUUID();
  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO delivery_rules (
        id, zone_id, branch_id, rule_type, base_fee_minor, per_km_minor, per_kg_minor,
        free_above_minor, urgent_surcharge_minor, min_order_minor, max_weight_grams, priority, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.zoneId ?? null,
        data.branchId,
        data.ruleType,
        data.baseFeeMinor,
        data.perKmMinor,
        data.perKgMinor,
        data.freeAboveMinor ?? null,
        data.urgentSurchargeMinor,
        data.minOrderMinor,
        data.maxWeightGrams ?? null,
        data.priority,
        data.isActive,
      ]
    );
    const created = await tx.get<DeliveryRuleRow>('SELECT * FROM delivery_rules WHERE id = ?', [id]);
    const dto = mapRule(created!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'delivery_rule.create',
      resourceType: 'delivery_rule',
      resourceId: id,
      branchId: data.branchId,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updateDeliveryRule(
  db: DbClient,
  id: string,
  input: z.infer<typeof deliveryRuleUpdateSchema>,
  audit: AuditActorMeta
): Promise<DeliveryRuleDTO> {
  const data = deliveryRuleUpdateSchema.parse(input);
  const existing = await db.get<DeliveryRuleRow>('SELECT * FROM delivery_rules WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Delivery rule not found');
  }
  const beforeDto = mapRule(existing);

  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE delivery_rules SET
        zone_id = ?, branch_id = ?, rule_type = ?, base_fee_minor = ?,
        per_km_minor = ?, per_kg_minor = ?, free_above_minor = ?,
        urgent_surcharge_minor = ?, min_order_minor = ?, max_weight_grams = ?,
        priority = ?, is_active = ?
       WHERE id = ?`,
      [
        data.zoneId !== undefined ? data.zoneId : existing.zone_id,
        data.branchId ?? existing.branch_id,
        data.ruleType ?? existing.rule_type,
        data.baseFeeMinor ?? existing.base_fee_minor,
        data.perKmMinor ?? existing.per_km_minor,
        data.perKgMinor ?? existing.per_kg_minor,
        data.freeAboveMinor !== undefined ? data.freeAboveMinor : existing.free_above_minor,
        data.urgentSurchargeMinor ?? existing.urgent_surcharge_minor,
        data.minOrderMinor ?? existing.min_order_minor,
        data.maxWeightGrams !== undefined ? data.maxWeightGrams : existing.max_weight_grams,
        data.priority ?? existing.priority,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        id,
      ]
    );
    const updated = await tx.get<DeliveryRuleRow>('SELECT * FROM delivery_rules WHERE id = ?', [id]);
    const afterDto = mapRule(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'delivery_rule.update',
      resourceType: 'delivery_rule',
      resourceId: id,
      branchId: afterDto.branchId,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function deleteDeliveryRule(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<DeliveryRuleRow>('SELECT * FROM delivery_rules WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Delivery rule not found');
  }
  const beforeDto = mapRule(existing);
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM delivery_rules WHERE id = ?', [id]);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'delivery_rule.delete',
      resourceType: 'delivery_rule',
      resourceId: id,
      branchId: existing.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}
