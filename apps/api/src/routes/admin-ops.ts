import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCodes } from '@ecommerce/shared';
import { assertBranchAccess, assertPermission } from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import { analyticsQuerySchema, getAnalyticsSummary } from '../services/analytics.js';
import { getBusinessProfile, type AuditActorMeta } from '../services/business.js';
import {
  buildAnalyticsCsv,
  buildAnalyticsPdf,
  buildAnalyticsXlsx,
} from '../services/exports.js';
import {
  adjustCustomerLoyaltyPoints,
  getLoyaltyOverview,
  loyaltyAdjustmentSchema,
  loyaltySettingsUpdateSchema,
  updateLoyaltySettings,
} from '../services/loyalty.js';
import {
  couponCreateSchema,
  couponUpdateSchema,
  createCoupon,
  createFlashSale,
  createPromotion,
  deleteCoupon,
  deleteFlashSale,
  deletePromotion,
  flashSaleCreateSchema,
  flashSaleUpdateSchema,
  listCoupons,
  listFlashSales,
  listPromotions,
  promotionCreateSchema,
  promotionUpdateSchema,
  updateCoupon,
  updateFlashSale,
  updatePromotion,
} from '../services/promotions.js';

function buildAuditMeta(request: FastifyRequest, auth: ResolvedAuthContext): AuditActorMeta {
  return {
    actorUserId: auth.user.impersonation?.impersonatorUserId ?? auth.user.id,
    effectiveUserId: auth.user.id,
    impersonationId: auth.user.impersonation?.impersonationId ?? null,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] ?? null,
  };
}

function resolveBranchScopeFilter(
  auth: ResolvedAuthContext,
  requestedBranchId?: string
): string | undefined {
  const hasGlobalAdminRole = auth.user.roles.some(
    (r) => !r.isBranchScoped && r.slug !== 'customer' && r.slug !== 'guest' && r.slug !== 'courier'
  );

  if (requestedBranchId && requestedBranchId.trim()) {
    const target = requestedBranchId.trim();
    assertBranchAccess(auth, target);
    return target;
  }

  if (!hasGlobalAdminRole) {
    const assigned =
      auth.user.branchId ?? auth.user.roles.find((r) => Boolean(r.branchId))?.branchId ?? null;
    if (!assigned) {
      throw new AppError(403, ErrorCodes.BRANCH_SCOPE_DENIED, 'No branch assigned to user');
    }
    return assigned;
  }

  return undefined;
}

const exportQuerySchema = analyticsQuerySchema.extend({
  format: z.enum(['xlsx', 'csv', 'pdf']).default('xlsx'),
  locale: z.enum(['en', 'ar']).default('en'),
});

export async function adminOpsRoutes(app: FastifyInstance): Promise<void> {
  // ---------------- Coupons CRUD ----------------
  app.get('/api/v1/admin/coupons', async (request, reply) => {
    assertPermission(request.auth, 'promotions:read');
    const coupons = await listCoupons(app.db);
    return reply.status(200).send({ coupons });
  });

  app.post('/api/v1/admin/coupons', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    const body = couponCreateSchema.parse(request.body);
    const coupon = await createCoupon(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ coupon });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/coupons/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    const body = couponUpdateSchema.parse(request.body);
    const coupon = await updateCoupon(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ coupon });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/coupons/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    await deleteCoupon(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Promotions CRUD ----------------
  app.get('/api/v1/admin/promotions', async (request, reply) => {
    assertPermission(request.auth, 'promotions:read');
    const promotions = await listPromotions(app.db);
    return reply.status(200).send({ promotions });
  });

  app.post('/api/v1/admin/promotions', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    const body = promotionCreateSchema.parse(request.body);
    const promotion = await createPromotion(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ promotion });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/promotions/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    const body = promotionUpdateSchema.parse(request.body);
    const promotion = await updatePromotion(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ promotion });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/promotions/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    await deletePromotion(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Flash Sales CRUD ----------------
  app.get('/api/v1/admin/flash-sales', async (request, reply) => {
    assertPermission(request.auth, 'promotions:read');
    const flashSales = await listFlashSales(app.db);
    return reply.status(200).send({ flashSales });
  });

  app.post('/api/v1/admin/flash-sales', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    const body = flashSaleCreateSchema.parse(request.body);
    const flashSale = await createFlashSale(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ flashSale });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/flash-sales/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    const body = flashSaleUpdateSchema.parse(request.body);
    const flashSale = await updateFlashSale(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ flashSale });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/flash-sales/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    await deleteFlashSale(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Loyalty Management ----------------
  app.get<{ Querystring: { q?: string; limit?: string } }>(
    '/api/v1/admin/loyalty',
    async (request, reply) => {
      assertPermission(request.auth, 'promotions:read');
      const overview = await getLoyaltyOverview(app.db, {
        q: request.query.q,
        limit: request.query.limit ? Number(request.query.limit) : 50,
      });
      return reply.status(200).send(overview);
    }
  );

  app.put('/api/v1/admin/loyalty/settings', async (request, reply) => {
    const auth = assertPermission(request.auth, 'promotions:write');
    const body = loyaltySettingsUpdateSchema.parse(request.body);
    const settings = await updateLoyaltySettings(app.db, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ settings });
  });

  app.post<{ Params: { userId: string } }>(
    '/api/v1/admin/loyalty/accounts/:userId/adjust',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'promotions:write');
      const body = loyaltyAdjustmentSchema.parse(request.body);
      const account = await adjustCustomerLoyaltyPoints(
        app.db,
        request.params.userId,
        body,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ account });
    }
  );

  // ---------------- Analytics & Exports ----------------
  app.get('/api/v1/admin/analytics/summary', async (request, reply) => {
    const auth = assertPermission(request.auth, 'reports:read');
    const query = analyticsQuerySchema.parse(request.query);
    const branchId = resolveBranchScopeFilter(auth, query.branchId);
    const summary = await getAnalyticsSummary(app.db, {
      branchId,
      from: query.from,
      to: query.to,
    });
    return reply.status(200).send({ summary });
  });

  app.get('/api/v1/admin/analytics/export', async (request, reply) => {
    const auth = assertPermission(request.auth, 'reports:export');
    const query = exportQuerySchema.parse(request.query);
    const branchId = resolveBranchScopeFilter(auth, query.branchId);
    const summary = await getAnalyticsSummary(app.db, {
      branchId,
      from: query.from,
      to: query.to,
    });

    const stamp = new Date().toISOString().slice(0, 10);

    if (query.format === 'csv') {
      const buf = buildAnalyticsCsv(summary, query.locale);
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="analytics-${stamp}.csv"`);
      return reply.status(200).send(buf);
    }

    if (query.format === 'pdf') {
      const profile = await getBusinessProfile(app.db).catch(() => null);
      const buf = await buildAnalyticsPdf(
        summary,
        query.locale,
        profile ? { nameEn: profile.nameEn, nameAr: profile.nameAr } : undefined
      );
      reply.header('Content-Type', 'application/pdf');
      reply.header('Content-Disposition', `attachment; filename="analytics-${stamp}.pdf"`);
      return reply.status(200).send(buf);
    }

    const buf = await buildAnalyticsXlsx(summary, query.locale);
    reply.header(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    reply.header('Content-Disposition', `attachment; filename="analytics-${stamp}.xlsx"`);
    return reply.status(200).send(buf);
  });
}
