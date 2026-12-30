import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCodes } from '@ecommerce/shared';
import { assertAnyPermission } from '../security/rbac.js';
import { getBusinessProfile, listBranches } from '../services/business.js';
import {
  buildCategoryTree,
  getProductBySlug,
  listCategories,
  listProducts,
} from '../services/catalog.js';
import {
  getLiveThemeForStorefront,
  listBanners,
  verifyPreviewToken,
} from '../services/theme.js';

const productQuerySchema = z.object({
  categoryId: z.string().trim().optional(),
  categorySlug: z.string().trim().optional(),
  branchId: z.string().trim().optional(),
  q: z.string().trim().optional(),
  minPriceMinor: z.coerce.number().int().min(0).optional(),
  maxPriceMinor: z.coerce.number().int().min(0).optional(),
  featured: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true' || v === '1')),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'name']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export async function catalogRoutes(app: FastifyInstance): Promise<void> {
  app.get<{
    Querystring: { previewThemeId?: string; previewToken?: string };
  }>('/api/v1/bootstrap', async (request, reply) => {
    const { previewThemeId, previewToken } = request.query;

    let authorizedPreviewId: string | undefined;
    if (previewThemeId && previewThemeId.trim()) {
      const targetId = previewThemeId.trim();
      const validToken =
        typeof previewToken === 'string' &&
        previewToken.length > 0 &&
        verifyPreviewToken(previewToken, targetId, app.config.previewSigningSecret);

      if (!validToken) {
        if (!request.auth) {
          throw new AppError(
            403,
            ErrorCodes.FORBIDDEN,
            'Theme preview requires themes:read/themes:write permission or a valid previewToken'
          );
        }
        assertAnyPermission(request.auth, ['themes:read', 'themes:write']);
      }
      authorizedPreviewId = targetId;
    }

    const [businessProfile, branches, theme, categories, banners] = await Promise.all([
      getBusinessProfile(app.db),
      listBranches(app.db, { activeOnly: true }),
      getLiveThemeForStorefront(app.db, authorizedPreviewId),
      listCategories(app.db, { activeOnly: true }),
      listBanners(app.db, { activeOnly: true }),
    ]);

    return reply.status(200).send({
      businessProfile,
      branches,
      theme,
      categories,
      categoryTree: buildCategoryTree(categories),
      banners,
    });
  });

  app.get('/api/v1/branches', async (_request, reply) => {
    const branches = await listBranches(app.db, { activeOnly: true });
    return reply.status(200).send({ branches });
  });

  app.get('/api/v1/categories', async (_request, reply) => {
    const categories = await listCategories(app.db, { activeOnly: true });
    return reply.status(200).send({
      categories,
      tree: buildCategoryTree(categories),
    });
  });

  app.get('/api/v1/products', async (request, reply) => {
    const query = productQuerySchema.parse(request.query);
    const result = await listProducts(app.db, {
      ...query,
      status: 'active',
    });
    return reply.status(200).send(result);
  });

  app.get<{
    Params: { slug: string };
    Querystring: { branchId?: string };
  }>('/api/v1/products/:slug', async (request, reply) => {
    const product = await getProductBySlug(app.db, request.params.slug, {
      branchId: request.query.branchId,
      includeDraft: false,
    });
    return reply.status(200).send({ product });
  });

  app.get<{
    Querystring: { placement?: 'hero' | 'mid' | 'promo_strip' };
  }>('/api/v1/banners', async (request, reply) => {
    const placement = request.query.placement;
    if (placement && !['hero', 'mid', 'promo_strip'].includes(placement)) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Invalid banner placement');
    }
    const banners = await listBanners(app.db, {
      activeOnly: true,
      placement,
    });
    return reply.status(200).send({ banners });
  });
}
