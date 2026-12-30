import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCodes } from '@ecommerce/shared';
import {
  assertAnyPermission,
  assertAuthenticated,
  assertBranchAccess,
  assertPermission,
} from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import type { AuditActorMeta } from '../services/business.js';
import {
  createDeliveryRule,
  createDeliveryZone,
  deleteDeliveryRule,
  deleteDeliveryZone,
  deliveryRuleCreateSchema,
  deliveryRuleUpdateSchema,
  deliveryZoneCreateSchema,
  deliveryZoneUpdateSchema,
  getDeliveryRuleById,
  getDeliveryZoneById,
  listDeliveryRules,
  listDeliveryZones,
  updateDeliveryRule,
  updateDeliveryZone,
} from '../services/delivery-pricing.js';
import {
  createPaymentMethod,
  listPaymentMethods,
  listPendingPayments,
  paymentMethodCreateSchema,
  paymentMethodUpdateSchema,
  processPaymentWebhook,
  recordRefundForOrder,
  retryDeclinedPayment,
  submitPaymentReceipt,
  updatePaymentMethod,
  verifyManualPayment,
  verifyPaymentSchema,
} from '../services/payment.js';

function buildAuditMeta(request: FastifyRequest, auth: ResolvedAuthContext): AuditActorMeta {
  return {
    actorUserId: auth.user.impersonation?.impersonatorUserId ?? auth.user.id,
    effectiveUserId: auth.user.id,
    impersonationId: auth.user.impersonation?.impersonationId ?? null,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] ?? null,
  };
}

function getAllowedBranchIds(auth: ResolvedAuthContext): string[] | null {
  const hasGlobalAdminRole = auth.user.roles.some(
    (r) => !r.isBranchScoped && r.slug !== 'customer' && r.slug !== 'guest' && r.slug !== 'courier'
  );
  if (hasGlobalAdminRole) {
    return null;
  }
  const allowed = new Set<string>();
  if (auth.user.branchId) {
    allowed.add(auth.user.branchId);
  }
  for (const r of auth.user.roles) {
    if (r.branchId) allowed.add(r.branchId);
  }
  return Array.from(allowed);
}

const adminRefundBodySchema = z.object({
  amountMinor: z.number().int().positive(),
  reason: z.string().trim().min(2).max(500),
  returnId: z.string().trim().nullable().optional(),
});

const retryPaymentBodySchema = z
  .object({
    paymentMethodCode: z.string().trim().min(1).optional(),
    orderNumber: z.string().trim().optional(),
    trackingToken: z.string().trim().optional(),
  })
  .optional()
  .default({});

export async function paymentsRoutes(app: FastifyInstance): Promise<void> {
  // ---------------- Customer / Guest Payment Endpoints ----------------
  app.get('/api/v1/payment-methods', async (_request, reply) => {
    const paymentMethods = await listPaymentMethods(app.db, { activeOnly: true });
    return reply.status(200).send({ paymentMethods });
  });

  app.post<{
    Params: { txId: string };
    Querystring: { orderNumber?: string; token?: string };
  }>('/api/v1/payments/:txId/receipt', async (request, reply) => {
    let authUserId: string | null = null;
    let canVerifyStaff = false;
    if (request.auth) {
      const auth = assertAuthenticated(request.auth);
      authUserId = auth.user.id;
      canVerifyStaff =
        auth.user.permissions.includes('payments:verify') ||
        auth.user.permissions.includes('orders:manage');
    }

    if (!request.isMultipart()) {
      throw new AppError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'Multipart form-data with receipt file is required'
      );
    }

    const fields: Record<string, string> = {};
    let fileBuffer: Buffer | null = null;
    let fileMime: string | undefined;
    let fileName = 'receipt';

    const parts = request.parts();
    for await (const part of parts) {
      if (part.type === 'file') {
        if (!fileBuffer) {
          fileBuffer = await part.toBuffer();
          fileMime = part.mimetype;
          fileName = part.filename || 'receipt';
        } else {
          // Drain extra file streams cleanly
          await part.toBuffer();
        }
      } else {
        fields[part.fieldname] = String(part.value ?? '');
      }
    }

    if (!fileBuffer) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Receipt file is required');
    }

    const transactionReference =
      fields.transaction_reference ?? fields.transactionReference ?? '';
    const payerAccount = fields.payer_account ?? fields.payerAccount ?? '';
    const payerName = fields.payer_name ?? fields.payerName ?? '';

    const orderNumber =
      fields.order_number ??
      fields.orderNumber ??
      request.query.orderNumber ??
      (typeof request.headers['x-order-number'] === 'string'
        ? request.headers['x-order-number']
        : undefined);
    const trackingToken =
      fields.tracking_token ??
      fields.trackingToken ??
      request.query.token ??
      (typeof request.headers['x-tracking-token'] === 'string'
        ? request.headers['x-tracking-token']
        : undefined);

    const result = await submitPaymentReceipt(app.db, app.storage, {
      txId: request.params.txId,
      fileBuffer,
      declaredMimeType: fileMime,
      originalFilename: fileName,
      transactionReference,
      payerAccount,
      payerName,
      actorUserId: authUserId,
      canVerifyStaff,
      orderNumber,
      trackingToken,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
    });

    return reply.status(200).send(result);
  });

  app.post<{
    Params: { txId: string };
    Querystring: { orderNumber?: string; token?: string };
  }>('/api/v1/payments/:txId/retry', async (request, reply) => {
    let authUserId: string | null = null;
    if (request.auth) {
      const auth = assertAuthenticated(request.auth);
      authUserId = auth.user.id;
    }
    const body = retryPaymentBodySchema.parse(request.body ?? {});
    const orderNumber =
      body.orderNumber ??
      request.query.orderNumber ??
      (typeof request.headers['x-order-number'] === 'string'
        ? request.headers['x-order-number']
        : undefined);
    const trackingToken =
      body.trackingToken ??
      request.query.token ??
      (typeof request.headers['x-tracking-token'] === 'string'
        ? request.headers['x-tracking-token']
        : undefined);

    const res = await retryDeclinedPayment(app.db, app.config, {
      txId: request.params.txId,
      paymentMethodCode: body.paymentMethodCode,
      actorUserId: authUserId,
      orderNumber,
      trackingToken,
    });
    return reply.status(201).send(res);
  });

  // ---------------- Encapsulated Webhook Plugin (preserves exact rawBody for HMAC) ----------------
  await app.register(async function webhookScope(sub) {
    sub.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (req, body: Buffer, done) => {
        (req as FastifyRequest & { rawBodyBuffer?: Buffer }).rawBodyBuffer = body;
        try {
          const text = body.toString('utf8');
          const parsed = text.length > 0 ? JSON.parse(text) : {};
          done(null, parsed);
        } catch (err) {
          done(err as Error, undefined);
        }
      }
    );

    sub.post<{ Params: { providerCode: string } }>(
      '/api/v1/webhooks/payments/:providerCode',
      {
        config: {
          rateLimit: {
            max: app.config.nodeEnv === 'test' ? 1000 : 120,
            timeWindow: '1 minute',
          },
        },
      },
      async (request, reply) => {
        const rawBuf =
          (request as FastifyRequest & { rawBodyBuffer?: Buffer }).rawBodyBuffer ??
          Buffer.from(JSON.stringify(request.body ?? {}), 'utf8');

        const signatureHeader =
          typeof request.headers['x-provider-signature'] === 'string'
            ? request.headers['x-provider-signature']
            : undefined;

        const res = await processPaymentWebhook(app.db, app.config, {
          providerCode: request.params.providerCode,
          rawBody: rawBuf,
          parsedBody: request.body,
          signatureHeader,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });

        return reply.status(200).send(res);
      }
    );
  });

  // ---------------- Admin Delivery Zones ----------------
  app.get<{ Querystring: { branchId?: string } }>(
    '/api/v1/admin/delivery-zones',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'delivery:read');
      if (request.query.branchId) {
        assertBranchAccess(auth, request.query.branchId);
      }
      const allowedBranchIds = getAllowedBranchIds(auth);
      const zones = await listDeliveryZones(app.db, request.query.branchId, allowedBranchIds);
      return reply.status(200).send({ zones });
    }
  );

  app.post('/api/v1/admin/delivery-zones', async (request, reply) => {
    const auth = assertPermission(request.auth, 'delivery:write');
    const body = deliveryZoneCreateSchema.parse(request.body);
    assertBranchAccess(auth, body.branchId);
    const zone = await createDeliveryZone(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ zone });
  });

  app.put<{ Params: { id: string } }>(
    '/api/v1/admin/delivery-zones/:id',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'delivery:write');
      const existing = await getDeliveryZoneById(app.db, request.params.id);
      assertBranchAccess(auth, existing.branchId);
      const body = deliveryZoneUpdateSchema.parse(request.body);
      if (body.branchId) {
        assertBranchAccess(auth, body.branchId);
      }
      const zone = await updateDeliveryZone(
        app.db,
        request.params.id,
        body,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ zone });
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/admin/delivery-zones/:id',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'delivery:write');
      const existing = await getDeliveryZoneById(app.db, request.params.id);
      assertBranchAccess(auth, existing.branchId);
      await deleteDeliveryZone(app.db, request.params.id, buildAuditMeta(request, auth));
      return reply.status(200).send({ ok: true });
    }
  );

  // ---------------- Admin Delivery Rules ----------------
  app.get<{ Querystring: { branchId?: string } }>(
    '/api/v1/admin/delivery-rules',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'delivery:read');
      if (request.query.branchId) {
        assertBranchAccess(auth, request.query.branchId);
      }
      const allowedBranchIds = getAllowedBranchIds(auth);
      const rules = await listDeliveryRules(app.db, request.query.branchId, allowedBranchIds);
      return reply.status(200).send({ rules });
    }
  );

  app.post('/api/v1/admin/delivery-rules', async (request, reply) => {
    const auth = assertPermission(request.auth, 'delivery:write');
    const body = deliveryRuleCreateSchema.parse(request.body);
    assertBranchAccess(auth, body.branchId);
    const rule = await createDeliveryRule(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ rule });
  });

  app.put<{ Params: { id: string } }>(
    '/api/v1/admin/delivery-rules/:id',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'delivery:write');
      const existing = await getDeliveryRuleById(app.db, request.params.id);
      assertBranchAccess(auth, existing.branchId);
      const body = deliveryRuleUpdateSchema.parse(request.body);
      if (body.branchId) {
        assertBranchAccess(auth, body.branchId);
      }
      const rule = await updateDeliveryRule(
        app.db,
        request.params.id,
        body,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ rule });
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/admin/delivery-rules/:id',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'delivery:write');
      const existing = await getDeliveryRuleById(app.db, request.params.id);
      assertBranchAccess(auth, existing.branchId);
      await deleteDeliveryRule(app.db, request.params.id, buildAuditMeta(request, auth));
      return reply.status(200).send({ ok: true });
    }
  );

  // ---------------- Admin Payment Methods & Verification ----------------
  app.get('/api/v1/admin/payment-methods', async (request, reply) => {
    assertAnyPermission(request.auth, ['payments:read', 'payments:configure']);
    const paymentMethods = await listPaymentMethods(app.db, { activeOnly: false });
    return reply.status(200).send({ paymentMethods });
  });

  app.post('/api/v1/admin/payment-methods', async (request, reply) => {
    const auth = assertPermission(request.auth, 'payments:configure');
    const body = paymentMethodCreateSchema.parse(request.body);
    const paymentMethod = await createPaymentMethod(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ paymentMethod });
  });

  app.put<{ Params: { id: string } }>(
    '/api/v1/admin/payment-methods/:id',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'payments:configure');
      const body = paymentMethodUpdateSchema.parse(request.body);
      const paymentMethod = await updatePaymentMethod(
        app.db,
        request.params.id,
        body,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ paymentMethod });
    }
  );

  app.get<{ Querystring: { status?: string; branchId?: string } }>(
    '/api/v1/admin/payments/pending',
    async (request, reply) => {
      const auth = assertAnyPermission(request.auth, ['payments:read', 'payments:verify']);
      if (request.query.branchId) {
        assertBranchAccess(auth, request.query.branchId);
      }
      const allowedBranchIds = getAllowedBranchIds(auth);
      const items = await listPendingPayments(app.db, {
        status: request.query.status,
        branchId: request.query.branchId,
        branchIds: allowedBranchIds,
      });
      return reply.status(200).send({ items });
    }
  );

  app.post<{ Params: { txId: string } }>(
    '/api/v1/admin/payments/:txId/verify',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'payments:verify');
      const txOrder = await app.db.get<{ branch_id: string }>(
        `SELECT o.branch_id
         FROM payment_transactions pt
         JOIN orders o ON o.id = pt.order_id
         WHERE pt.id = ?`,
        [request.params.txId]
      );
      if (!txOrder) {
        throw new AppError(404, ErrorCodes.NOT_FOUND, 'Payment transaction not found');
      }
      assertBranchAccess(auth, txOrder.branch_id);

      const body = verifyPaymentSchema.parse(request.body);
      const transaction = await verifyManualPayment(
        app.db,
        request.params.txId,
        body,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ transaction });
    }
  );

  app.post<{ Params: { txId: string } }>(
    '/api/v1/admin/payments/:txId/refund',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'payments:refund');
      const body = adminRefundBodySchema.parse(request.body);

      const txRow = await app.db.get<{ order_id: string; branch_id: string }>(
        `SELECT pt.order_id, o.branch_id
         FROM payment_transactions pt
         JOIN orders o ON o.id = pt.order_id
         WHERE pt.id = ?`,
        [request.params.txId]
      );
      if (!txRow) {
        throw new AppError(404, ErrorCodes.NOT_FOUND, 'Payment transaction not found');
      }
      assertBranchAccess(auth, txRow.branch_id);

      const result = await recordRefundForOrder(
        app.db,
        {
          orderId: txRow.order_id,
          returnId: body.returnId ?? null,
          amountMinor: body.amountMinor,
          reason: body.reason,
          actorUserId: auth.user.id,
        },
        buildAuditMeta(request, auth)
      );

      return reply.status(200).send(result);
    }
  );
}
