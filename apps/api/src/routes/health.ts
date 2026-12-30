import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/health', async (_request, reply) => {
    const dbOk = await app.db.ping();
    return reply.status(dbOk ? 200 : 503).send({
      status: dbOk ? 'ok' : 'degraded',
      dbDialect: app.db.dialect,
      timestamp: new Date().toISOString(),
    });
  });
}
