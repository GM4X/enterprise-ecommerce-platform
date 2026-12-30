import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecommerce/shared';
import { SEED_ACCOUNTS_DOC, SEED_IDS } from '../../apps/api/src/db/seed.js';
import { CATALOG_SEED_IDS } from '../../apps/api/src/db/seed-catalog.js';
import { computeHmacSha256Hex } from '../../apps/api/src/integrations/payments/webhook-adapter.js';
import { runScheduledSweeps } from '../../apps/api/src/workers/job-runner.js';
import { createTestContext, loginAndGetSession, type TestContext } from '../helpers/test-env.js';

const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02]);

function buildMultipartReceipt(params: {
  fileBuffer: Buffer;
  filename: string;
  mimeType: string;
  txRef: string;
  payerAccount: string;
  payerName: string;
  orderNumber?: string;
  trackingToken?: string;
}) {
  const boundary = '----EcomTestBoundary987654';
  const chunks: Buffer[] = [];
  const appendField = (name: string, val: string) => {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${val}\r\n`,
        'utf8'
      )
    );
  };

  appendField('transaction_reference', params.txRef);
  appendField('payer_account', params.payerAccount);
  appendField('payer_name', params.payerName);
  if (params.orderNumber) appendField('order_number', params.orderNumber);
  if (params.trackingToken) appendField('tracking_token', params.trackingToken);

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${params.filename}"\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      'utf8'
    )
  );
  chunks.push(params.fileBuffer);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));

  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('Payment Lifecycle: COD, Manual Transfers, Guest Receipts, Expiry, Signed/Idempotent Webhooks & Refunds', () => {
  let ctx: TestContext;
  let customerSession: Awaited<ReturnType<typeof loginAndGetSession>>;
  let financeSession: Awaited<ReturnType<typeof loginAndGetSession>>;

  beforeAll(async () => {
    ctx = await createTestContext();
    customerSession = await loginAndGetSession(
      ctx.app,
      'customer@example.com',
      'Customer@123456!'
    );
    financeSession = await loginAndGetSession(
      ctx.app,
      'finance@example.com',
      'Finance@123456!',
      SEED_ACCOUNTS_DOC.devTotpSecretBase32
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('initiates COD order in cod_pending without settling upfront', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'delivery',
        paymentMethodCode: 'cod',
        address: { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', street: 'St 1' },
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.order.paymentStatus).toBe('cod_pending');
    expect(body.paymentTransaction.status).toBe('cod_pending');
    expect(body.paymentInstructions.requiresReceiptUpload).toBe(false);
  });

  it('enforces manual platform transfer rules: receipt alone never settles, duplicate tx ref 409, ref mismatch 422, decline + retry + approve, and guest upload', async () => {
    // Guest places a Jaib manual transfer order
    const orderRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'delivery',
        paymentMethodCode: 'jaib',
        guestName: 'Guest Transfer Buyer',
        guestPhone: '+967771112233',
        address: { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', street: 'Hadda 9' },
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch45mm, qty: 1 }],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderBody = orderRes.json();
    const orderId = orderBody.order.id as string;
    const orderNumber = orderBody.order.orderNumber as string;
    const trackingToken = orderBody.order.trackingToken as string;
    const txId1 = orderBody.paymentTransaction.id as string;

    expect(orderBody.order.paymentStatus).toBe('awaiting_transfer');
    expect(orderBody.paymentInstructions.accountNumber).toBe('770100200');
    expect(orderBody.paymentInstructions.requiresReceiptUpload).toBe(true);

    // Finance cannot approve before receipt submission
    const prematureVerify = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId1}/verify`,
      headers: financeSession.headers,
      payload: { decision: 'approve' },
    });
    expect(prematureVerify.statusCode).toBe(409);
    expect(prematureVerify.json().error.code).toBe(ErrorCodes.INVALID_STATE_TRANSITION);

    // Guest uploads receipt via trackingToken -> moves to under_verification (NEVER paid!)
    const form1 = buildMultipartReceipt({
      fileBuffer: VALID_PNG,
      filename: 'jaib-slip.png',
      mimeType: 'image/png',
      txRef: 'JAIB-REF-9001',
      payerAccount: '777888999',
      payerName: 'Guest Transfer Buyer',
      orderNumber,
      trackingToken,
    });
    const uploadRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txId1}/receipt`,
      headers: { 'content-type': form1.contentType },
      payload: form1.payload,
    });
    expect(uploadRes.statusCode).toBe(200);
    expect(uploadRes.json().transaction.status).toBe('under_verification');

    // Verify order paymentStatus is still under_verification, NOT paid
    const trackAfterUpload = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/orders/${orderNumber}/track?token=${trackingToken}`,
    });
    expect(trackAfterUpload.statusCode).toBe(200);
    expect(trackAfterUpload.json().order.paymentStatus).toBe('under_verification');

    // Duplicate transaction_reference on a second active Jaib order is rejected with 409
    const secondOrder = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jaib',
        items: [{ variantId: CATALOG_SEED_IDS.variants.smartWatch41mm, qty: 1 }],
      },
    });
    const txIdOther = secondOrder.json().paymentTransaction.id as string;
    const dupForm = buildMultipartReceipt({
      fileBuffer: VALID_PNG,
      filename: 'dup.png',
      mimeType: 'image/png',
      txRef: 'JAIB-REF-9001',
      payerAccount: '777000111',
      payerName: 'Customer',
    });
    const dupRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txIdOther}/receipt`,
      headers: { ...customerSession.headers, 'content-type': dupForm.contentType },
      payload: dupForm.payload,
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().error.code).toBe(ErrorCodes.DUPLICATE_TX_REFERENCE);

    // Finance verification with wrong expected_reference returns 422 REFERENCE_MISMATCH
    const mismatchRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId1}/verify`,
      headers: financeSession.headers,
      payload: { decision: 'approve', expected_reference: 'WRONG-REF-9999' },
    });
    expect(mismatchRes.statusCode).toBe(422);
    expect(mismatchRes.json().error.code).toBe('REFERENCE_MISMATCH');

    // Finance declines first attempt
    const declineRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId1}/verify`,
      headers: financeSession.headers,
      payload: { decision: 'decline', reason: 'Blurry slip' },
    });
    expect(declineRes.statusCode).toBe(200);
    expect(declineRes.json().transaction.status).toBe('declined');

    // Guest retries payment while inventory reservation is still active
    const retryRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txId1}/retry`,
      payload: {
        paymentMethodCode: 'kuraimi',
        orderNumber,
        trackingToken,
      },
    });
    expect(retryRes.statusCode).toBe(201);
    const txId2 = retryRes.json().transaction.id as string;
    expect(retryRes.json().transaction.status).toBe('awaiting_transfer');

    // Upload new receipt on retry tx and approve with matching expected_reference
    const form2 = buildMultipartReceipt({
      fileBuffer: VALID_PNG,
      filename: 'kuraimi-slip.png',
      mimeType: 'image/png',
      txRef: 'KRM-REF-5555',
      payerAccount: '1200999',
      payerName: 'Guest Transfer Buyer',
      orderNumber,
      trackingToken,
    });
    const up2 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txId2}/receipt`,
      headers: { 'content-type': form2.contentType },
      payload: form2.payload,
    });
    expect(up2.statusCode).toBe(200);

    const approveRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId2}/verify`,
      headers: financeSession.headers,
      payload: { decision: 'approve', expected_reference: 'KRM-REF-5555', note: 'Verified bank ledger' },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().transaction.status).toBe('paid');

    // Inventory reservation should now be committed
    const resRow = await ctx.db.get<{ status: string }>(
      'SELECT status FROM inventory_reservations WHERE order_id = ?',
      [orderId]
    );
    expect(resRow?.status).toBe('committed');
  });

  it('expires stale payments & releases reserved inventory via scheduled sweep and rejects late uploads with 410 PAYMENT_EXPIRED', async () => {
    const branchId = SEED_IDS.branches.main;
    const variantId = CATALOG_SEED_IDS.variants.espressoSteel;
    const invBefore = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );

    const orderRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'jawali',
        items: [{ variantId, qty: 2 }],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderId = orderRes.json().order.id as string;
    const txId = orderRes.json().paymentTransaction.id as string;

    const invDuring = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(invDuring!.stock_qty).toBe(invBefore!.stock_qty - 2);
    expect(invDuring!.reserved_qty).toBe(invBefore!.reserved_qty + 2);

    // Force expiry timestamp into past
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    await ctx.db.run('UPDATE payment_transactions SET expires_at = ? WHERE id = ?', [pastIso, txId]);
    await ctx.db.run('UPDATE inventory_reservations SET expires_at = ? WHERE order_id = ?', [
      pastIso,
      orderId,
    ]);

    const sweep = await runScheduledSweeps(ctx.db);
    expect(sweep.expiredPayments).toBeGreaterThanOrEqual(1);
    expect(sweep.releasedOrders).toBeGreaterThanOrEqual(1);

    const invAfter = await ctx.db.get<{ stock_qty: number; reserved_qty: number }>(
      'SELECT stock_qty, reserved_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
      [branchId, variantId]
    );
    expect(invAfter!.stock_qty).toBe(invBefore!.stock_qty);
    expect(invAfter!.reserved_qty).toBe(invBefore!.reserved_qty);

    // Late upload must fail with 410 PAYMENT_EXPIRED
    const lateForm = buildMultipartReceipt({
      fileBuffer: VALID_PNG,
      filename: 'late.png',
      mimeType: 'image/png',
      txRef: 'LATE-REF-1',
      payerAccount: '777',
      payerName: 'Late',
    });
    const lateRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/payments/${txId}/receipt`,
      headers: { ...customerSession.headers, 'content-type': lateForm.contentType },
      payload: lateForm.payload,
    });
    expect(lateRes.statusCode).toBe(410);
    expect(lateRes.json().error.code).toBe(ErrorCodes.PAYMENT_EXPIRED);
  });

  it('processes signed, idempotent external webhooks with amount/currency checks and handles partial/full refunds + over-refund guard', async () => {
    const orderRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      headers: customerSession.headers,
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'webhook_gateway',
        items: [{ variantId: CATALOG_SEED_IDS.variants.leatherSatchelTan, qty: 1 }],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const txId = orderRes.json().paymentTransaction.id as string;
    const totalMinor = orderRes.json().order.totalMinor as number;
    const currency = orderRes.json().order.currency as string;
    const secret = 'dev-payment-webhook-secret';

    // 1. Invalid HMAC signature -> 401 WEBHOOK_SIGNATURE_INVALID
    const badSigRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': 'sha256=' + 'f'.repeat(64),
      },
      payload: JSON.stringify({
        eventId: 'evt-bad-sig',
        txId,
        status: 'paid',
        amountMinor: totalMinor,
        currency,
      }),
    });
    expect(badSigRes.statusCode).toBe(401);
    expect(badSigRes.json().error.code).toBe(ErrorCodes.WEBHOOK_SIGNATURE_INVALID);

    // 2. Amount mismatch -> 422 AMOUNT_MISMATCH
    const mismatchPayload = JSON.stringify({
      eventId: 'evt-amt-mismatch',
      txId,
      status: 'paid',
      amountMinor: totalMinor - 100,
      currency,
    });
    const mismatchRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': `sha256=${computeHmacSha256Hex(mismatchPayload, secret)}`,
      },
      payload: mismatchPayload,
    });
    expect(mismatchRes.statusCode).toBe(422);
    expect(mismatchRes.json().error.code).toBe(ErrorCodes.AMOUNT_MISMATCH);

    // 3. Currency mismatch -> 422 CURRENCY_MISMATCH
    const currPayload = JSON.stringify({
      eventId: 'evt-curr-mismatch',
      txId,
      status: 'paid',
      amountMinor: totalMinor,
      currency: 'EUR',
    });
    const currRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': `sha256=${computeHmacSha256Hex(currPayload, secret)}`,
      },
      payload: currPayload,
    });
    expect(currRes.statusCode).toBe(422);
    expect(currRes.json().error.code).toBe(ErrorCodes.CURRENCY_MISMATCH);

    // 4. Valid signed webhook -> settles payment to 'paid'
    const validPayload = JSON.stringify({
      eventId: 'evt-paid-ok-1',
      txId,
      status: 'paid',
      amountMinor: totalMinor,
      currency,
      transactionReference: 'GW-TX-8881',
    });
    const validSig = `sha256=${computeHmacSha256Hex(validPayload, secret)}`;
    const okRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': validSig,
      },
      payload: validPayload,
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().duplicate).toBe(false);
    expect(okRes.json().status).toBe('paid');

    // 5. Duplicate webhook replay -> 200 { duplicate: true }
    const dupReplay = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/webhook_gateway',
      headers: {
        'content-type': 'application/json',
        'x-provider-signature': validSig,
      },
      payload: validPayload,
    });
    expect(dupReplay.statusCode).toBe(200);
    expect(dupReplay.json().duplicate).toBe(true);

    // 6. Partial refund -> over-refund guard -> final remainder full refund
    const part1 = Math.floor(totalMinor / 2);
    const part2 = totalMinor - part1;

    const r1 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId}/refund`,
      headers: financeSession.headers,
      payload: { amountMinor: part1, reason: 'Partial goodwill refund' },
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().newPaymentStatus).toBe('partially_refunded');

    // Over-refund attempt -> 422 OVER_REFUND
    const over = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId}/refund`,
      headers: financeSession.headers,
      payload: { amountMinor: part2 + 1, reason: 'Too much' },
    });
    expect(over.statusCode).toBe(422);
    expect(over.json().error.code).toBe('OVER_REFUND');

    // Exact remaining refund -> 'refunded'
    const r2 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/payments/${txId}/refund`,
      headers: financeSession.headers,
      payload: { amountMinor: part2, reason: 'Complete refund' },
    });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().newPaymentStatus).toBe('refunded');
  });
});
