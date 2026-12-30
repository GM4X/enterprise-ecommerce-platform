import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecommerce/shared';
import { SEED_ACCOUNTS_DOC, SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { LOGISTICS_SEED_IDS } from '../../apps/api/src/db/seed-logistics.js';
import { OMS_SEED_IDS } from '../../apps/api/src/db/seed-oms.js';
import { computeHmacSha256Hex } from '../../apps/api/src/integrations/payments/webhook-adapter.js';
import { calculateOrderPricingQuote } from '../../apps/api/src/services/delivery-pricing.js';
import { createTestContext, loginAndGetSession, type TestContext } from '../helpers/test-env.js';

const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02]);

function buildMultipartReceipt(params: {
  txRef: string;
  payerAccount: string;
  payerName: string;
}) {
  const boundary = '----Gate2RegressionBoundary123';
  const parts: Buffer[] = [];
  const addField = (k: string, v: string) => {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
        'utf8'
      )
    );
  };
  addField('transaction_reference', params.txRef);
  addField('payer_account', params.payerAccount);
  addField('payer_name', params.payerName);
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="slip.png"\r\nContent-Type: image/png\r\n\r\n`,
      'utf8'
    )
  );
  parts.push(VALID_PNG);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return {
    payload: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('Gate 2 Regressions: COD Settlement, Expiry/Cancel Guards, Promos, Partial Returns, Branch-Scoped Finance/Delivery, Webhook Replay, Impersonation Stop & Notifications', () => {
  let ctx: TestContext;
  let superAdmin: Awaited<ReturnType<typeof loginAndGetSession>>;
  let owner: Awaited<ReturnType<typeof loginAndGetSession>>;
  let finance: Awaited<ReturnType<typeof loginAndGetSession>>;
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
    owner = await loginAndGetSession(
      ctx.app,
      'owner@example.com',
      'Owner@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
    finance = await loginAndGetSession(
      ctx.app,
      'finance@example.com',
      'Finance@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
    courier1 = await loginAndGetSession(ctx.app, 'courier1@example.com', 'Courier@123456!');
    customer = await loginAndGetSession(ctx.app, 'customer@example.com', 'Customer@123456!');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('settles cod_collected -> paid via /admin/payments/:txId/verify and includes it in netRevenueMinor', async () => {
    const orderRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'delivery',
        paymentMethodCode: 'cod',
        address: { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', street: 'Cod St' },
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const order = orderRes.json().order;
    const txId = orderRes.json().paymentTransaction.id as string;

    // Advance OMS to ready_for_dispatch, assign courier1, accept, transit, and submit POD
    for (const toStatus of ['confirmed', 'preparing', 'ready_for_dispatch'] as const) {
      const st = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/admin/orders/${order.id}/status`,
        headers: owner.headers,
        payload: { toStatus },
      });
      expect(st.statusCode).toBe(200);
    }

    const assignRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/orders/${order.id}/assign-courier`,
      headers: owner.headers,
      payload: { courierId: OMS_SEED_IDS.couriers.courier1 },
    });
    expect(assignRes.statusCode).toBe(201);
    const assignmentId = assignRes.json().assignment.assignmentId as string;
    const podOtp = assignRes.json().assignment.podOtp as string;

    const acceptRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/courier/assignments/${assignmentId}/accept`,
      headers: courier1.headers,
      payload: {},
    });
    expect(acceptRes.statusCode).toBe(200);

    for (const status of ['picked_up', 'in_transit', 'arrived'] as const) {
      const advRes = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/courier/assignments/${assignmentId}/status`,
        headers: courier1.headers,
        payload: { status },
      });
      expect(advRes.statusCode).toBe(200);
    }

    const podRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/courier/assignments/${assignmentId}/pod`,
      headers: courier1.headers,
      payload: { podType: 'otp', otp: podOtp, codCollectedMinor: order.totalMinor },
    });
    expect(podRes.statusCode).toBe(200);

    // Verify COD settlement
    const verifyCod = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId}/verify`,
      headers: finance.headers,
      payload: { decision: 'approve', note: 'Cash deposited by courier' },
    });
    expect(verifyCod.statusCode).toBe(200);
    expect(verifyCod.json().transaction.status).toBe('paid');

    const analytics = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/analytics/summary?branchId=${SEED_IDS.branches.main}`,
      headers: { cookie: owner.cookie },
    });
    expect(analytics.statusCode).toBe(200);
    expect(analytics.json().summary.kpis.netRevenueMinor).toBe(order.totalMinor);
  });

  it('rejects receipt upload & verification with 410 PAYMENT_EXPIRED on expired reservation and 409 on cancelled order', async () => {
    // 1. Expired inventory reservation (even with 24h payment window intact) rejects receipt upload with 410
    const ordA = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const orderA = ordA.json().order;
    const txAId = ordA.json().paymentTransaction.id as string;

    await ctx.db.run('UPDATE inventory_reservations SET expires_at = ? WHERE order_id = ?', [
      new Date(Date.now() - 60_000).toISOString(),
      orderA.id,
    ]);

    const formA = buildMultipartReceipt({
      txRef: 'EXP-RES-1',
      payerAccount: '777',
      payerName: 'Cust',
    });
    const upA = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txAId}/receipt`,
      headers: { ...customer.headers, 'content-type': formA.contentType },
      payload: formA.payload,
    });
    expect(upA.statusCode).toBe(410);
    expect(upA.json().error.code).toBe(ErrorCodes.PAYMENT_EXPIRED);

    // 2. Expired inventory reservation rejects finance verify with 410
    const ordB = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const orderB = ordB.json().order;
    const txBId = ordB.json().paymentTransaction.id as string;
    const formB = buildMultipartReceipt({
      txRef: 'EXP-RES-2',
      payerAccount: '777',
      payerName: 'Cust',
    });
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: `/api/v1/payments/${txBId}/receipt`,
          headers: { ...customer.headers, 'content-type': formB.contentType },
          payload: formB.payload,
        })
      ).statusCode
    ).toBe(200);

    await ctx.db.run('UPDATE inventory_reservations SET expires_at = ? WHERE order_id = ?', [
      new Date(Date.now() - 60_000).toISOString(),
      orderB.id,
    ]);
    const verB = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txBId}/verify`,
      headers: finance.headers,
      payload: { decision: 'approve' },
    });
    expect(verB.statusCode).toBe(410);
    expect(verB.json().error.code).toBe(ErrorCodes.PAYMENT_EXPIRED);

    // 3. Cancelled order rejects receipt upload and verify with 409
    const ordC = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const orderC = ordC.json().order;
    const txCId = ordC.json().paymentTransaction.id as string;
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/orders/${orderC.id}/status`,
      headers: owner.headers,
      payload: { toStatus: 'cancelled' },
    });
    const formC = buildMultipartReceipt({
      txRef: 'CANCELLED-1',
      payerAccount: '777',
      payerName: 'Cust',
    });
    const upC = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txCId}/receipt`,
      headers: { ...customer.headers, 'content-type': formC.contentType },
      payload: formC.payload,
    });
    expect(upC.statusCode).toBe(409);

    // Also test cancelling AFTER receipt upload blocks verify with 409
    const ordD = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const orderD = ordD.json().order;
    const txDId = ordD.json().paymentTransaction.id as string;
    const formD = buildMultipartReceipt({
      txRef: 'CANCELLED-VERIFY-1',
      payerAccount: '777',
      payerName: 'Cust',
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txDId}/receipt`,
      headers: { ...customer.headers, 'content-type': formD.contentType },
      payload: formD.payload,
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/orders/${orderD.id}/status`,
      headers: owner.headers,
      payload: { toStatus: 'cancelled' },
    });
    const verD = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txDId}/verify`,
      headers: finance.headers,
      payload: { decision: 'approve' },
    });
    expect(verD.statusCode).toBe(409);
  });

  it('evaluates cart_threshold (minSubtotalMinor: 30000) and category_discount (includeSubcategories: true) accurately', async () => {
    // Sub-30000 non-electronics item (smartWatch41mm = 14900 in accessories/fashion) -> ZERO promo discount
    const smallQuote = await calculateOrderPricingQuote(ctx.db, {
      branchId: SEED_IDS.branches.main,
      items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      fulfillmentType: 'branch_pickup',
    });
    expect(smallQuote.subtotalMinor).toBe(14900);
    expect(smallQuote.promoDiscountMinor).toBe(0);

    // >= 30000 electronics subcategory item (proPhone128Black = 49900 in smartphones child of electronics)
    // Gets 5% electronics5 (2495) + $15 cartThreshold (1500) = 3995
    const phoneQuote = await calculateOrderPricingQuote(ctx.db, {
      branchId: SEED_IDS.branches.main,
      items: [{ variantId: CATALOG_SEED_IDS.variants.proPhone128Black, qty: 1 }],
      fulfillmentType: 'branch_pickup',
    });
    expect(phoneQuote.subtotalMinor).toBe(49900);
    expect(phoneQuote.promoDiscountMinor).toBe(2495 + 1500);
  });

  it('keeps partial returns non-returned with retained net revenue and permits second partial return for remaining qty', async () => {
    const analyticsBefore = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/analytics/summary?branchId=${SEED_IDS.branches.main}`,
      headers: { cookie: owner.cookie },
    });
    const baselineNet = analyticsBefore.json().summary.kpis.netRevenueMinor as number;

    const ordRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'webhook_gateway',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 2 }],
      },
    });
    expect(ordRes.statusCode).toBe(201);
    const ord = ordRes.json().order;
    const itemId = ordRes.json().items[0].id as string;
    const txId = ordRes.json().paymentTransaction.id as string;
    const secret = 'dev-payment-webhook-secret';

    const whPayload = JSON.stringify({
      eventId: `evt-part-ret-${crypto.randomUUID()}`,
      txId,
      status: 'paid',
      amountMinor: ord.totalMinor,
      currency: ord.currency,
    });
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': `sha256=${computeHmacSha256Hex(whPayload, secret)}`,
      },
      payload: whPayload,
    });

    for (const s of ['confirmed', 'preparing', 'ready_for_dispatch', 'delivered'] as const) {
      await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/admin/orders/${ord.id}/status`,
        headers: owner.headers,
        payload: { toStatus: s },
      });
    }

    // First partial return (1 of 2 units)
    const r1 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord.orderNumber}/returns`,
      headers: customer.headers,
      payload: { reason: 'First item partial return', items: [{ orderItemId: itemId, qty: 1 }] },
    });
    expect(r1.statusCode).toBe(201);
    const r1Id = r1.json().returnRequest.id as string;
    const partRefund1 = 10000;

    for (const decision of ['approve', 'mark_received', 'refund'] as const) {
      expect(
        (
          await ctx.app.inject({
            method: 'POST',
            url: `/api/v1/admin/returns/${r1Id}/decide`,
            headers: finance.headers,
            payload: {
              decision,
              restockInventory: true,
              ...(decision === 'refund' ? { refundAmountMinor: partRefund1 } : {}),
            },
          })
        ).statusCode
      ).toBe(200);
    }

    // Order MUST remain delivered (non-returned) and retained net revenue must be baseline + (totalMinor - 10000)
    const trackMid = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/orders/${ord.orderNumber}/track`,
      headers: { cookie: customer.cookie },
    });
    expect(trackMid.json().order.orderStatus).toBe('delivered');
    expect(trackMid.json().order.paymentStatus).toBe('partially_refunded');

    const analyticsMid = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/analytics/summary?branchId=${SEED_IDS.branches.main}`,
      headers: { cookie: owner.cookie },
    });
    expect(analyticsMid.json().summary.kpis.netRevenueMinor).toBe(
      baselineNet + ord.totalMinor - partRefund1
    );

    // Second partial return for remaining 1 unit -> completes full return & marks order 'returned'
    const r2 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord.orderNumber}/returns`,
      headers: customer.headers,
      payload: { reason: 'Second item return', items: [{ orderItemId: itemId, qty: 1 }] },
    });
    expect(r2.statusCode).toBe(201);
    const r2Id = r2.json().returnRequest.id as string;
    const partRefund2 = ord.totalMinor - partRefund1;

    for (const decision of ['approve', 'mark_received', 'refund'] as const) {
      expect(
        (
          await ctx.app.inject({
            method: 'POST',
            url: `/api/v1/admin/returns/${r2Id}/decide`,
            headers: finance.headers,
            payload: {
              decision,
              restockInventory: true,
              ...(decision === 'refund' ? { refundAmountMinor: partRefund2 } : {}),
            },
          })
        ).statusCode
      ).toBe(200);
    }

    const trackEnd = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/orders/${ord.orderNumber}/track`,
      headers: { cookie: customer.cookie },
    });
    expect(trackEnd.json().order.orderStatus).toBe('returned');
    expect(trackEnd.json().order.paymentStatus).toBe('refunded');
  });

  it('enforces branch isolation for branch-scoped payments & delivery routes and auto-filters pending/zones/rules', async () => {
    const roleRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/roles',
      headers: superAdmin.headers,
      payload: {
        slug: 'south_ops_verifier',
        nameEn: 'South Ops Verifier',
        nameAr: 'مدقق عمليات الجنوب',
        isBranchScoped: true,
        permissionCodes: [
          'payments:read',
          'payments:verify',
          'payments:refund',
          'delivery:read',
          'delivery:write',
        ],
      },
    });
    expect(roleRes.statusCode).toBe(201);
    const roleId = roleRes.json().role.id as string;

    const userRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/users',
      headers: superAdmin.headers,
      payload: {
        email: 'south.verifier@example.com',
        fullName: 'South Verifier',
        password: 'SouthPass@1234!',
        branchId: SEED_IDS.branches.south,
        roles: [{ roleId, branchId: SEED_IDS.branches.south }],
      },
    });
    expect(userRes.statusCode).toBe(201);
    const southOps = await loginAndGetSession(
      ctx.app,
      'south.verifier@example.com',
      'SouthPass@1234!'
    );

    // Create a pending MAIN order + pending SOUTH order
    const mainOrd = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const mainTxId = mainOrd.json().paymentTransaction.id as string;

    const southOrd = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.south,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const southTxId = southOrd.json().paymentTransaction.id as string;

    // Auto-filtered GET /admin/payments/pending only returns SOUTH transactions
    const pendingList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/payments/pending',
      headers: { cookie: southOps.cookie },
    });
    expect(pendingList.statusCode).toBe(200);
    const returnedBranchIds = new Set(
      pendingList.json().items.map((i: { branchId: string }) => i.branchId)
    );
    expect(returnedBranchIds.has(SEED_IDS.branches.main)).toBe(false);
    expect(returnedBranchIds.has(SEED_IDS.branches.south)).toBe(true);

    // Auto-filtered GET /admin/delivery-zones & rules only return SOUTH
    const zonesList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/delivery-zones',
      headers: { cookie: southOps.cookie },
    });
    expect(zonesList.statusCode).toBe(200);
    expect(zonesList.json().zones.every((z: { branchId: string }) => z.branchId === SEED_IDS.branches.south)).toBe(
      true
    );

    const rulesList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/delivery-rules',
      headers: { cookie: southOps.cookie },
    });
    expect(rulesList.statusCode).toBe(200);
    expect(rulesList.json().rules.every((r: { branchId: string }) => r.branchId === SEED_IDS.branches.south)).toBe(
      true
    );

    // Denied cross-branch verify/refund/delivery zone & rule mutations on MAIN
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: `/api/v1/admin/payments/${mainTxId}/verify`,
          headers: southOps.headers,
          payload: { decision: 'approve' },
        })
      ).statusCode
    ).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: `/api/v1/admin/payments/${mainTxId}/refund`,
          headers: southOps.headers,
          payload: { amountMinor: 100, reason: 'Cross branch' },
        })
      ).statusCode
    ).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: 'PUT',
          url: `/api/v1/admin/delivery-zones/${LOGISTICS_SEED_IDS.deliveryZones.mainCore}`,
          headers: southOps.headers,
          payload: { nameEn: 'Hack' },
        })
      ).statusCode
    ).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: 'DELETE',
          url: `/api/v1/admin/delivery-rules/${LOGISTICS_SEED_IDS.deliveryRules.mainCoreFlat}`,
          headers: southOps.headers,
        })
      ).statusCode
    ).toBe(403);

    // Allowed SOUTH zone create & delete
    const southZoneRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/delivery-zones',
      headers: southOps.headers,
      payload: {
        branchId: SEED_IDS.branches.south,
        nameEn: 'Aden Extra',
        nameAr: 'عدن الإضافية',
        governorate: 'Aden',
      },
    });
    expect(southZoneRes.statusCode).toBe(201);
    expect(southTxId).toBeTruthy();
  });

  it('persists rejected webhook events in payment_webhook_events and returns { duplicate: true, status: "rejected" } on replay', async () => {
    const ord = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customer.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'webhook_gateway',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const txId = ord.json().paymentTransaction.id as string;
    const totalMinor = ord.json().order.totalMinor as number;
    const currency = ord.json().order.currency as string;
    const secret = 'dev-payment-webhook-secret';

    const amtEvtId = `evt-rej-amt-${crypto.randomUUID()}`;
    const amtPayload = JSON.stringify({
      eventId: amtEvtId,
      txId,
      status: 'paid',
      amountMinor: totalMinor - 50,
      currency,
    });
    const amtSig = `sha256=${computeHmacSha256Hex(amtPayload, secret)}`;

    const first = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: { 'content-type': 'application/json', 'x-provider-signature': amtSig },
      payload: amtPayload,
    });
    expect(first.statusCode).toBe(422);
    expect(first.json().error.code).toBe(ErrorCodes.AMOUNT_MISMATCH);

    const row = await ctx.db.get<{ status: string; error_code: string }>(
      'SELECT status, error_code FROM payment_webhook_events WHERE provider_event_id = ?',
      [amtEvtId]
    );
    expect(row?.status).toBe('rejected');
    expect(row?.error_code).toBe(ErrorCodes.AMOUNT_MISMATCH);

    // Replay returns 200 duplicate: true, status: 'rejected'
    const replay = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: { 'content-type': 'application/json', 'x-provider-signature': amtSig },
      payload: amtPayload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().duplicate).toBe(true);
    expect(replay.json().status).toBe('rejected');
  });

  it('allows stopping impersonation for a custom-role user lacking account:self, creates in-app notifications, and returns { items } on GET /orders', async () => {
    // 1. Custom role with ONLY 'orders:read' (no account:self)
    const minRole = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/roles',
      headers: superAdmin.headers,
      payload: {
        slug: 'orders_reader_only',
        nameEn: 'Orders Reader',
        nameAr: 'قارئ الطلبات',
        permissionCodes: ['orders:read'],
      },
    });
    const minUser = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/users',
      headers: superAdmin.headers,
      payload: {
        email: 'orders.reader@example.com',
        fullName: 'Orders Reader',
        password: 'ReaderPass@123!',
        roles: [{ roleId: minRole.json().role.id }],
      },
    });
    const targetUserId = minUser.json().user.id as string;

    const startImp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/impersonation/start',
      headers: superAdmin.headers,
      payload: { targetUserId, reason: 'Verify stop impersonation without account:self' },
    });
    expect(startImp.statusCode).toBe(200);
    const impCookie = startImp.headers['set-cookie']!.toString().split(';')[0]!;
    const impCsrf = startImp.json().csrfToken as string;

    const stopImp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/super-admin/impersonation/stop',
      headers: { cookie: impCookie, 'x-csrf-token': impCsrf },
      payload: {},
    });
    expect(stopImp.statusCode).toBe(200);

    // 2. Customer checkout + payment verification creates in-app notifications rows
    const freshCustRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'notif.customer@example.com',
        fullName: 'Notif Customer',
        password: 'NotifPass@123!',
      },
    });
    expect(freshCustRes.statusCode).toBe(201);
    const freshCust = await loginAndGetSession(ctx.app, 'notif.customer@example.com', 'NotifPass@123!');

    const ord = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: freshCust.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const txId = ord.json().paymentTransaction.id as string;
    const form = buildMultipartReceipt({
      txRef: `NOTIF-${crypto.randomUUID().slice(0, 8)}`,
      payerAccount: '777',
      payerName: 'Notif Customer',
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txId}/receipt`,
      headers: { ...freshCust.headers, 'content-type': form.contentType },
      payload: form.payload,
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId}/verify`,
      headers: finance.headers,
      payload: { decision: 'approve' },
    });

    const notifs = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { cookie: freshCust.cookie },
    });
    expect(notifs.statusCode).toBe(200);
    const titles = notifs.json().items.map((n: { titleEn: string }) => n.titleEn);
    expect(titles.some((t: string) => t.toLowerCase().includes('order'))).toBe(true);
    expect(titles.some((t: string) => t.toLowerCase().includes('payment') || t.toLowerCase().includes('verified'))).toBe(
      true
    );

    // 3. GET /api/v1/orders returns { items } & TrackOrderPage wires OrderTimeline + ReturnRequestModal
    const myOrders = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/orders',
      headers: { cookie: freshCust.cookie },
    });
    expect(myOrders.statusCode).toBe(200);
    expect(Array.isArray(myOrders.json().items)).toBe(true);
    expect(myOrders.json().items.length).toBeGreaterThanOrEqual(1);

    const trackPageSrc = fs.readFileSync(
      path.resolve(__dirname, '../../apps/web/src/pages/TrackOrderPage.tsx'),
      'utf8'
    );
    expect(trackPageSrc).toContain('<OrderTimeline');
    expect(trackPageSrc).toContain('<ReturnRequestModal');
  });
});
