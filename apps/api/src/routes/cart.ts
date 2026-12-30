import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { addDaysIso } from '@ecommerce/shared';
import { assertAuthenticated } from '../security/rbac.js';
import { GUEST_CART_COOKIE_NAME, generateRandomToken } from '../security/sessions.js';
import {
  addCartItem,
  addCartItemSchema,
  applyCartCoupon,
  applyCouponSchema,
  getCart,
  removeCartItem,
  updateCartItem,
  updateCartItemSchema,
  type CartIdentity,
} from '../services/cart.js';

function resolveCartIdentity(
  request: FastifyRequest,
  reply: FastifyReply,
  createGuestIfMissing: boolean
): CartIdentity {
  if (request.auth) {
    const auth = assertAuthenticated(request.auth);
    return {
      userId: auth.user.id,
      guestToken: null,
    };
  }

  const headerToken = request.headers['x-guest-token'];
  let guestToken =
    typeof headerToken === 'string' && headerToken.trim().length > 0
      ? headerToken.trim()
      : null;

  if (!guestToken) {
    const cookieVal = request.cookies?.[GUEST_CART_COOKIE_NAME];
    if (typeof cookieVal === 'string' && cookieVal.trim().length > 0) {
      guestToken = cookieVal.trim();
    }
  }

  if (!guestToken && createGuestIfMissing) {
    guestToken = generateRandomToken(24);
    reply.setCookie(GUEST_CART_COOKIE_NAME, guestToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      expires: new Date(addDaysIso(14)),
    });
  }

  return {
    userId: null,
    guestToken,
  };
}

export async function cartRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { branchId?: string } }>(
    '/api/v1/cart',
    async (request, reply) => {
      const identity = resolveCartIdentity(request, reply, true);
      const cart = await getCart(app.db, identity, request.query.branchId);
      return reply.status(200).send({ cart });
    }
  );

  app.post('/api/v1/cart/items', async (request, reply) => {
    const identity = resolveCartIdentity(request, reply, true);
    const body = addCartItemSchema.parse(request.body);
    const cart = await addCartItem(app.db, identity, body);
    return reply.status(200).send({ cart });
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/cart/items/:id',
    async (request, reply) => {
      const identity = resolveCartIdentity(request, reply, false);
      const body = updateCartItemSchema.parse(request.body);
      const cart = await updateCartItem(app.db, identity, request.params.id, body);
      return reply.status(200).send({ cart });
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/cart/items/:id',
    async (request, reply) => {
      const identity = resolveCartIdentity(request, reply, false);
      const cart = await removeCartItem(app.db, identity, request.params.id);
      return reply.status(200).send({ cart });
    }
  );

  app.post('/api/v1/cart/coupon', async (request, reply) => {
    const identity = resolveCartIdentity(request, reply, true);
    const body = applyCouponSchema.parse(request.body);
    const cart = await applyCartCoupon(app.db, identity, body);
    return reply.status(200).send({ cart });
  });
}
