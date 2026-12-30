import { addDaysIso, nowIso } from '@ecommerce/shared';
import type { DbClient } from './client.js';
import { SEED_IDS } from './seed.js';
import { CATALOG_SEED_IDS } from './seed-catalog.js';

export const PROMO_SEED_IDS = {
  coupons: {
    save10: '91000000-0000-4000-8000-000000000001',
    freeship: '91000000-0000-4000-8000-000000000002',
    welcome20: '91000000-0000-4000-8000-000000000003',
  },
  promotions: {
    electronics5: '92000000-0000-4000-8000-000000000001',
    cartThreshold: '92000000-0000-4000-8000-000000000002',
  },
  flashSales: {
    headphonesFlash: '93000000-0000-4000-8000-000000000001',
  },
  loyalty: {
    customerAccount: '94000000-0000-4000-8000-000000000001',
    welcomeLedger: '95000000-0000-4000-8000-000000000001',
  },
} as const;

export async function seedPromos(db: DbClient): Promise<void> {
  const now = nowIso();
  const next90Days = addDaysIso(90);
  const next14Days = addDaysIso(14);

  await db.transaction(async (tx) => {
    // 1. Sample active coupons
    const coupons = [
      {
        id: PROMO_SEED_IDS.coupons.save10,
        code: 'SAVE10',
        type: 'percent',
        value: 1000, // 10% in bps
        minOrderMinor: 5000,
        maxDiscountMinor: 10000,
        usageLimit: 500,
        perUserLimit: 3,
      },
      {
        id: PROMO_SEED_IDS.coupons.freeship,
        code: 'FREESHIP',
        type: 'free_shipping',
        value: 0,
        minOrderMinor: 3000,
        maxDiscountMinor: null,
        usageLimit: 1000,
        perUserLimit: 5,
      },
      {
        id: PROMO_SEED_IDS.coupons.welcome20,
        code: 'WELCOME20',
        type: 'fixed',
        value: 2000, // $20.00
        minOrderMinor: 10000,
        maxDiscountMinor: 2000,
        usageLimit: 200,
        perUserLimit: 1,
      },
    ];

    for (const c of coupons) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM coupons WHERE code = ?', [c.code]);
      if (!exists) {
        await tx.run(
          `INSERT INTO coupons (
            id, code, type, value, min_order_minor, max_discount_minor,
            usage_limit, used_count, per_user_limit, starts_at, ends_at, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
          [
            c.id,
            c.code,
            c.type,
            c.value,
            c.minOrderMinor,
            c.maxDiscountMinor,
            c.usageLimit,
            c.perUserLimit,
            now,
            next90Days,
            true,
          ]
        );
      }
    }

    // 2. Active Promotions
    const promos = [
      {
        id: PROMO_SEED_IDS.promotions.electronics5,
        nameEn: 'Electronics 5% Seasonal Offer',
        nameAr: 'عرض موسمي خصم 5% على الإلكترونيات',
        type: 'category_discount',
        rulesJson: JSON.stringify({
          categoryId: CATALOG_SEED_IDS.categories.electronics,
          includeSubcategories: true,
        }),
        discountBps: 500,
        discountMinor: 0,
      },
      {
        id: PROMO_SEED_IDS.promotions.cartThreshold,
        nameEn: 'Spend $300+ Save $15',
        nameAr: 'خصم 15 دولار عند الشراء بقيمة 300 دولار فأكثر',
        type: 'cart_threshold',
        rulesJson: JSON.stringify({
          minSubtotalMinor: 30000,
        }),
        discountBps: 0,
        discountMinor: 1500,
      },
    ];

    for (const p of promos) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM promotions WHERE id = ?', [p.id]);
      if (!exists) {
        await tx.run(
          `INSERT INTO promotions (
            id, name_en, name_ar, type, rules_json, discount_bps, discount_minor,
            starts_at, ends_at, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [p.id, p.nameEn, p.nameAr, p.type, p.rulesJson, p.discountBps, p.discountMinor, now, next90Days, true]
        );
      }
    }

    // 3. Active Flash Sale
    const flashExists = await tx.get<{ id: string }>(
      'SELECT id FROM flash_sales WHERE id = ?',
      [PROMO_SEED_IDS.flashSales.headphonesFlash]
    );
    if (!flashExists) {
      await tx.run(
        `INSERT INTO flash_sales (
          id, name_en, name_ar, variant_id, sale_price_minor, max_qty, sold_qty,
          starts_at, ends_at, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [
          PROMO_SEED_IDS.flashSales.headphonesFlash,
          'Flash Deal: Meridian ANC Headphones',
          'عرض خاطف: سماعات ميريديان عازلة للضوضاء',
          CATALOG_SEED_IDS.variants.studioHeadphonesMatte,
          14900,
          15,
          now,
          next14Days,
          true,
        ]
      );
    }

    // 4. Initial customer loyalty points
    const customerLoyalty = await tx.get<{ id: string }>(
      'SELECT id FROM loyalty_accounts WHERE user_id = ?',
      [SEED_IDS.users.customer]
    );
    if (!customerLoyalty) {
      await tx.run(
        `INSERT INTO loyalty_accounts (
          id, user_id, points_balance, lifetime_earned, lifetime_redeemed, updated_at
        ) VALUES (?, ?, 250, 250, 0, ?)`,
        [PROMO_SEED_IDS.loyalty.customerAccount, SEED_IDS.users.customer, now]
      );
      await tx.run(
        `INSERT INTO loyalty_ledger (
          id, account_id, order_id, delta_points, reason, created_at
        ) VALUES (?, ?, NULL, 250, 'Welcome loyalty bonus points', ?)`,
        [PROMO_SEED_IDS.loyalty.welcomeLedger, PROMO_SEED_IDS.loyalty.customerAccount, now]
      );
    }
  });
}
