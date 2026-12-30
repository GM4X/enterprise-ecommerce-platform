import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCodes } from '@ecommerce/shared';
import {
  assertAnyPermission,
  assertBranchAccess,
  assertPermission,
} from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import {
  branchCreateSchema,
  branchUpdateSchema,
  businessProfileUpdateSchema,
  createBranch,
  deleteBranch,
  getBusinessProfile,
  listBranches,
  updateBranch,
  updateBusinessProfile,
  type AuditActorMeta,
} from '../services/business.js';
import {
  buildCategoryTree,
  categoryCreateSchema,
  categoryUpdateSchema,
  createCategory,
  createProduct,
  createVariant,
  deleteCategory,
  deleteProduct,
  deleteVariant,
  listCategories,
  listProducts,
  productCreateSchema,
  productUpdateSchema,
  updateCategory,
  updateProduct,
  updateVariant,
  variantCreateSchema,
  variantUpdateSchema,
} from '../services/catalog.js';
import {
  adjustBranchInventory,
  inventoryUpsertSchema,
  listBranchInventory,
} from '../services/inventory.js';
import {
  bannerCreateSchema,
  bannerUpdateSchema,
  createBanner,
  createTheme,
  deleteBanner,
  getThemeById,
  listBanners,
  listThemes,
  publishTheme,
  rollbackTheme,
  signPreviewToken,
  themeCreateSchema,
  themeUpdateSchema,
  updateBanner,
  updateThemeDraft,
} from '../services/theme.js';

function buildAuditMeta(request: FastifyRequest, auth: ResolvedAuthContext): AuditActorMeta {
  return {
    actorUserId: auth.user.impersonation?.impersonatorUserId ?? auth.user.id,
    effectiveUserId: auth.user.id,
    impersonationId: auth.user.impersonation?.impersonationId ?? null,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] ?? null,
  };
}

const publishThemeBodySchema = z
  .object({
    note: z.string().trim().max(300).optional(),
  })
  .optional()
  .default({});

const rollbackThemeBodySchema = z
  .object({
    version_id: z.string().trim().min(1).optional(),
    versionId: z.string().trim().min(1).optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((v) => Boolean(v.version_id || v.versionId), {
    message: 'version_id is required',
    path: ['version_id'],
  });

export async function storefrontAdminRoutes(app: FastifyInstance): Promise<void> {
  // ---------------- Business Profile ----------------
  app.get('/api/v1/admin/business-profile', async (request, reply) => {
    assertPermission(request.auth, 'business:read');
    const businessProfile = await getBusinessProfile(app.db);
    return reply.status(200).send({ businessProfile });
  });

  app.put('/api/v1/admin/business-profile', async (request, reply) => {
    const auth = assertPermission(request.auth, 'business:write');
    const body = businessProfileUpdateSchema.parse(request.body);
    const businessProfile = await updateBusinessProfile(app.db, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ businessProfile });
  });

  // ---------------- Branches ----------------
  app.get('/api/v1/admin/branches', async (request, reply) => {
    assertPermission(request.auth, 'branches:read');
    const branches = await listBranches(app.db, { activeOnly: false });
    return reply.status(200).send({ branches });
  });

  app.post('/api/v1/admin/branches', async (request, reply) => {
    const auth = assertPermission(request.auth, 'branches:write');
    const body = branchCreateSchema.parse(request.body);
    const branch = await createBranch(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ branch });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/branches/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'branches:write');
    const body = branchUpdateSchema.parse(request.body);
    const branch = await updateBranch(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ branch });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/branches/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'branches:write');
    await deleteBranch(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Themes ----------------
  app.get('/api/v1/admin/themes', async (request, reply) => {
    assertPermission(request.auth, 'themes:read');
    const themes = await listThemes(app.db);
    return reply.status(200).send({ themes });
  });

  app.get<{ Params: { id: string } }>('/api/v1/admin/themes/:id', async (request, reply) => {
    assertPermission(request.auth, 'themes:read');
    const theme = await getThemeById(app.db, request.params.id);
    return reply.status(200).send({ theme });
  });

  app.post('/api/v1/admin/themes', async (request, reply) => {
    const auth = assertPermission(request.auth, 'themes:write');
    const body = themeCreateSchema.parse(request.body);
    const theme = await createTheme(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ theme });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/themes/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'themes:write');
    const body = themeUpdateSchema.parse(request.body);
    const theme = await updateThemeDraft(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ theme });
  });

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/themes/:id/preview-token',
    async (request, reply) => {
      assertAnyPermission(request.auth, ['themes:read', 'themes:write']);
      const theme = await getThemeById(app.db, request.params.id);
      const previewToken = signPreviewToken(theme.id, app.config.previewSigningSecret, 3600);
      return reply.status(200).send({ themeId: theme.id, previewToken, expiresInSeconds: 3600 });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/themes/:id/publish',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'themes:publish');
      const body = publishThemeBodySchema.parse(request.body ?? {});
      const theme = await publishTheme(
        app.db,
        request.params.id,
        body.note,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ theme });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/themes/:id/rollback',
    async (request, reply) => {
      const auth = assertPermission(request.auth, 'themes:publish');
      const body = rollbackThemeBodySchema.parse(request.body);
      const versionId = body.version_id ?? body.versionId!;
      const theme = await rollbackTheme(
        app.db,
        request.params.id,
        versionId,
        body.note,
        buildAuditMeta(request, auth)
      );
      return reply.status(200).send({ theme });
    }
  );

  // ---------------- Banners ----------------
  app.get('/api/v1/admin/banners', async (request, reply) => {
    assertPermission(request.auth, 'banners:read');
    const banners = await listBanners(app.db, { activeOnly: false });
    return reply.status(200).send({ banners });
  });

  app.post('/api/v1/admin/banners', async (request, reply) => {
    const auth = assertPermission(request.auth, 'banners:write');
    const body = bannerCreateSchema.parse(request.body);
    const banner = await createBanner(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ banner });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/banners/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'banners:write');
    const body = bannerUpdateSchema.parse(request.body);
    const banner = await updateBanner(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ banner });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/banners/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'banners:write');
    await deleteBanner(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Categories ----------------
  app.get('/api/v1/admin/categories', async (request, reply) => {
    assertPermission(request.auth, 'catalog:read');
    const categories = await listCategories(app.db, { activeOnly: false });
    return reply.status(200).send({ categories, tree: buildCategoryTree(categories) });
  });

  app.post('/api/v1/admin/categories', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    const body = categoryCreateSchema.parse(request.body);
    const category = await createCategory(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ category });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/categories/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    const body = categoryUpdateSchema.parse(request.body);
    const category = await updateCategory(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ category });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/categories/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    await deleteCategory(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Products ----------------
  app.get<{
    Querystring: {
      q?: string;
      categoryId?: string;
      status?: 'draft' | 'active' | 'archived' | 'all';
      page?: string;
      limit?: string;
    };
  }>('/api/v1/admin/products', async (request, reply) => {
    assertPermission(request.auth, 'catalog:read');
    const result = await listProducts(app.db, {
      q: request.query.q,
      categoryId: request.query.categoryId,
      status: request.query.status ?? 'all',
      page: request.query.page ? Number(request.query.page) : 1,
      limit: request.query.limit ? Number(request.query.limit) : 50,
    });
    return reply.status(200).send(result);
  });

  app.post('/api/v1/admin/products', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    const body = productCreateSchema.parse(request.body);
    const product = await createProduct(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ product });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/products/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    const body = productUpdateSchema.parse(request.body);
    const product = await updateProduct(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ product });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/products/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    await deleteProduct(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Variants ----------------
  app.post('/api/v1/admin/variants', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    const body = variantCreateSchema.parse(request.body);
    const variant = await createVariant(app.db, body, buildAuditMeta(request, auth));
    return reply.status(201).send({ variant });
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/variants/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    const body = variantUpdateSchema.parse(request.body);
    const variant = await updateVariant(app.db, request.params.id, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ variant });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/admin/variants/:id', async (request, reply) => {
    const auth = assertPermission(request.auth, 'catalog:write');
    await deleteVariant(app.db, request.params.id, buildAuditMeta(request, auth));
    return reply.status(200).send({ ok: true });
  });

  // ---------------- Branch Inventory (Branch-Scoped) ----------------
  app.get<{
    Querystring: { branchId?: string; variantId?: string; lowStockOnly?: string };
  }>('/api/v1/admin/inventory', async (request, reply) => {
    const auth = assertPermission(request.auth, 'inventory:read');
    let targetBranchId = request.query.branchId;

    const hasGlobalAdminRole = auth.user.roles.some(
      (r) => !r.isBranchScoped && r.slug !== 'customer' && r.slug !== 'guest' && r.slug !== 'courier'
    );

    if (targetBranchId) {
      assertBranchAccess(auth, targetBranchId);
    } else if (!hasGlobalAdminRole) {
      const assigned = auth.user.branchId ?? auth.user.roles.find((r) => r.branchId)?.branchId;
      if (!assigned) {
        throw new AppError(403, ErrorCodes.BRANCH_SCOPE_DENIED, 'No branch assigned to user');
      }
      targetBranchId = assigned;
    }

    const inventory = await listBranchInventory(app.db, {
      branchId: targetBranchId,
      variantId: request.query.variantId,
      lowStockOnly: request.query.lowStockOnly === 'true' || request.query.lowStockOnly === '1',
    });
    return reply.status(200).send({ inventory });
  });

  app.put('/api/v1/admin/inventory', async (request, reply) => {
    const auth = assertPermission(request.auth, 'inventory:adjust');
    const body = inventoryUpsertSchema.parse(request.body);
    assertBranchAccess(auth, body.branchId);
    const item = await adjustBranchInventory(app.db, body, buildAuditMeta(request, auth));
    return reply.status(200).send({ item });
  });
}
