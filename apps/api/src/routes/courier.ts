import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCodes } from '@ecommerce/shared';
import { assertPermission } from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import type { AuditActorMeta } from '../services/business.js';
import {
  acceptAssignment,
  assignCourierSchema,
  assignCourierToOrder,
  courierAvailabilitySchema,
  courierCreateSchema,
  courierLocationSchema,
  courierRejectSchema,
  courierStatusSchema,
  courierUpdateSchema,
  createCourier,
  deleteCourier,
  listCourierAssignments,
  listCouriers,
  recordCourierLocation,
  rejectAssignment,
  submitProofOfDelivery,
  toggleCourierAvailability,
  updateAssignmentStatus,
  updateCourier,
} from '../services/courier.js';
import {
  listAdminOrders,
  orderStatusUpdateSchema,
  transitionOrderStatus,
} from '../services/oms.js';
import { decideReturn, listAdminReturns } from '../services/returns.js';

function buildAuditMeta(request: FastifyRequest, auth: ResolvedAuthContext): AuditActorMeta {
  return {
    actorUserId: auth.user.impersonation?.impersonatorUserId ?? auth.user.id,
    effectiveUserId: auth.user.id,
    impersonationId: auth.user.impersonation?.impersonationId ?? null,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] ?? null,
  };
}

const jsonPodSchema = z.object({
  podType: z.enum(['otp', 'signature', 'photo']).optional(),
  pod_type: z.enum(['otp', 'signature', 'photo']).optional(),
  otp: z.string().trim().optional(),
  signatureData: z.string().optional(),
  signature_data: z.string().optional(),
  codCollectedMinor: z.coerce.number().int().min(0).optional(),
  cod_collected_minor: z.coerce.number().int().min(0).optional(),
});

export async function courierRoutes(app: FastifyInstance): Promise<void> {
  // ---------------- Courier PWA Self-Service ----------------
  app.get<{
    Querystring: { status?: string };
  }>('/api/v1/courier/assignments', async (request, reply) => {
    const auth = assertPermission(request.auth, 'courier:self');
    const result = await listCourierAssignments(app.db, auth.user.id, {
      status: request.query.status,
    });
    return reply.status(200).send(result);
  });

  app.post<{ Params: { id: string } }>(
    '/api/v1/courier/assignments/:id/accept',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'courier:self');
      const result = await acceptAssignment(
        app.db,
        request.params.id,
        auth.user.id,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send(result);
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/courier/assignments/:id/reject',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'courier:self');
      const input = courierRejectSchema.parse(request.body);
      const result = await rejectAssignment(
        app.db,
        request.params.id,
        auth.user.id,
        input,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send(result);
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/courier/assignments/:id/status',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'courier:self');
      const input = courierStatusSchema.parse(request.body);
      const result = await updateAssignmentStatus(
        app.db,
        request.params.id,
        auth.user.id,
        input,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send(result);
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/courier/assignments/:id/pod',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'courier:self');
      const audit = buildAuditMeta(request, auth);

      if (request.isMultipart()) {
        const fields: Record<string, string> = {};
        let photoUpload: { buffer: Buffer; mimetype?: string; filename: string } | undefined;

        for await (const part of request.parts()) {
          if (part.type === 'file') {
            const buffer = await part.toBuffer();
            photoUpload = {
              buffer,
              mimetype: part.mimetype,
              filename: part.filename || 'pod-photo.jpg',
            };
          } else {
            fields[part.fieldname] = String(part.value ?? '');
          }
        }

        const podType = (fields.podType ?? fields.pod_type ?? (photoUpload ? 'photo' : '')) as
          | 'otp'
          | 'signature'
          | 'photo';

        if (!['otp', 'signature', 'photo'].includes(podType)) {
          throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Valid podType is required');
        }

        const rawCod = fields.codCollectedMinor ?? fields.cod_collected_minor;
        const codCollectedMinor =
          rawCod !== undefined && rawCod !== '' ? Number(rawCod) : undefined;
        if (codCollectedMinor !== undefined && (!Number.isInteger(codCollectedMinor) || codCollectedMinor < 0)) {
          throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Invalid codCollectedMinor');
        }

        const result = await submitProofOfDelivery(
          app.db,
          app.storage,
          request.params.id,
          auth.user.id,
          {
            podType,
            otp: fields.otp,
            signatureData: fields.signatureData ?? fields.signature_data,
            photoUpload,
            codCollectedMinor,
          },
          audit
        );
        return reply.status(200).send(result);
      }

      const parsed = jsonPodSchema.parse(request.body ?? {});
      const podType = parsed.podType ?? parsed.pod_type;
      if (!podType) {
        throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'podType is required');
      }

      const result = await submitProofOfDelivery(
        app.db,
        app.storage,
        request.params.id,
        auth.user.id,
        {
          podType,
          otp: parsed.otp,
          signatureData: parsed.signatureData ?? parsed.signature_data,
          codCollectedMinor: parsed.codCollectedMinor ?? parsed.cod_collected_minor,
        },
        audit
      );
      return reply.status(200).send(result);
    }
  );

  app.post('/api/v1/courier/location', async (request, reply) => {
    const auth = assertPermission(request.auth, 'courier:self');
    const input = courierLocationSchema.parse(request.body);
    const location = await recordCourierLocation(app.db, auth.user.id, input);
    return reply.status(201).send({ location });
  });

  app.post('/api/v1/courier/availability', async (request, reply) => {
    const auth = assertPermission(request.auth, 'courier:self');
    const input = courierAvailabilitySchema.parse(request.body);
    const courier = await toggleCourierAvailability(
      app.db,
      auth.user.id,
      input,
      buildAuditMeta(request, auth)
    );
    return reply.status(200).send({ courier });
  });

  // ---------------- Admin OMS, Couriers & Returns ----------------
  app.get<{
    Querystring: {
      branchId?: string;
      orderStatus?: string;
      paymentStatus?: string;
      deliveryStatus?: string;
      q?: string;
      page?: string;
      limit?: string;
    };
  }>('/api/v1/admin/orders', async (request, reply) => {
    const auth = assertPermission(request.auth, 'orders:read');
    const hasNonCourierRole = auth.user.roles.some(
      (r) => r.slug !== 'courier' && r.slug !== 'customer' && r.slug !== 'guest'
    );
    if (!hasNonCourierRole) {
      throw new AppError(403, ErrorCodes.FORBIDDEN, 'Courier role cannot access admin order list');
    }
    const res = await listAdminOrders(
      app.db,
      {
        branchId: request.query.branchId,
        orderStatus: request.query.orderStatus,
        paymentStatus: request.query.paymentStatus,
        deliveryStatus: request.query.deliveryStatus,
        q: request.query.q,
        page: request.query.page ? Number(request.query.page) : 1,
        limit: request.query.limit ? Number(request.query.limit) : 20,
      },
      auth
    );
    return reply.status(200).send(res);
  });

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/orders/:id/status',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'orders:manage');
      const input = orderStatusUpdateSchema.parse(request.body);
      const order = await transitionOrderStatus(
        app.db,
        request.params.id,
        input,
        auth,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ order });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/orders/:id/assign-courier',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'couriers:assign');
      const input = assignCourierSchema.parse(request.body ?? {});
      const assignment = await assignCourierToOrder(
        app.db,
        request.params.id,
        input,
        auth,
        buildAuditMeta(request, auth)
      );
      return reply.status(201).send({ assignment });
    }
  );

  app.get<{
    Querystring: { branchId?: string; availableOnly?: string };
  }>('/api/v1/admin/couriers', async (request, reply) => {
    const auth = assertPermission(request.auth, 'couriers:read');
    const couriers = await listCouriers(
      app.db,
      {
        branchId: request.query.branchId,
        availableOnly: request.query.availableOnly === 'true',
      },
      auth
    );
    return reply.status(200).send({ couriers });
  });

  app.post('/api/v1/admin/couriers', async (request, reply) => {
    const auth = assertPermission(request.auth, 'couriers:write');
    const input = courierCreateSchema.parse(request.body);
    const courier = await createCourier(app.db, input, auth, buildAuditMeta(request, auth));
    return reply.status(201).send({ courier });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/couriers/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'couriers:write');
    const input = courierUpdateSchema.parse(request.body);
    const courier = await updateCourier(
      app.db,
      request.params.id,
      input,
      auth,
      buildAuditMeta(request, auth)
    );
    return reply.status(200).send({ courier });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/couriers/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'couriers:write');
    await deleteCourier(app.db, request.params.id, auth, buildAuditMeta(request, auth));
    return reply.status(204).send();
  });

  app.get<{
    Querystring: { branchId?: string; status?: string; orderId?: string };
  }>('/api/v1/admin/returns', async (request, reply) => {
    const auth = assertPermission(request.auth, 'returns:read');
    const returns = await listAdminReturns(
      app.db,
      {
        branchId: request.query.branchId,
        status: request.query.status,
        orderId: request.query.orderId,
      },
      auth
    );
    return reply.status(200).send({ returns });
  });

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/returns/:id/decide',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'returns:approve');
      const result = await decideReturn(
        app.db,
        request.params.id,
        request.body,
        auth,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ returnRequest: result });
    }
  );
}
