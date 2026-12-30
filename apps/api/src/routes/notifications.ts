import type { FastifyInstance } from 'fastify';
import { assertAuthenticated } from '../security/rbac.js';
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notifications.js';

export async function notificationsRoutes(app: FastifyInstance): Promise<void> {
  app.get<{
    Querystring: { unreadOnly?: string; limit?: string; offset?: string };
  }>('/api/v1/notifications', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const result = await listUserNotifications(app.db, auth.user.id, {
      unreadOnly: request.query.unreadOnly === 'true',
      limit: request.query.limit ? Number(request.query.limit) : 30,
      offset: request.query.offset ? Number(request.query.offset) : 0,
    });
    return reply.status(200).send(result);
  });

  app.post<{ Params: { id: string } }>(
    '/api/v1/notifications/:id/read',
    async (request, reply) => {
      const auth = assertAuthenticated(request.auth);
      const notification = await markNotificationRead(app.db, request.params.id, auth.user.id);
      return reply.status(200).send({ notification });
    }
  );

  app.post('/api/v1/notifications/read-all', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const updated = await markAllNotificationsRead(app.db, auth.user.id);
    return reply.status(200).send({ updated });
  });
}
