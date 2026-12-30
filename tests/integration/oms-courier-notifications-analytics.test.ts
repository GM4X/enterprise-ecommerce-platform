import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes, nowIso } from '@ecommerce/shared';
import { SEED_ACCOUNTS_DOC, SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { OMS_SEED_IDS } from '../../apps/api/src/db/seed-oms.js';
import { computeHmacSha256Hex } from '../../apps/api/src/integrations/payments/webhook-adapter.js';
import { enqueueNotification } from '../../apps/api/src/services/notifications.js';
import {
  processNotificationBatch,
  runScheduledSweeps,
} from '../../apps/api/src/workers/job-runner.js';
import { createTestContext, loginAndGetSession, type TestContext } from '../helpers/test-env.js';

describe('Integration: OMS, Courier Lifecycle, Messaging, Notifications, Returns & Analytics/Exports', () => {
  let ctx: TestContext;
  let ownerSession: Awaited<ReturnType<typeof loginAndGetSession>>;
  let financeSession: Awaited<ReturnType<typeof loginAndGetSession>>;
  let managerMainSession: Awaited<ReturnType<typeof loginAndGetSession>>;
  let courier1Session: Awaited<ReturnType<typeof loginAndGetSession>>;
  let courier2Session: Awaited<ReturnType<typeof loginAndGetSession>>;
  let customerSession: Awaited<ReturnType<typeof loginAndGetSession>>;

  beforeAll(async () => {
    ctx = await createTestContext();
    ownerSession = await loginAndGetSession(
      ctx.app,
      'owner@example.com',
      'Owner@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
    financeSession = await loginAndGetSession(
      ctx.app,
      'finance@example.com',
      'Finance@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
    managerMainSession = await loginAndGetSession(
      ctx.app,
      'manager.main@example.com',
      'Manager@123456!'
    );
    courier1Session = await loginAndGetSession(
      ctx.app,
      'courier1@example.com',
      'Courier@123456!'
    );
    courier2Session = await loginAndGetSession(
      ctx.app,
      'courier2@example.com',
      'Courier@123456!'
    );
    customerSession = await loginAndGetSession(
      ctx.app,
      'customer@example.com',
      'Customer@123456!'
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('executes full OMS, courier reject/reassignment, timeout sweep, opt-in GPS, POD OTP + COD validation, messaging & bilingual PDFs', async () => {
    // 1. Customer places COD delivery order on MAIN branch
    const orderRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'delivery',
        paymentMethodCode: 'cod',
        address: {
          governorate: 'Sanaa',
          district: 'Al-Sabeen',
          area: 'Hadda',
          street: 'Hadda Main St',
          latitude: 15.3352,
          longitude: 44.191,
          pinSource: 'manual',
        },
        items: [{ variantId: CATALOG_SEED_IDS.variants.proPhone128Black, qty: 1 }],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const order = orderRes.json().order;
    const orderId = order.id as string;
    const orderNumber = order.orderNumber as string;
    const totalMinor = order.totalMinor as number;

    // 2. OMS status transitions
    for (const toStatus of ['confirmed', 'preparing', 'ready_for_dispatch'] as const) {
      const stRes = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/admin/orders/${orderId}/status`,
        headers: managerMainSession.headers,
        payload: { toStatus, note: `Moved to ${toStatus}` },
      });
      expect(stRes.statusCode).toBe(200);
      expect(stRes.json().order.orderStatus).toBe(toStatus);
    }

    // 3. Bilingual PDF invoice & packing slip
    const invPdf = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/orders/${orderNumber}/invoice.pdf`,
      headers: { cookie: customerSession.cookie },
    });
    expect(invPdf.statusCode).toBe(200);
    expect(invPdf.headers['content-type']).toBe('application/pdf');
    expect(invPdf.rawPayload.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const slipPdf = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/orders/${orderNumber}/packing-slip.pdf`,
      headers: { cookie: customerSession.cookie },
    });
    expect(slipPdf.statusCode).toBe(200);
    expect(slipPdf.headers['content-type']).toBe('application/pdf');
    expect(slipPdf.rawPayload.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // 4. Assign to courier1 -> courier1 rejects with reason -> auto-reassigned to courier2 (excluding courier1)
    const assign1 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/orders/${orderId}/assign-courier`,
      headers: managerMainSession.headers,
      payload: { courierId: OMS_SEED_IDS.couriers.courier1, acceptTimeoutMinutes: 10 },
    });
    expect(assign1.statusCode).toBe(201);
    const assign1Id = assign1.json().assignment.assignmentId as string;

    const rejectRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/courier/assignments/${assign1Id}/reject`,
      headers: courier1Session.headers,
      payload: { reason: 'Vehicle maintenance issue' },
    });
    expect(rejectRes.statusCode).toBe(200);
    expect(rejectRes.json().status).toBe('rejected');
    expect(rejectRes.json().reassignment.reassigned).toBe(true);
    expect(rejectRes.json().reassignment.courierId).toBe(OMS_SEED_IDS.couriers.courier2);

    const assign2Id = rejectRes.json().reassignment.newAssignmentId as string;

    // 5. Verify timeout sweep marks timed_out and skips couriers who already rejected/timed out
    await ctx.db.run(
      'UPDATE courier_assignments SET accept_deadline_at = ? WHERE id = ?',
      [new Date(Date.now() - 60_000).toISOString(), assign2Id]
    );
    const sweepRes = await runScheduledSweeps(ctx.db);
    expect(sweepRes.timedOutAssignments).toBe(1);
    // Both courier1 (rejected) and courier2 (timed_out) are excluded, so order becomes unassigned
    expect(sweepRes.unassignedOrders).toBe(1);

    // Onboard a new courier3 on MAIN branch and assign to courier3
    const newCourierUserRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'courier3@example.com',
        phone: '+967770000033',
        fullName: 'Courier 3',
        password: 'Courier3@12345!',
        preferredLocale: 'ar',
      },
    });
    expect(newCourierUserRes.statusCode).toBe(201);
    const courier3UserId = newCourierUserRes.json().user.id as string;

    const onboardRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/couriers',
      headers: ownerSession.headers,
      payload: {
        userId: courier3UserId,
        branchId: SEED_IDS.branches.main,
        vehicleType: 'car',
        plateNumber: 'SANA-403',
      },
    });
    expect(onboardRes.statusCode).toBe(201);
    const courier3Id = onboardRes.json().courier.id as string;
    const courier3Session = await loginAndGetSession(
      ctx.app,
      'courier3@example.com',
      'Courier3@12345!'
    );

    const assign3 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/orders/${orderId}/assign-courier`,
      headers: managerMainSession.headers,
      payload: { courierId: courier3Id },
    });
    expect(assign3.statusCode).toBe(201);
    const assign3Id = assign3.json().assignment.assignmentId as string;
    const podOtp = assign3.json().assignment.podOtp as string;

    // 6. Opt-in GPS check: 403 LOCATION_SHARING_DISABLED before accepting & enabling toggle
    const gpsBefore = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/courier/location',
      headers: courier3Session.headers,
      payload: { orderId, latitude: 15.34, longitude: 44.19 },
    });
    expect(gpsBefore.statusCode).toBe(403);
    expect(gpsBefore.json().error.code).toBe('LOCATION_SHARING_DISABLED');

    // Accept assignment -> active_order_count increments to 1
    const accept3 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/courier/assignments/${assign3Id}/accept`,
      headers: courier3Session.headers,
      payload: {},
    });
    expect(accept3.statusCode).toBe(200);

    const c3During = await ctx.db.get<{ active_order_count: number }>(
      'SELECT active_order_count FROM couriers WHERE id = ?',
      [courier3Id]
    );
    expect(c3During?.active_order_count).toBe(1);

    // Enable opt-in GPS sharing and send location ping -> 201
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/courier/availability',
      headers: courier3Session.headers,
      payload: { locationSharingEnabled: true },
    });
    const gpsOk = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/courier/location',
      headers: courier3Session.headers,
      payload: { orderId, latitude: 15.34, longitude: 44.19, accuracyMeters: 12 },
    });
    expect(gpsOk.statusCode).toBe(201);

    // Advance courier delivery status: picked_up -> in_transit -> arrived
    for (const status of ['picked_up', 'in_transit', 'arrived'] as const) {
      const adv = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/courier/assignments/${assign3Id}/status`,
        headers: courier3Session.headers,
        payload: { status },
      });
      expect(adv.statusCode).toBe(200);
    }

    // 7. Order messaging + WhatsApp template payload
    const msgRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderNumber}/messages`,
      headers: courier3Session.headers,
      payload: {
        body: 'Arriving at your gate in 2 minutes',
        whatsappTemplateName: 'courier_arriving',
        whatsappParams: [orderNumber, '2m'],
      },
    });
    expect(msgRes.statusCode).toBe(201);
    expect(msgRes.json().message.channel).toBe('whatsapp');
    expect(msgRes.json().message.whatsappTemplateName).toBe('courier_arriving');

    // 8. POD OTP & COD validation
    const badCod = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/courier/assignments/${assign3Id}/pod`,
      headers: courier3Session.headers,
      payload: { podType: 'otp', otp: podOtp, codCollectedMinor: totalMinor - 100 },
    });
    expect(badCod.statusCode).toBe(422);
    expect(badCod.json().error.code).toBe('COD_AMOUNT_MISMATCH');

    const badOtp = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/courier/assignments/${assign3Id}/pod`,
      headers: courier3Session.headers,
      payload: {
        podType: 'otp',
        otp: podOtp === '000000' ? '111111' : '000000',
        codCollectedMinor: totalMinor,
      },
    });
    expect(badOtp.statusCode).toBe(422);
    expect(badOtp.json().error.code).toBe('INVALID_OTP');

    const okPod = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/courier/assignments/${assign3Id}/pod`,
      headers: courier3Session.headers,
      payload: { podType: 'otp', otp: podOtp, codCollectedMinor: totalMinor },
    });
    expect(okPod.statusCode).toBe(200);
    expect(okPod.json().status).toBe('delivered');
    expect(okPod.json().codCollectedMinor).toBe(totalMinor);

    const c3After = await ctx.db.get<{ active_order_count: number }>(
      'SELECT active_order_count FROM couriers WHERE id = ?',
      [courier3Id]
    );
    expect(c3After?.active_order_count).toBe(0);
  });

  it('handles notification dedup_key, retry backoff, max_attempts failure, and WhatsApp outbox rendering', async () => {
    const dedup = `unit-dedup-${crypto.randomUUID()}`;
    const first = await enqueueNotification(ctx.db, {
      dedupKey: dedup,
      channel: 'whatsapp',
      recipient: '+967770000010',
      templateKey: 'order_update',
      titleEn: 'Order Update',
      bodyEn: 'Your order is ready',
      maxAttempts: 2,
    });
    expect(first.enqueued).toBe(true);
    expect(first.deduplicated).toBe(false);

    const second = await enqueueNotification(ctx.db, {
      dedupKey: dedup,
      channel: 'whatsapp',
      recipient: '+967770000010',
      templateKey: 'order_update',
      titleEn: 'Order Update',
      bodyEn: 'Your order is ready',
      maxAttempts: 2,
    });
    expect(second.enqueued).toBe(false);
    expect(second.deduplicated).toBe(true);

    // Process WhatsApp job with default local outbox adapter -> sent
    const batch1 = await processNotificationBatch(ctx.db, 'test-worker-1', undefined, 100);
    expect(batch1.sent).toBeGreaterThanOrEqual(1);

    const jobRow = await ctx.db.get<{ status: string; delivery_meta_json: string }>(
      'SELECT status, delivery_meta_json FROM notification_jobs WHERE id = ?',
      [first.jobId!]
    );
    expect(jobRow?.status).toBe('sent');
    expect(jobRow?.delivery_meta_json).toContain('whatsapp_local_outbox');

    // Failing channel adapter retries then marks failed at maxAttempts=2
    const retryEnq = await enqueueNotification(ctx.db, {
      dedupKey: `retry-fail-${crypto.randomUUID()}`,
      channel: 'email',
      recipient: 'fail@example.com',
      templateKey: 'payment_reminder',
      titleEn: 'Reminder',
      bodyEn: 'Please pay',
      maxAttempts: 2,
    });

    const failingAdapter = {
      channel: 'email' as const,
      async send() {
        return { delivered: false, provider: 'mock_fail', error: 'SMTP 550 temporary error' };
      },
    };

    const try1 = await processNotificationBatch(ctx.db, 'w-1', undefined, 20, {
      email: failingAdapter,
    });
    expect(try1.retried).toBe(1);

    // Fast-forward next_run_at so attempt #2 runs immediately
    await ctx.db.run('UPDATE notification_jobs SET next_run_at = ? WHERE id = ?', [
      new Date(Date.now() - 1000).toISOString(),
      retryEnq.jobId!,
    ]);
    const try2 = await processNotificationBatch(ctx.db, 'w-1', undefined, 20, {
      email: failingAdapter,
    });
    expect(try2.failed).toBe(1);

    const failedRow = await ctx.db.get<{ status: string; attempts: number; last_error: string }>(
      'SELECT status, attempts, last_error FROM notification_jobs WHERE id = ?',
      [retryEnq.jobId!]
    );
    expect(failedRow?.status).toBe('failed');
    expect(failedRow?.attempts).toBe(2);
    expect(failedRow?.last_error).toContain('SMTP 550');
  });

  it('enforces return cumulative qty guard, restocks inventory & triggers refund, and validates net-revenue SQL + XLSX/PDF/CSV exports', async () => {
    // Isolate clean orders in a fresh test DB? No, let's inspect baseline summary first and create deterministic paid/cancelled/returned orders!
    const variantId = CATALOG_SEED_IDS.variants.studioHeadphonesSilver;
    const branchId = SEED_IDS.branches.main;
    const secret = 'dev-payment-webhook-secret';

    const invStart = await ctx.db.get<{ stock_qty: number }>(
      'SELECT stock_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );

    // Order A: Paid via webhook ($X), kept completed/delivered -> counts toward grossPaid & netRevenue
    const ordARes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'webhook_gateway',
        items: [{ variantId, qty: 2 }],
      },
    });
    expect(ordARes.statusCode).toBe(201);
    const ordA = ordARes.json().order;
    const ordAItemId = ordARes.json().items[0].id as string;
    const txAId = ordARes.json().paymentTransaction.id as string;

    const payAPayload = JSON.stringify({
      eventId: `evt-a-${crypto.randomUUID()}`,
      txId: txAId,
      status: 'paid',
      amountMinor: ordA.totalMinor,
      currency: ordA.currency,
    });
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': `sha256=${computeHmacSha256Hex(payAPayload, secret)}`,
      },
      payload: payAPayload,
    });

    // Order B: Paid via webhook, then CANCELLED -> MUST BE EXCLUDED from net-revenue
    const ordBRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'webhook_gateway',
        items: [{ variantId, qty: 1 }],
      },
    });
    const ordB = ordBRes.json().order;
    const txBId = ordBRes.json().paymentTransaction.id as string;
    const payBPayload = JSON.stringify({
      eventId: `evt-b-${crypto.randomUUID()}`,
      txId: txBId,
      status: 'paid',
      amountMinor: ordB.totalMinor,
      currency: ordB.currency,
    });
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': `sha256=${computeHmacSha256Hex(payBPayload, secret)}`,
      },
      payload: payBPayload,
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/orders/${ordB.id}/status`,
      headers: ownerSession.headers,
      payload: { toStatus: 'cancelled', note: 'Customer cancelled paid order' },
    });

    // Order C: Paid via webhook, delivered, then partially refunded (returns 1 of 2 units)
    const ordCRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'webhook_gateway',
        items: [{ variantId, qty: 2 }],
      },
    });
    const ordC = ordCRes.json().order;
    const ordCItemId = ordCRes.json().items[0].id as string;
    const txCId = ordCRes.json().paymentTransaction.id as string;
    const payCPayload = JSON.stringify({
      eventId: `evt-c-${crypto.randomUUID()}`,
      txId: txCId,
      status: 'paid',
      amountMinor: ordC.totalMinor,
      currency: ordC.currency,
    });
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': `sha256=${computeHmacSha256Hex(payCPayload, secret)}`,
      },
      payload: payCPayload,
    });

    for (const s of ['confirmed', 'preparing', 'ready_for_dispatch', 'delivered'] as const) {
      await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/admin/orders/${ordC.id}/status`,
        headers: ownerSession.headers,
        payload: { toStatus: s },
      });
    }

    // Request return for 1 unit on Order C
    const ret1 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ordC.orderNumber}/returns`,
      headers: customerSession.headers,
      payload: {
        reason: '1 unit damaged',
        items: [{ orderItemId: ordCItemId, qty: 1 }],
      },
    });
    expect(ret1.statusCode).toBe(201);
    const ret1Id = ret1.json().returnRequest.id as string;

    // Cumulative qty guard: requesting 2 more units on Order C (1+2 > 2) -> 422 RETURN_QTY_EXCEEDED
    const retOver = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ordC.orderNumber}/returns`,
      headers: customerSession.headers,
      payload: {
        reason: 'Excess return',
        items: [{ orderItemId: ordCItemId, qty: 2 }],
      },
    });
    expect(retOver.statusCode).toBe(422);
    expect(retOver.json().error.code).toBe('RETURN_QTY_EXCEEDED');

    // Approve -> item_received -> refund with restockInventory: true
    for (const decision of ['approve', 'mark_received', 'refund'] as const) {
      const decRes = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/admin/returns/${ret1Id}/decide`,
        headers: financeSession.headers,
        payload: {
          decision,
          restockInventory: true,
          ...(decision === 'refund' ? { refundAmountMinor: 5000 } : {}),
        },
      });
      expect(decRes.statusCode).toBe(200);
    }

    // Inventory should have deducted 2 (ordA) + 0 (ordB cancelled->released) + 2 (ordC) - 1 (ordC restocked) = net -3
    const invEnd = await ctx.db.get<{ stock_qty: number }>(
      'SELECT stock_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(invEnd!.stock_qty).toBe(invStart!.stock_qty - 3);

    // Gate 2 partial return semantics: Order C (1 of 2 refunded) stays non-'returned' with retained net revenue
    const partialSummaryRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/analytics/summary?branchId=${branchId}`,
      headers: { cookie: ownerSession.cookie },
    });
    expect(partialSummaryRes.statusCode).toBe(200);
    expect(partialSummaryRes.json().summary.kpis.returnedOrders).toBe(0);
    expect(partialSummaryRes.json().summary.kpis.netRevenueMinor).toBe(
      ordA.totalMinor + ordC.totalMinor - 5000
    );

    // Return the remaining 2nd unit of Order C (without restocking so inventory stays at invStart - 3) -> transitions to full 'returned'
    const ret2 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ordC.orderNumber}/returns`,
      headers: customerSession.headers,
      payload: {
        reason: '2nd unit also damaged',
        items: [{ orderItemId: ordCItemId, qty: 1 }],
      },
    });
    expect(ret2.statusCode).toBe(201);
    const ret2Id = ret2.json().returnRequest.id as string;
    for (const decision of ['approve', 'mark_received', 'refund'] as const) {
      const decRes = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/admin/returns/${ret2Id}/decide`,
        headers: financeSession.headers,
        payload: {
          decision,
          restockInventory: false,
          ...(decision === 'refund' ? { refundAmountMinor: ordC.totalMinor - 5000 } : {}),
        },
      });
      expect(decRes.statusCode).toBe(200);
    }

    // Check analytics summary: Order A is active/paid (counts), Order B is cancelled (excluded), Order C is now fully returned (excluded!)
    const summaryRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/admin/analytics/summary?branchId=${branchId}`,
      headers: { cookie: ownerSession.cookie },
    });
    expect(summaryRes.statusCode).toBe(200);
    const kpis = summaryRes.json().summary.kpis;
    expect(kpis.cancelledOrders).toBeGreaterThanOrEqual(1);
    expect(kpis.returnedOrders).toBeGreaterThanOrEqual(1);
    // Only Order A's paid charge should count in grossPaidMinor & netRevenueMinor (assuming no other paid orders on MAIN in this test suite)
    expect(kpis.grossPaidMinor).toBe(ordA.totalMinor);
    expect(kpis.netRevenueMinor).toBe(ordA.totalMinor);
    expect(ordAItemId).toBeTruthy();

    // Exports: XLSX, PDF, CSV
    const xlsxRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics/export?format=xlsx&locale=en',
      headers: { cookie: ownerSession.cookie },
    });
    expect(xlsxRes.statusCode).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(xlsxRes.rawPayload.subarray(0, 2).toString('ascii')).toBe('PK');

    const pdfRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics/export?format=pdf&locale=ar',
      headers: { cookie: ownerSession.cookie },
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const csvRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics/export?format=csv&locale=en',
      headers: { cookie: ownerSession.cookie },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.payload.length).toBeGreaterThan(30);
  });
});
