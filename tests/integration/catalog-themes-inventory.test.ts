import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecommerce/shared';
import { SEED_ACCOUNTS_DOC, SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { DEFAULT_THEME_TOKENS } from '../../apps/api/src/services/theme.js';
import { createTestContext, loginAndGetSession, type TestContext } from '../helpers/test-env.js';

describe('Integration: Business Setup, Branches, Themes (Draft/Preview/Publish/Rollback) & Multi-Branch Catalog', () => {
  let ctx: TestContext;
  let ownerSession: Awaited<ReturnType<typeof loginAndGetSession>>;

  beforeAll(async () => {
    ctx = await createTestContext();
    ownerSession = await loginAndGetSession(
      ctx.app,
      'owner@example.com',
      'Owner@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('updates business profile, manages branches CRUD, and records immutable audit logs', async () => {
    const profileRes = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/business-profile',
      headers: ownerSession.headers,
      payload: {
        nameEn: 'Al-Noor Flagship Commerce',
        nameAr: 'النور للتجارة المتكاملة',
        taxRateBps: 750,
        loyaltyEnabled: true,
        policies: {
          terms_en: 'Updated terms v2',
          terms_ar: 'الشروط المحدثة v2',
        },
      },
    });
    expect(profileRes.statusCode).toBe(200);
    expect(profileRes.json().businessProfile.nameEn).toBe('Al-Noor Flagship Commerce');
    expect(profileRes.json().businessProfile.taxRateBps).toBe(750);

    // Verify audit log recorded business_profile.update
    const profileAudit = await ctx.db.get<{ action: string; after_json: string }>(
      `SELECT action, after_json FROM audit_logs
       WHERE resource_type = 'business_profile' AND action = 'business_profile.update'
       ORDER BY id DESC LIMIT 1`
    );
    expect(profileAudit).toBeDefined();
    expect(JSON.parse(profileAudit!.after_json).taxRateBps).toBe(750);

    // Create branch
    const createBranchRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/branches',
      headers: ownerSession.headers,
      payload: {
        code: 'taiz1',
        nameEn: 'Taiz City Branch',
        nameAr: 'فرع تعز',
        governorate: 'Taiz',
        district: 'Al-Qahirah',
        addressEn: 'Jamal St 22',
        addressAr: 'شارع جمال 22',
        phone: '+967770000199',
        latitude: 13.5779,
        longitude: 44.017,
      },
    });
    expect(createBranchRes.statusCode).toBe(201);
    const createdBranch = createBranchRes.json().branch as { id: string; code: string };
    expect(createdBranch.code).toBe('TAIZ1');

    // Visible on public storefront branches
    const publicBranches = await ctx.app.inject({ method: 'GET', url: '/api/v1/branches' });
    expect(publicBranches.statusCode).toBe(200);
    expect(publicBranches.json().branches.some((b: { id: string }) => b.id === createdBranch.id)).toBe(
      true
    );

    // Update branch
    const updateBranchRes = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/admin/branches/${createdBranch.id}`,
      headers: ownerSession.headers,
      payload: { nameEn: 'Taiz Central Hub', pickupEnabled: false },
    });
    expect(updateBranchRes.statusCode).toBe(200);
    expect(updateBranchRes.json().branch.nameEn).toBe('Taiz Central Hub');
    expect(updateBranchRes.json().branch.pickupEnabled).toBe(false);

    // Delete branch
    const deleteBranchRes = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/branches/${createdBranch.id}`,
      headers: ownerSession.headers,
    });
    expect(deleteBranchRes.statusCode).toBe(200);

    const branchAuditCount = await ctx.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM audit_logs
       WHERE resource_type = 'branch' AND resource_id = ?`,
      [createdBranch.id]
    );
    expect(branchAuditCount!.cnt).toBe(3); // create, update, delete
  });

  it('isolates theme drafts from live storefront, enforces preview authorization, publishes, and rolls back to v1', async () => {
    const modernId = CATALOG_SEED_IDS.themes.modern;

    // 1. Capture current live theme
    const liveBefore = await ctx.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
    expect(liveBefore.statusCode).toBe(200);
    const beforeTheme = liveBefore.json().theme;
    expect(beforeTheme.code).toBe('modern');
    expect(beforeTheme.tokens.colors.primary).toBe('#0f766e');
    expect(beforeTheme.mode).toBe('light');
    expect(beforeTheme.isPreview).toBe(false);

    // 2. Edit draft on live theme -> live storefront MUST remain unchanged
    const draftTokens = {
      ...DEFAULT_THEME_TOKENS,
      colors: {
        ...DEFAULT_THEME_TOKENS.colors,
        primary: '#e11d48',
        accent: '#7c3aed',
      },
      buttonStyle: 'pill' as const,
    };
    const draftUpdate = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/admin/themes/${modernId}`,
      headers: ownerSession.headers,
      payload: {
        draftMode: 'dark',
        draftTokens,
      },
    });
    expect(draftUpdate.statusCode).toBe(200);
    expect(draftUpdate.json().theme.draftTokens.colors.primary).toBe('#e11d48');
    expect(draftUpdate.json().theme.publishedTokens.colors.primary).toBe('#0f766e');

    const liveWhileDraftEdited = await ctx.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
    expect(liveWhileDraftEdited.statusCode).toBe(200);
    expect(liveWhileDraftEdited.json().theme.tokens.colors.primary).toBe('#0f766e');
    expect(liveWhileDraftEdited.json().theme.mode).toBe('light');

    // 3. Unauthorized previewThemeId fails with 403
    const unauthPreview = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bootstrap?previewThemeId=${modernId}`,
    });
    expect(unauthPreview.statusCode).toBe(403);
    expect(unauthPreview.json().error.code).toBe(ErrorCodes.FORBIDDEN);

    const customerSession = await loginAndGetSession(
      ctx.app,
      'customer@example.com',
      'Customer@123456!'
    );
    const custPreview = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bootstrap?previewThemeId=${modernId}`,
      headers: { cookie: customerSession.cookie },
    });
    expect(custPreview.statusCode).toBe(403);

    // Tampered previewToken fails with 403
    const badTokenPreview = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bootstrap?previewThemeId=${modernId}&previewToken=tampered.signature`,
    });
    expect(badTokenPreview.statusCode).toBe(403);

    // 4. Authorized staff preview AND signed previewToken both return draft
    const staffPreview = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bootstrap?previewThemeId=${modernId}`,
      headers: { cookie: ownerSession.cookie },
    });
    expect(staffPreview.statusCode).toBe(200);
    expect(staffPreview.json().theme.isPreview).toBe(true);
    expect(staffPreview.json().theme.mode).toBe('dark');
    expect(staffPreview.json().theme.tokens.colors.primary).toBe('#e11d48');

    const tokenRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/themes/${modernId}/preview-token`,
      headers: ownerSession.headers,
    });
    expect(tokenRes.statusCode).toBe(200);
    const { previewToken } = tokenRes.json() as { previewToken: string };

    const signedPreview = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bootstrap?previewThemeId=${modernId}&previewToken=${encodeURIComponent(previewToken)}`,
    });
    expect(signedPreview.statusCode).toBe(200);
    expect(signedPreview.json().theme.isPreview).toBe(true);
    expect(signedPreview.json().theme.tokens.colors.primary).toBe('#e11d48');

    // 5. Publish draft -> live storefront updates
    const publishRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/themes/${modernId}/publish`,
      headers: ownerSession.headers,
      payload: { note: 'Holiday crimson dark release' },
    });
    expect(publishRes.statusCode).toBe(200);

    const liveAfterPublish = await ctx.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
    expect(liveAfterPublish.statusCode).toBe(200);
    expect(liveAfterPublish.json().theme.isPreview).toBe(false);
    expect(liveAfterPublish.json().theme.mode).toBe('dark');
    expect(liveAfterPublish.json().theme.tokens.colors.primary).toBe('#e11d48');

    // 6. Rollback to seeded v1 snapshot -> live storefront restores v1
    const rollbackRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/themes/${modernId}/rollback`,
      headers: ownerSession.headers,
      payload: {
        version_id: CATALOG_SEED_IDS.themeVersions.modernV1,
        note: 'Revert to v1 baseline',
      },
    });
    expect(rollbackRes.statusCode).toBe(200);

    const liveAfterRollback = await ctx.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
    expect(liveAfterRollback.statusCode).toBe(200);
    expect(liveAfterRollback.json().theme.mode).toBe('light');
    expect(liveAfterRollback.json().theme.tokens.colors.primary).toBe('#0d9488');
  });

  it('supports multi-level category trees, independent variant pricing/stock, and SKU/barcode search', async () => {
    // 1. Multi-level category tree
    const catRes = await ctx.app.inject({ method: 'GET', url: '/api/v1/categories' });
    expect(catRes.statusCode).toBe(200);
    const tree = catRes.json().tree as Array<{ slug: string; children: Array<{ slug: string }> }>;
    const electronics = tree.find((c) => c.slug === 'electronics');
    expect(electronics).toBeDefined();
    expect(electronics!.children.map((c) => c.slug)).toEqual(
      expect.arrayContaining(['smartphones', 'audio'])
    );

    // Filtering by parent category slug returns descendant category products
    const elecProducts = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/products?categorySlug=electronics',
    });
    expect(elecProducts.statusCode).toBe(200);
    const elecSlugs = elecProducts.json().items.map((p: { slug: string }) => p.slug);
    expect(elecSlugs).toContain('alnoor-pro-x1-smartphone');
    expect(elecSlugs).toContain('meridian-anc-studio-headphones');

    // 2. Search by variant SKU & exact barcode
    const skuSearch = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/products?q=PRO-X1-256-GLD',
    });
    expect(skuSearch.statusCode).toBe(200);
    expect(skuSearch.json().items).toHaveLength(1);
    expect(skuSearch.json().items[0].slug).toBe('alnoor-pro-x1-smartphone');

    const barcodeSearch = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/products?q=6291000002025',
    });
    expect(barcodeSearch.statusCode).toBe(200);
    expect(barcodeSearch.json().items).toHaveLength(1);
    expect(barcodeSearch.json().items[0].slug).toBe('meridian-anc-studio-headphones');

    // 3. Create new product with two independent variants & branch-specific inventory
    const prodRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/products',
      headers: ownerSession.headers,
      payload: {
        categoryId: CATALOG_SEED_IDS.categories.audio,
        slug: 'studio-condenser-mic',
        nameEn: 'Studio Condenser USB Mic',
        nameAr: 'مايكروفون استوديو احترافي',
        brand: 'Meridian Audio',
        baseSku: 'MER-MIC',
        status: 'active',
        isFeatured: true,
        weightGrams: 450,
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const productId = prodRes.json().product.id as string;

    const v1Res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/variants',
      headers: ownerSession.headers,
      payload: {
        productId,
        sku: 'MER-MIC-BLK',
        barcode: '6291000099001',
        titleEn: 'Matte Black',
        titleAr: 'أسود مطفي',
        priceMinor: 9900,
        weightGrams: 450,
      },
    });
    expect(v1Res.statusCode).toBe(201);
    const v1Id = v1Res.json().variant.id as string;

    const v2Res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/variants',
      headers: ownerSession.headers,
      payload: {
        productId,
        sku: 'MER-MIC-PRO',
        barcode: '6291000099002',
        titleEn: 'Pro Bundle + Shockmount',
        titleAr: 'حزمة احترافية مع حامل',
        priceMinor: 14900,
        weightGrams: 820,
      },
    });
    expect(v2Res.statusCode).toBe(201);
    const v2Id = v2Res.json().variant.id as string;

    // Independent stock per branch
    await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/inventory',
      headers: ownerSession.headers,
      payload: { branchId: SEED_IDS.branches.main, variantId: v1Id, stockQty: 14 },
    });
    await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/inventory',
      headers: ownerSession.headers,
      payload: { branchId: SEED_IDS.branches.south, variantId: v2Id, stockQty: 6 },
    });

    const detailMain = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/products/studio-condenser-mic?branchId=${SEED_IDS.branches.main}`,
    });
    expect(detailMain.statusCode).toBe(200);
    const detailProd = detailMain.json().product;
    expect(detailProd.minPriceMinor).toBe(9900);
    expect(detailProd.maxPriceMinor).toBe(14900);

    const var1 = detailProd.variants.find((v: { id: string }) => v.id === v1Id);
    const var2 = detailProd.variants.find((v: { id: string }) => v.id === v2Id);
    expect(var1.weightGrams).toBe(450);
    expect(var2.weightGrams).toBe(820);
    expect(var1.branchStock).toHaveLength(1);
    expect(var1.branchStock[0].stockQty).toBe(14);
    expect(var2.branchStock).toHaveLength(0);

    // Search by new variant barcode
    const newBarcodeSearch = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/products?q=6291000099002',
    });
    expect(newBarcodeSearch.statusCode).toBe(200);
    expect(newBarcodeSearch.json().items[0].slug).toBe('studio-condenser-mic');
  });
});
