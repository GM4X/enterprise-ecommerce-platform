import type { FastifyInstance, FastifyRequest } from 'fastify';
import { assertAuthenticated } from '../security/rbac.js';
import { GUEST_CART_COOKIE_NAME } from '../security/sessions.js';
import type { CartIdentity } from '../services/cart.js';
import {
  checkoutQuoteSchema,
  getCheckoutQuote,
  placeOrder,
  placeOrderSchema,
} from '../services/checkout.js';

function getIdentity(request: FastifyRequest): CartIdentity {
  if (request.auth) {
    const auth = assertAuthenticated(request.auth);
    return {
      userId: auth.user.id,
      guestToken: null,
    };
  }
  const headerToken = request.headers['x-guest-token'];
  const cookieToken = request.cookies?.[GUEST_CART_COOKIE_NAME];
  const guestToken =
    typeof headerToken === 'string' && headerToken.trim()
      ? headerToken.trim()
      : typeof cookieToken === 'string' && cookieToken.trim()
        ? cookieToken.trim()
        : null;

  return {
    userId: null,
    guestToken,
  };
}

export async function checkoutRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/v1/checkout/quote', async (request, reply) => {
    const identity = getIdentity(request);
    const body = checkoutQuoteSchema.parse(request.body);
    const quote = await getCheckoutQuote(app.db, identity, body);
    return reply.status(200).send({ quote });
  });

  app.post(
    '/api/v1/checkout/place-order',
    {
      config: {
        rateLimit: {
          max: app.config.nodeEnv === 'test' ? 1000 : 40,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const identity = getIdentity(request);
      const body = placeOrderSchema.parse(request.body);
      const headerKey =
        typeof request.headers['idempotency-key'] === 'string'
          ? request.headers['idempotency-key']
          : undefined;

      const result = await placeOrder(app.db, app.config, {
        identity,
        input: body,
        headerIdempotencyKey: headerKey,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });

      return reply.status(result.idempotentReplay ? 200 : 201).send(result);
    }
  );
}
