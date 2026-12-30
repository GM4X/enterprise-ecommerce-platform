import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError, ErrorCodes, addMinutesIso, nowIso } from '@ecommerce/shared';
import { SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import {
  commitReservation,
  releaseReservation,
  reserveInventory,
} from '../../apps/api/src/services/inventory.js';
import { createTestContext, type TestContext } from '../helpers/test-env.js';

async function insertStubOrder(
  ctx: TestContext,
  branchId: string,
  index: number
): Promise<string> {
  const orderId = crypto.randomUUID();
  const now = nowIso();
  await ctx.db.run(
    `INSERT INTO orders (
      id, order_number, tracking_token, user_id, branch_id, fulfillment_type,
      order_status, payment_status, delivery_status, currency,
      subtotal_minor, discount_minor, delivery_fee_minor, tax_minor, loyalty_discount_minor, total_minor,
      shipping_address_json, is_urgent, placed_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'delivery', 'pending_confirmation', 'cod_pending', 'unassigned', 'USD',
              10000, 0, 0, 0, 0, 10000, '{}', 0, ?, ?)`,
    [
      orderId,
      `ORD-RACE-${index}-${orderId.slice(0, 8)}`,
      crypto.randomBytes(16).toString('hex'),
      SEED_IDS.users.customer,
      branchId,
      now,
      now,
    ]
  );
  return orderId;
}

describe('Concurrency: Transactional Inventory Reservation Race (No Overselling)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('allows exactly 1 winner out of N=25 concurrent reserveInventory calls when stock_qty = 1', async () => {
    const branchId = SEED_IDS.branches.main;
    const variantId = CATALOG_SEED_IDS.variants.proPhone256Gold; // seeded with stock_qty = 1 on MAIN

    const initialInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(initialInv?.stock_qty).toBe(1);
    expect(initialInv?.reserved_qty).toBe(0);

    const N = 25;
    const orderIds = await Promise.all(
      Array.from({ length: N }, (_, i) => insertStubOrder(ctx, branchId, i))
    );
    const expiresAt = addMinutesIso(30);

    const results = await Promise.allSettled(
      orderIds.map((orderId) =>
        reserveInventory(ctx.db, {
          orderId,
          expiresAt,
          items: [{ branchId, variantId, qty: 1 }],
        })
      )
    );

    const winners = results.filter((r) => r.status === 'fulfilled');
    const losers = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(N - 1);

    for (const loser of losers) {
      expect(loser.reason).toBeInstanceOf(AppError);
      expect((loser.reason as AppError).statusCode).toBe(409);
      expect((loser.reason as AppError).code).toBe(ErrorCodes.INSUFFICIENT_STOCK);
    }

    const finalInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(finalInv?.stock_qty).toBe(0);
    expect(finalInv?.reserved_qty).toBe(1);

    // Verify commitReservation idempotency
    const winningOrderId = (winners[0] as PromiseFulfilledResult<Array<{ orderId: string }>>)
      .value[0]!.orderId;
    expect(await commitReservation(ctx.db, winningOrderId)).toBe(1);
    expect(await commitReservation(ctx.db, winningOrderId)).toBe(0);

    const afterCommitInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(afterCommitInv?.stock_qty).toBe(0);
    expect(afterCommitInv?.reserved_qty).toBe(0);
  });

  it('allows exactly 3 winners out of N=25 concurrent reserveInventory calls when stock_qty = 3, and releaseReservation is idempotent', async () => {
    const branchId = SEED_IDS.branches.main;
    const variantId = CATALOG_SEED_IDS.variants.espressoObsidian; // seeded with stock_qty = 3 on MAIN

    const initialInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(initialInv?.stock_qty).toBe(3);
    expect(initialInv?.reserved_qty).toBe(0);

    const N = 25;
    const orderIds = await Promise.all(
      Array.from({ length: N }, (_, i) => insertStubOrder(ctx, branchId, 100 + i))
    );
    const expiresAt = addMinutesIso(30);

    const results = await Promise.allSettled(
      orderIds.map((orderId) =>
        reserveInventory(ctx.db, {
          orderId,
          expiresAt,
          items: [{ branchId, variantId, qty: 1 }],
        })
      )
    );

    const winners = results.filter((r) => r.status === 'fulfilled') as Array<
      PromiseFulfilledResult<Array<{ orderId: string }>>
    >;
    const losers = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    expect(winners).toHaveLength(3);
    expect(losers).toHaveLength(N - 3);
    for (const loser of losers) {
      expect((loser.reason as AppError).statusCode).toBe(409);
      expect((loser.reason as AppError).code).toBe(ErrorCodes.INSUFFICIENT_STOCK);
    }

    const midInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(midInv?.stock_qty).toBe(0);
    expect(midInv?.reserved_qty).toBe(3);

    // Release one winning reservation twice -> idempotent restore of 1 unit
    const releasedOrderId = winners[0]!.value[0]!.orderId;
    expect(await releaseReservation(ctx.db, releasedOrderId, 'released')).toBe(1);
    expect(await releaseReservation(ctx.db, releasedOrderId, 'released')).toBe(0);

    const afterReleaseInv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(afterReleaseInv?.stock_qty).toBe(1);
    expect(afterReleaseInv?.reserved_qty).toBe(2);
  });
});
