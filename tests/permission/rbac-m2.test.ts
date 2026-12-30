import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecommerce/shared';
import { SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { createTestContext, loginAndGetSession, type TestContext } from '../helpers/test-env.js';

describe('Permission & Branch Scope: M2 RBAC Matrix', () => {
  let ctx: TestContext;
  let mainManager: Awaited<ReturnType<typeof loginAndGetSession>>;
  let catalogMgr: Awaited<ReturnType<typeof loginAndGetSession>>;
  let customer: Awaited<ReturnType<typeof loginAndGetSession>>;

  beforeAll(async () => {
    ctx = await createTestContext();
    mainManager = await loginAndGetSession(ctx.app, 'manager.main@example.com', 'Manager@123456!');
    catalogMgr = await loginAndGetSession(ctx.app, 'catalog@example.com', 'Catalog@123456!');
    customer = await loginAndGetSession(ctx.app, 'customer@example.com', 'Customer@123456!');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('enforces branch isolation for branch_manager (MAIN allowed on MAIN, 403 BRANCH_SCOPE_DENIED on SOUTH)', async () => {
    const readMain = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/inventory?branchId=${SEED_IDS.branches.main}`,
      headers: { cookie: mainManager.cookie },
    });
    expect(readMain.statusCode).toBe(200);

    const adjustMain = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/inventory',
      headers: mainManager.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        variantId: CATALOG_SEED_IDS.variants.smartWatch41mm,
        deltaQty: 2,
      },
    });
    expect(adjustMain.statusCode).toBe(200);
    expect(adjustMain.json().item.stockQty).toBe(32);

    // Cross-branch read & write denied with 403 BRANCH_SCOPE_DENIED
    const readSouth = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/inventory?branchId=${SEED_IDS.branches.south}`,
      headers: { cookie: mainManager.cookie },
    });
    expect(readSouth.statusCode).toBe(403);
    expect(readSouth.json().error.code).toBe(ErrorCodes.BRANCH_SCOPE_DENIED);

    const adjustSouth = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/inventory',
      headers: mainManager.headers,
      payload: {
        branchId: SEED_IDS.branches.south,
        variantId: CATALOG_SEED_IDS.variants.smartWatch41mm,
        deltaQty: 5,
      },
    });
    expect(adjustSouth.statusCode).toBe(403);
    expect(adjustSouth.json().error.code).toBe(ErrorCodes.BRANCH_SCOPE_DENIED);

    // Denied business profile & theme publish
    const bp = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/business-profile',
      headers: mainManager.headers,
      payload: { nameEn: 'Hack' },
    });
    expect(bp.statusCode).toBe(403);
    expect(bp.json().error.code).toBe(ErrorCodes.FORBIDDEN);

    const pub = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/themes/${CATALOG_SEED_IDS.themes.modern}/publish`,
      headers: mainManager.headers,
      payload: {},
    });
    expect(pub.statusCode).toBe(403);
    expect(pub.json().error.code).toBe(ErrorCodes.FORBIDDEN);
  });

  it('allows catalog_manager catalog/banner writes while denying business profile, branches, inventory adjustment, and theme publish', async () => {
    const catRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/categories',
      headers: catalogMgr.headers,
      payload: {
        slug: 'wearables-rbac-test',
        nameEn: 'Wearables Test',
        nameAr: 'أجهزة قابلة للارتداء',
      },
    });
    expect(catRes.statusCode).toBe(201);

    const prodRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/products',
      headers: catalogMgr.headers,
      payload: {
        categoryId: catRes.json().category.id,
        slug: 'rbac-smart-ring',
        nameEn: 'Smart Ring',
        nameAr: 'خاتم ذكي',
        baseSku: 'RING-01',
        status: 'active',
      },
    });
    expect(prodRes.statusCode).toBe(201);

    const bannerRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/banners',
      headers: catalogMgr.headers,
      payload: {
        titleEn: 'Catalog Banner',
        titleAr: 'بانر الكتالوج',
        placement: 'promo_strip',
      },
    });
    expect(bannerRes.statusCode).toBe(201);

    // Can read inventory, cannot adjust
    const invRead = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/inventory',
      headers: { cookie: catalogMgr.cookie },
    });
    expect(invRead.statusCode).toBe(200);

    const invAdjust = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/inventory',
      headers: catalogMgr.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        variantId: CATALOG_SEED_IDS.variants.smartWatch41mm,
        stockQty: 99,
      },
    });
    expect(invAdjust.statusCode).toBe(403);
    expect(invAdjust.json().error.code).toBe(ErrorCodes.FORBIDDEN);

    // Denied business profile, branches, and theme publish
    const bp = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/business-profile',
      headers: catalogMgr.headers,
      payload: { nameEn: 'Unauthorized' },
    });
    expect(bp.statusCode).toBe(403);

    const branchPost = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/branches',
      headers: catalogMgr.headers,
      payload: {
        code: 'NOPE',
        nameEn: 'No',
        nameAr: 'لا',
        governorate: 'Sanaa',
        district: 'Hadda',
        addressEn: 'St',
        addressAr: 'ش',
      },
    });
    expect(branchPost.statusCode).toBe(403);

    const themePub = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/themes/${CATALOG_SEED_IDS.themes.modern}/publish`,
      headers: catalogMgr.headers,
      payload: {},
    });
    expect(themePub.statusCode).toBe(403);
  });

  it('denies customer role across all M2 /api/v1/admin/* endpoints with 403 FORBIDDEN', async () => {
    const cases: Array<{ method: 'GET' | 'POST' | 'PUT'; url: string; payload?: unknown }> = [
      { method: 'GET', url: '/api/v1/admin/business-profile' },
      { method: 'PUT', url: '/api/v1/admin/business-profile', payload: { nameEn: 'X' } },
      { method: 'GET', url: '/api/v1/admin/branches' },
      { method: 'GET', url: '/api/v1/admin/themes' },
      {
        method: 'POST',
        url: `/api/v1/admin/themes/${CATALOG_SEED_IDS.themes.modern}/publish`,
        payload: {},
      },
      { method: 'GET', url: '/api/v1/admin/categories' },
      { method: 'GET', url: '/api/v1/admin/products' },
      { method: 'GET', url: '/api/v1/admin/inventory' },
      {
        method: 'PUT',
        url: '/api/v1/admin/inventory',
        payload: {
          branchId: SEED_IDS.branches.main,
          variantId: CATALOG_SEED_IDS.variants.smartWatch41mm,
          stockQty: 1,
        },
      },
    ];

    for (const c of cases) {
      const res = await ctx.app.inject({
        method: c.method,
        url: c.url,
        headers: c.method === 'GET' ? { cookie: customer.cookie } : customer.headers,
        payload: c.payload as Record<string, unknown> | undefined,
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe(ErrorCodes.FORBIDDEN);
    }
  });
});
