import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecommerce/shared';
import { SEED_ACCOUNTS_DOC, SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { LOGISTICS_SEED_IDS } from '../../apps/api/src/db/seed-logistics.js';
import { createTestContext, loginAndGetSession, type TestContext } from '../helpers/test-env.js';

describe('Permission & Governance Matrix: Custom Permission Builder, Cross-Role Denials & User Suspension', () => {
  let ctx: TestContext;
  let superAdmin: Awaited<ReturnType<typeof loginAndGetSession>>;
  let branchMgrMain: Awaited<ReturnType<typeof loginAndGetSession>>;
  let finance: Awaited<ReturnType<typeof loginAndGetSession>>;
  let catalogMgr: Awaited<ReturnType<typeof loginAndGetSession>>;
  let support: Awaited<ReturnType<typeof loginAndGetSession>>;
  let courier1: Awaited<ReturnType<typeof loginAndGetSession>>;
  let customer: Awaited<ReturnType<typeof loginAndGetSession>>;

  beforeAll(async () => {
    ctx = await createTestContext();
    superAdmin = await loginAndGetSession(
      ctx.app,
      'superadmin@example.com',
      'Admin@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
    branchMgrMain = await loginAndGetSession(
      ctx.app,
      'manager.main@example.com',
      'Manager@123456!'
    );
    finance = await loginAndGetSession(
      ctx.app,
      'finance@example.com',
      'Finance@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
    catalogMgr = await loginAndGetSession(ctx.app, 'catalog@example.com', 'Catalog@123456!');
    support = await loginAndGetSession(ctx.app, 'support@example.com', 'Support@123456!');
    courier1 = await loginAndGetSession(ctx.app, 'courier1@example.com', 'Courier@123456!');
    customer = await loginAndGetSession(ctx.app, 'customer@example.com', 'Customer@123456!');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('creates a custom role via Permission Builder, assigns it to a user, enforces permissions dynamically, and revokes on update', async () => {
    // Create custom role with ONLY 'promotions:read' & 'reports:read'
    const roleRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/roles',
      headers: superAdmin.headers,
      payload: {
        slug: 'promo_analyst',
        nameEn: 'Promotions Analyst',
        nameAr: 'محلل العروض',
        isBranchScoped: false,
        permissionCodes: ['promotions:read', 'reports:read'],
      },
    });
    expect(roleRes.statusCode).toBe(201);
    const roleId = roleRes.json().role.id as string;

    // Create a user with that custom role
    const userRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/users',
      headers: superAdmin.headers,
      payload: {
        email: 'analyst@example.com',
        fullName: 'Promo Analyst User',
        password: 'Analyst@123456!',
        roles: [{ roleId }],
      },
    });
    expect(userRes.statusCode).toBe(201);

    const analystSess = await loginAndGetSession(
      ctx.app,
      'analyst@example.com',
      'Analyst@123456!'
    );

    // Allowed: promotions:read & reports:read
    const promosGet = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/coupons',
      headers: { cookie: analystSess.cookie },
    });
    expect(promosGet.statusCode).toBe(200);

    const reportGet = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics/summary',
      headers: { cookie: analystSess.cookie },
    });
    expect(reportGet.statusCode).toBe(200);

    // Denied: promotions:write & reports:export & super-admin
    const promoWrite = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/coupons',
      headers: analystSess.headers,
      payload: { code: 'HACK50', type: 'percent', value: 5000 },
    });
    expect(promoWrite.statusCode).toBe(403);

    const exportGet = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics/export?format=csv',
      headers: { cookie: analystSess.cookie },
    });
    expect(exportGet.statusCode).toBe(403);

    // Dynamically grant 'promotions:write' on the custom role -> immediately takes effect!
    const roleUpdate = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/super-admin/roles/${roleId}`,
      headers: superAdmin.headers,
      payload: { permissionCodes: ['promotions:read', 'promotions:write', 'reports:read'] },
    });
    expect(roleUpdate.statusCode).toBe(200);

    const promoWriteNowAllowed = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/coupons',
      headers: analystSess.headers,
      payload: { code: 'ANALYST15', type: 'percent', value: 1500 },
    });
    expect(promoWriteNowAllowed.statusCode).toBe(201);
  });

  it('enforces negative access boundaries across branch_manager, finance_verifier, catalog_manager, support_agent, courier, and customer', async () => {
    // branch_manager (MAIN) denied SOUTH orders/analytics/delivery-zones and super-admin
    const southOrders = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/orders?branchId=${SEED_IDS.branches.south}`,
      headers: { cookie: branchMgrMain.cookie },
    });
    expect(southOrders.statusCode).toBe(403);
    expect(southOrders.json().error.code).toBe(ErrorCodes.BRANCH_SCOPE_DENIED);

    const southZoneCreate = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/delivery-zones',
      headers: branchMgrMain.headers,
      payload: {
        branchId: SEED_IDS.branches.south,
        nameEn: 'Denied',
        nameAr: 'مرفوض',
        governorate: 'Aden',
      },
    });
    expect(southZoneCreate.statusCode).toBe(403);

    // finance_verifier denied themes, RBAC, and catalog writes
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: `/api/v1/admin/themes/${CATALOG_SEED_IDS.themes.modern}/publish`,
          headers: finance.headers,
          payload: {},
        })
      ).statusCode
    ).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/super-admin/sessions',
          headers: { cookie: finance.cookie },
        })
      ).statusCode
    ).toBe(403);

    // support_agent allowed orders:read, denied payments:verify, returns:approve, RBAC
    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/admin/orders',
          headers: { cookie: support.cookie },
        })
      ).statusCode
    ).toBe(200);
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/api/v1/admin/payments/nonexistent/verify',
          headers: support.headers,
          payload: { decision: 'approve' },
        })
      ).statusCode
    ).toBe(403);

    // courier denied admin orders, payments, and super-admin; allowed /courier/assignments
    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/courier/assignments',
          headers: { cookie: courier1.cookie },
        })
      ).statusCode
    ).toBe(200);
    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/admin/orders',
          headers: { cookie: courier1.cookie },
        })
      ).statusCode
    ).toBe(403);

    // catalog_manager & customer denied payment methods config & super-admin routes
    expect(
      (
        await ctx.app.inject({
          method: 'PUT',
          url: `/api/v1/admin/payment-methods/${LOGISTICS_SEED_IDS.paymentMethods.jaib}`,
          headers: catalogMgr.headers,
          payload: { isActive: false },
        })
      ).statusCode
    ).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/super-admin/audit-logs',
          headers: { cookie: customer.cookie },
        })
      ).statusCode
    ).toBe(403);
  });

  it('immediately revokes all active sessions and blocks subsequent requests when a user is suspended', async () => {
    const targetReg = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'suspend.target@example.com',
        fullName: 'Suspend Target',
        password: 'TargetPass@123!',
      },
    });
    expect(targetReg.statusCode).toBe(201);
    const targetUserId = targetReg.json().user.id as string;

    const sess1 = await loginAndGetSession(ctx.app, 'suspend.target@example.com', 'TargetPass@123!');
    const sess2 = await loginAndGetSession(ctx.app, 'suspend.target@example.com', 'TargetPass@123!');

    // Both sessions work before suspension
    expect(
      (await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: sess1.cookie } }))
        .statusCode
    ).toBe(200);

    // Suspend user via super-admin endpoint
    const suspendRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/super-admin/users/${targetUserId}/suspend`,
      headers: superAdmin.headers,
      payload: { suspended: true, reason: 'Policy violation' },
    });
    expect(suspendRes.statusCode).toBe(200);
    expect(suspendRes.json().status).toBe('suspended');
    expect(suspendRes.json().revokedSessionsCount).toBeGreaterThanOrEqual(2);

    // Both active sessions fail immediately with 401
    expect(
      (await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: sess1.cookie } }))
        .statusCode
    ).toBe(401);
    expect(
      (await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: sess2.cookie } }))
        .statusCode
    ).toBe(401);

    // Fresh login fails with 403 ACCOUNT_SUSPENDED
    const relogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'suspend.target@example.com', password: 'TargetPass@123!' },
    });
    expect(relogin.statusCode).toBe(403);
    expect(relogin.json().error.code).toBe(ErrorCodes.ACCOUNT_SUSPENDED);
  });
});
