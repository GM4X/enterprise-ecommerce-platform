import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { createTestContext, type TestContext } from '../helpers/test-env.js';

function computePercentile(sortedMs: number[], pct: number): number {
  if (sortedMs.length === 0) return 0;
  const idx = Math.min(sortedMs.length - 1, Math.ceil((pct / 100) * sortedMs.length) - 1);
  return Math.round(sortedMs[idx]! * 100) / 100;
}

async function runConcurrentLoad(
  totalRequests: number,
  concurrency: number,
  fn: (index: number) => Promise<{ statusCode: number }>
) {
  const latencies: number[] = [];
  const statusCounts = new Map<number, number>();
  let cursor = 0;

  const tStart = performance.now();

  const workers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= totalRequests) break;
      const s = performance.now();
      const res = await fn(idx);
      const elapsed = performance.now() - s;
      latencies.push(elapsed);
      statusCounts.set(res.statusCode, (statusCounts.get(res.statusCode) ?? 0) + 1);
    }
  });

  await Promise.all(workers);
  const totalElapsedMs = performance.now() - tStart;
  const sorted = [...latencies].sort((a, b) => a - b);

  return {
    totalRequests,
    totalElapsedMs: Math.round(totalElapsedMs),
    rps: Math.round((totalRequests / (totalElapsedMs / 1000)) * 10) / 10,
    p50Ms: computePercentile(sorted, 50),
    p95Ms: computePercentile(sorted, 95),
    p99Ms: computePercentile(sorted, 99),
    statusCounts: Object.fromEntries(statusCounts.entries()),
  };
}

describe('Performance: Concurrent Catalog Search, Checkout Quote & Order Placement Benchmark', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
    // Ensure plenty of stock for throughput test on smartWatch41mm
    await ctx.db.run(
      'UPDATE branch_inventory SET stock_qty = 500 WHERE branch_id = ? AND variant_id = ?',
      [SEED_IDS.branches.main, CATALOG_SEED_IDS.variants.smartWatch41mm]
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('sustains concurrent catalog search (120 reqs @ 20 concurrency) with zero 5xx and low p95', async () => {
    const metrics = await runConcurrentLoad(120, 20, () =>
      ctx.app.inject({
        method: 'GET',
        url: '/api/v1/products?q=PRO-X1',
      })
    );

    console.info('[PERF] Catalog Search:', JSON.stringify(metrics));
    expect(metrics.statusCounts[200]).toBe(120);
    expect(metrics.p95Ms).toBeLessThan(500);
  });

  it('sustains concurrent checkout pricing quotes (80 reqs @ 16 concurrency) with zero 5xx and low p95', async () => {
    const metrics = await runConcurrentLoad(80, 16, () =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/checkout/quote',
        payload: {
          branchId: SEED_IDS.branches.main,
          fulfillmentType: 'delivery',
          address: {
            governorate: 'Sanaa',
            district: 'Al-Sabeen',
            area: 'Hadda',
            street: 'Main St',
          },
          items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
        },
      })
    );

    console.info('[PERF] Checkout Quote:', JSON.stringify(metrics));
    expect(metrics.statusCounts[200]).toBe(80);
    expect(metrics.p95Ms).toBeLessThan(500);
  });

  it('sustains concurrent transactional order placement (40 reqs @ 10 concurrency) with zero 5xx and exact stock deduction', async () => {
    const metrics = await runConcurrentLoad(40, 10, (idx) =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/checkout/place-order',
        payload: {
          branchId: SEED_IDS.branches.main,
          fulfillmentType: 'branch_pickup',
          paymentMethodCode: 'cod',
          guestName: `Perf User ${idx}`,
          guestPhone: `+96777999${String(idx).padStart(4, '0')}`,
          items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
        },
      })
    );

    console.info('[PERF] Place Order:', JSON.stringify(metrics));
    expect(metrics.statusCounts[201]).toBe(40);
    expect(metrics.p95Ms).toBeLessThan(1500);

    const inv = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [SEED_IDS.branches.main, CATALOG_SEED_IDS.variants.smartWatch41mm]
    );
    expect(inv!.stock_qty).toBe(460);
    expect(inv!.reserved_qty).toBe(40);
  });
});
