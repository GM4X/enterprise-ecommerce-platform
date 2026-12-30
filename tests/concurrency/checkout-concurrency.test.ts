import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecommerce/shared';
import { SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { createTestContext, type TestContext } from '../helpers/test-env.js';

describe('Concurrency: HTTP-Level Checkout Place-Order Inventory Race', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('prevents overselling under N=25 simultaneous HTTP POST /api/v1/checkout/place-order calls for stock_qty = 1', async () => {
    const branchId = SEED_IDS.branches.main;
    const variantId = CATALOG_SEED_IDS.variants.proPhone256Gold; // seeded with stock_qty = 1 on MAIN

    const initialInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(initialInv?.stock_qty).toBe(1);

    const N = 25;
    const responses = await Promise.all(
      Array.from({ length: N }, (_, idx) =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/checkout/place-order',
          payload: {
            branchId,
            fulfillmentType: 'branch_pickup',
            paymentMethodCode: 'cod',
            guestName: `Race Buyer ${idx}`,
            guestPhone: `+96777010${String(idx).padStart(4, '0')}`,
            items: [{ variantId, qty: 1 }],
          },
        })
      )
    );

    const winners = responses.filter((r) => r.statusCode === 201);
    const losers = responses.filter((r) => r.statusCode === 409);

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(N - 1);
    for (const loser of losers) {
      expect(loser.json().error.code).toBe(ErrorCodes.INSUFFICIENT_STOCK);
    }

    const finalInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(finalInv?.stock_qty).toBe(0);
    expect(finalInv?.reserved_qty).toBe(1);
  });

  it('allows exactly 3 winners out of N=25 simultaneous HTTP POST /api/v1/checkout/place-order calls for stock_qty = 3', async () => {
    const branchId = SEED_IDS.branches.main;
    const variantId = CATALOG_SEED_IDS.variants.espressoObsidian; // seeded with stock_qty = 3 on MAIN

    const initialInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(initialInv?.stock_qty).toBe(3);

    const N = 25;
    const responses = await Promise.all(
      Array.from({ length: N }, (_, idx) =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/checkout/place-order',
          payload: {
            branchId,
            fulfillmentType: 'delivery',
            paymentMethodCode: 'cod',
            guestName: `Espresso Racer ${idx}`,
            guestPhone: `+96777020${String(idx).padStart(4, '0')}`,
            address: {
              governorate: 'Sanaa',
              district: 'Al-Sabeen',
              area: 'Hadda',
              street: `Race St ${idx}`,
            },
            items: [{ variantId, qty: 1 }],
          },
        })
      )
    );

    const winners = responses.filter((r) => r.statusCode === 201);
    const losers = responses.filter((r) => r.statusCode === 409);

    expect(winners).toHaveLength(3);
    expect(losers).toHaveLength(N - 3);
    for (const loser of losers) {
      expect(loser.json().error.code).toBe(ErrorCodes.INSUFFICIENT_STOCK);
    }

    const finalInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(finalInv?.stock_qty).toBe(0);
    expect(finalInv?.reserved_qty).toBe(3);
  });
});
