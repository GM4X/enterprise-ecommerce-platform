import type { FastifyInstance, FastifyRequest } from 'fastify';
import { assertAuthenticated } from '../security/rbac.js';
import { listOrderMessages, postOrderMessage } from '../services/messaging.js';
import { getOrderDetailForTracking, listCustomerOrders } from '../services/oms.js';
import { generateInvoicePdf, generatePackingSlipPdf } from '../services/pdf-docs.js';
import { createReturnRequest } from '../services/returns.js';

function extractTrackingToken(
  request: FastifyRequest<{ Querystring?: { token?: string; trackingToken?: string } }>
): string | null {
  const q = request.query?.token ?? request.query?.trackingToken;
  if (typeof q === 'string' && q.trim()) return q.trim();
  const h = request.headers['x-tracking-token'];
  if (typeof h === 'string' && h.trim()) return h.trim();
  return null;
}

export async function ordersRoutes(app: FastifyInstance): Promise<void> {
  app.get<{
    Querystring: { page?: string; limit?: string };
  }>('/api/v1/orders', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const page = request.query.page ? Number(request.query.page) : 1;
    const limit = request.query.limit ? Number(request.query.limit) : 20;
    const result = await listCustomerOrders(app.db, auth.user.id, { page, limit });
    return reply.status(200).send(result);
  });

  app.get<{
    Params: { orderNumber: string };
    Querystring: { token?: string; trackingToken?: string };
  }>('/api/v1/orders/:orderNumber/track', async (request, reply) => {
    const trackingToken = extractTrackingToken(request);
    const detail = await getOrderDetailForTracking(app.db, request.params.orderNumber, {
      auth: request.auth,
      trackingToken,
    });
    return reply.status(200).send(detail);
  });

  app.get<{
    Params: { orderNumber: string };
    Querystring: { token?: string; trackingToken?: string };
  }>('/api/v1/orders/:orderNumber/messages', async (request, reply) => {
    const trackingToken = extractTrackingToken(request);
    const messages = await listOrderMessages(app.db, request.params.orderNumber, {
      auth: request.auth,
      trackingToken,
    });
    return reply.status(200).send({ messages });
  });

  app.post<{
    Params: { orderNumber: string };
    Querystring: { token?: string; trackingToken?: string };
  }>('/api/v1/orders/:orderNumber/messages', async (request, reply) => {
    const trackingToken = extractTrackingToken(request);
    const message = await postOrderMessage(app.db, request.params.orderNumber, request.body, {
      auth: request.auth,
      trackingToken,
    });
    return reply.status(201).send({ message });
  });

  app.get<{
    Params: { orderNumber: string };
    Querystring: { token?: string; trackingToken?: string };
  }>('/api/v1/orders/:orderNumber/invoice.pdf', async (request, reply) => {
    const trackingToken = extractTrackingToken(request);
    const { buffer, filename } = await generateInvoicePdf(app.db, request.params.orderNumber, {
      auth: request.auth,
      trackingToken,
    });

    reply.header('Content-Type', 'application/pdf');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    return reply.status(200).send(buffer);
  });

  app.get<{
    Params: { orderNumber: string };
    Querystring: { token?: string; trackingToken?: string };
  }>('/api/v1/orders/:orderNumber/packing-slip.pdf', async (request, reply) => {
    const trackingToken = extractTrackingToken(request);
    const { buffer, filename } = await generatePackingSlipPdf(app.db, request.params.orderNumber, {
      auth: request.auth,
      trackingToken,
    });

    reply.header('Content-Type', 'application/pdf');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    return reply.status(200).send(buffer);
  });

  app.post<{
    Params: { orderNumber: string };
    Querystring: { token?: string; trackingToken?: string };
  }>('/api/v1/orders/:orderNumber/returns', async (request, reply) => {
    const trackingToken = extractTrackingToken(request);
    const created = await createReturnRequest(app.db, request.params.orderNumber, request.body, {
      auth: request.auth,
      trackingToken,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
    });
    return reply.status(201).send({ returnRequest: created });
  });
}
