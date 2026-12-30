import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError, ErrorCodes, addDaysIso, nowIso } from '@ecommerce/shared';
import { SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import {
  computeHaversineKm,
  isPointInGeoJsonPolygon,
  normalizeGeoName,
} from '../../apps/api/src/integrations/maps/haversine.js';
import {
  WebhookGatewayPaymentAdapter,
  computeHmacSha256Hex,
} from '../../apps/api/src/integrations/payments/webhook-adapter.js';
import {
  calculateOrderPricingQuote,
  resolveDeliveryQuote,
} from '../../apps/api/src/services/delivery-pricing.js';
import { createTestContext, type TestContext } from '../helpers/test-env.js';

describe('Unit: Maps Haversine, Geofencing, Delivery Pricing Precedence, 6-Step Stack & Webhook HMAC', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('computes accurate Haversine distances, GeoJSON polygon containment (with holes), and Arabic geo normalization', () => {
    expect(
      computeHaversineKm({ latitude: 15.3352, longitude: 44.191 }, { latitude: 15.3352, longitude: 44.191 })
    ).toBe(0);

    const sanaaToAden = computeHaversineKm(
      { latitude: 15.3352, longitude: 44.191 },
      { latitude: 12.7855, longitude: 45.0187 }
    );
    expect(sanaaToAden).toBeGreaterThan(290);
    expect(sanaaToAden).toBeLessThan(305);

    const polyWithHole = JSON.stringify({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [44.1, 15.3],
            [44.3, 15.3],
            [44.3, 15.4],
            [44.1, 15.4],
            [44.1, 15.3],
          ],
          [
            [44.18, 15.34],
            [44.22, 15.34],
            [44.22, 15.36],
            [44.18, 15.36],
            [44.18, 15.34],
          ],
        ],
      },
    });

    expect(isPointInGeoJsonPolygon({ latitude: 15.32, longitude: 44.15 }, polyWithHole)).toBe(true);
    expect(isPointInGeoJsonPolygon({ latitude: 15.35, longitude: 44.2 }, polyWithHole)).toBe(false); // inside hole
    expect(isPointInGeoJsonPolygon({ latitude: 15.5, longitude: 44.5 }, polyWithHole)).toBe(false); // outside

    expect(normalizeGeoName('أمانة العاصمة')).toBe('امانه العاصمه');
  });

  it('enforces delivery pricing precedence: branch_pickup=0, flat, distance_per_km, weight_tiered, free threshold, urgent, and outside-zone 422', async () => {
    const mainId = SEED_IDS.branches.main;

    // 1. branch_pickup bypasses geofence & fees = 0
    const pickup = await resolveDeliveryQuote(ctx.db, {
      branchId: mainId,
      fulfillmentType: 'branch_pickup',
      discountedItemsSubtotalMinor: 5000,
      totalWeightGrams: 5000,
      isUrgent: true,
      hasFreeShippingCoupon: false,
    });
    expect(pickup.deliveryFeeMinor).toBe(0);

    // 2. Flat rule on Sanaa/Al-Sabeen/Hadda (base 300, urgent 400, freeAbove 25000)
    const flatNormal = await resolveDeliveryQuote(ctx.db, {
      branchId: mainId,
      fulfillmentType: 'delivery',
      address: { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', pinSource: 'none' },
      discountedItemsSubtotalMinor: 10000,
      totalWeightGrams: 500,
      isUrgent: false,
      hasFreeShippingCoupon: false,
    });
    expect(flatNormal.baseDeliveryFeeMinor).toBe(300);
    expect(flatNormal.deliveryFeeMinor).toBe(300);

    const flatUrgentFreeThreshold = await resolveDeliveryQuote(ctx.db, {
      branchId: mainId,
      fulfillmentType: 'delivery',
      address: { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', pinSource: 'none' },
      discountedItemsSubtotalMinor: 25000, // meets freeAboveMinor
      totalWeightGrams: 500,
      isUrgent: true,
      hasFreeShippingCoupon: false,
    });
    expect(flatUrgentFreeThreshold.freeShippingApplied).toBe(true);
    expect(flatUrgentFreeThreshold.baseDeliveryFeeMinor).toBe(0);
    expect(flatUrgentFreeThreshold.urgentSurchargeMinor).toBe(400);
    expect(flatUrgentFreeThreshold.deliveryFeeMinor).toBe(400);

    // 3. Distance per km rule (Greater Sanaa radius 25km, ~18km away from mainCore center so matches mainGreater)
    const distQuote = await resolveDeliveryQuote(ctx.db, {
      branchId: mainId,
      fulfillmentType: 'delivery',
      address: { latitude: 15.49, longitude: 44.191, pinSource: 'manual' },
      discountedItemsSubtotalMinor: 10000,
      totalWeightGrams: 500,
      isUrgent: false,
      hasFreeShippingCoupon: false,
    });
    expect(distQuote.matchedRule?.ruleType).toBe('distance_per_km');
    expect(distQuote.distanceKm).toBeGreaterThan(15);
    expect(distQuote.deliveryFeeMinor).toBe(250 + Math.round(distQuote.distanceKm * 50));

    // 4. Weight-tiered fallback rule (>30kg matches mainFallbackWeight: base 400 + ceil(kg)*100)
    const heavyQuote = await resolveDeliveryQuote(ctx.db, {
      branchId: mainId,
      fulfillmentType: 'delivery',
      address: { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', pinSource: 'none' },
      discountedItemsSubtotalMinor: 10000,
      totalWeightGrams: 35200, // 36 kg billed
      isUrgent: false,
      hasFreeShippingCoupon: false,
    });
    expect(heavyQuote.matchedRule?.ruleType).toBe('weight_tiered');
    expect(heavyQuote.deliveryFeeMinor).toBe(400 + 36 * 100);

    // 5. Outside delivery zone throws 422 OUTSIDE_DELIVERY_ZONE
    await expect(
      resolveDeliveryQuote(ctx.db, {
        branchId: mainId,
        fulfillmentType: 'delivery',
        address: { latitude: 12.7855, longitude: 45.0187, pinSource: 'gps' }, // Aden point for Sanaa branch
        discountedItemsSubtotalMinor: 10000,
        totalWeightGrams: 500,
        isUrgent: false,
        hasFreeShippingCoupon: false,
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: ErrorCodes.OUTSIDE_DELIVERY_ZONE,
    });
  });

  it('executes the 6-step pricing stack (flash sale -> promo -> coupon -> loyalty -> tax -> delivery)', async () => {
    // Isolate deterministic promo/coupon fixtures in a dedicated transaction/setup
    await ctx.db.run('UPDATE promotions SET is_active = 0');
    await ctx.db.run('UPDATE flash_sales SET is_active = 0');

    // Create a controlled category_discount (10% = 1000 bps) for smartphones and a fixed coupon
    const now = nowIso();
    const future = addDaysIso(7);
    await ctx.db.run(
      `INSERT INTO promotions (
        id, name_en, name_ar, type, rules_json, discount_bps, discount_minor, starts_at, ends_at, is_active
      ) VALUES ('promo-unit-1', 'Phones 10%', 'خصم هواتف 10%', 'category_discount', ?, 1000, 0, ?, ?, 1)`,
      [JSON.stringify({ categoryId: CATALOG_SEED_IDS.categories.smartphones }), now, future]
    );

    // Variant proPhone128Black = 49900 minor. Qty 1.
    // Step 1: subtotal = 49900
    // Step 2: 10% promo = 4990 -> afterPromos = 44910
    // Step 3: SAVE10 (10% capped at 10000) -> 10% of 44910 = 4491 -> afterCoupon = 40419
    // Step 4: Redeem 100 loyalty points (10 minor/point = 1000) -> discountedItems = 39419
    // Step 5: Tax 5% (500 bps) on 39419 = round(39419 * 500 / 10000) = 1971
    // Delivery: discountedItems (39419) >= freeAboveMinor (25000) => free shipping base = 0
    // Step 6: total = 49900 - (4990 + 4491) - 1000 + 1971 + 0 = 41390
    const quote = await calculateOrderPricingQuote(ctx.db, {
      branchId: SEED_IDS.branches.main,
      items: [{ variantId: CATALOG_SEED_IDS.variants.proPhone128Black, qty: 1 }],
      fulfillmentType: 'delivery',
      address: { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', pinSource: 'none' },
      couponCode: 'SAVE10',
      userId: SEED_IDS.users.customer,
      redeemLoyaltyPoints: 100,
      isUrgent: false,
    });

    expect(quote.subtotalMinor).toBe(49900);
    expect(quote.promoDiscountMinor).toBe(4990);
    expect(quote.couponDiscountMinor).toBe(4491);
    expect(quote.loyaltyDiscountMinor).toBe(1000);
    expect(quote.taxMinor).toBe(1971);
    expect(quote.freeShippingApplied).toBe(true);
    expect(quote.deliveryFeeMinor).toBe(0);
    expect(quote.totalMinor).toBe(41390);
  });

  it('verifies HMAC-SHA256 webhook signatures in constant time and rejects invalid signatures', () => {
    const adapter = new WebhookGatewayPaymentAdapter();
    const rawBody = Buffer.from(
      JSON.stringify({ eventId: 'evt-1', status: 'paid', amountMinor: 10000, currency: 'USD' }),
      'utf8'
    );
    const secret = 'test-webhook-secret-xyz';
    const methodConfig = {
      id: 'pm-1',
      code: 'webhook_gateway',
      nameEn: 'Gateway',
      nameAr: 'بوابة',
      mode: 'external_api' as const,
      providerAdapter: 'webhook_gateway',
      accountNumber: null,
      accountHolderName: null,
      qrImageFileId: null,
      instructionsEn: null,
      instructionsAr: null,
      config: { webhookSecret: secret },
      isActive: true,
      sortOrder: 1,
    };

    const sig = computeHmacSha256Hex(rawBody, secret);
    expect(
      adapter.verifyWebhookSignature({
        rawBody,
        signatureHeader: `sha256=${sig}`,
        providerCode: 'webhook_gateway',
        methodConfig,
        nodeEnv: 'test',
      })
    ).toBe(true);

    expect(
      adapter.verifyWebhookSignature({
        rawBody,
        signatureHeader: sig,
        providerCode: 'webhook_gateway',
        methodConfig,
        nodeEnv: 'test',
      })
    ).toBe(true);

    // Tampered payload
    expect(
      adapter.verifyWebhookSignature({
        rawBody: Buffer.from('{"eventId":"evt-1","amountMinor":1}', 'utf8'),
        signatureHeader: `sha256=${sig}`,
        providerCode: 'webhook_gateway',
        methodConfig,
        nodeEnv: 'test',
      })
    ).toBe(false);

    // Missing or wrong signature
    expect(
      adapter.verifyWebhookSignature({
        rawBody,
        signatureHeader: undefined,
        providerCode: 'webhook_gateway',
        methodConfig,
        nodeEnv: 'test',
      })
    ).toBe(false);
    expect(
      adapter.verifyWebhookSignature({
        rawBody,
        signatureHeader: 'sha256=' + '0'.repeat(64),
        providerCode: 'webhook_gateway',
        methodConfig,
        nodeEnv: 'test',
      })
    ).toBe(false);
  });
});
