import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { AppError, ErrorCodes } from '@ecommerce/shared';
import type { AppConfig } from './config/env.js';
import type { DbClient } from './db/client.js';
import type { StorageAdapter } from './integrations/storage/types.js';
import { verifyCsrfForRequest } from './security/csrf.js';
import {
  SESSION_COOKIE_NAME,
  resolveSessionByRawToken,
  type ResolvedAuthContext,
} from './security/sessions.js';
import { registerAllRoutes } from './routes/index.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DbClient;
    config: AppConfig;
    storage: StorageAdapter;
  }
  interface FastifyRequest {
    auth: ResolvedAuthContext | null;
  }
}

export interface BuildServerOptions {
  db: DbClient;
  config: AppConfig;
  storage: StorageAdapter;
  logger?: boolean;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? options.config.nodeEnv !== 'test',
    trustProxy: true,
  });

  app.decorate('db', options.db);
  app.decorate('config', options.config);
  app.decorate('storage', options.storage);
  app.decorateRequest('auth', null);

  await app.register(cookie, {
    secret: options.config.sessionSecret,
  });

  await app.register(cors, {
    origin: options.config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Guest-Token',
      'X-Tracking-Token',
      'X-Order-Number',
      'Idempotency-Key',
      'X-Provider-Signature',
    ],
  });

  await app.register(multipart, {
    limits: {
      fileSize: 6 * 1024 * 1024, // 6MB transport cap so upload-validator returns 413 cleanly above 5MB
      files: 5,
    },
  });

  await app.register(rateLimit, {
    global: true,
    max: options.config.nodeEnv === 'test' ? 1000 : 300,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, context) => ({
      error: {
        code: ErrorCodes.RATE_LIMITED,
        message: `Rate limit exceeded, retry in ${Math.ceil(context.ttl / 1000)}s`,
      },
    }),
  });

  // Resolve session & enforce CSRF before route handlers
  app.addHook('preHandler', async (request) => {
    const rawSid = request.cookies?.[SESSION_COOKIE_NAME];
    if (typeof rawSid === 'string' && rawSid.length > 0) {
      request.auth = await resolveSessionByRawToken(app.db, rawSid);
    } else {
      request.auth = null;
    }

    verifyCsrfForRequest(request, request.auth?.csrfToken);
  });

  // Baseline security headers
  app.addHook('onSend', async (_request, reply, payload) => {
    if (!reply.hasHeader('X-Content-Type-Options')) {
      reply.header('X-Content-Type-Options', 'nosniff');
    }
    if (!reply.hasHeader('X-Frame-Options')) {
      reply.header('X-Frame-Options', 'DENY');
    }
    if (!reply.hasHeader('Referrer-Policy')) {
      reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    }
    return payload;
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
    }

    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: ErrorCodes.VALIDATION_ERROR,
          message: 'Request validation failed',
          details: err.flatten(),
        },
      });
    }

    const fastifyErr = err as { statusCode?: number; code?: string; message?: string };
    if (fastifyErr.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.status(413).send({
        error: {
          code: ErrorCodes.UPLOAD_TOO_LARGE,
          message: 'Uploaded file exceeds maximum allowed size',
        },
      });
    }

    if (fastifyErr.statusCode && fastifyErr.statusCode < 500) {
      return reply.status(fastifyErr.statusCode).send({
        error: {
          code: fastifyErr.code ?? ErrorCodes.VALIDATION_ERROR,
          message: fastifyErr.message ?? 'Bad request',
        },
      });
    }

    app.log.error(err);
    return reply.status(500).send({
      error: {
        code: ErrorCodes.INTERNAL_ERROR,
        message:
          options.config.nodeEnv === 'production'
            ? 'Internal server error'
            : (fastifyErr.message ?? 'Internal server error'),
      },
    });
  });

  await registerAllRoutes(app);

  const serverDir = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(serverDir, '../../web/dist');
  const hasWebDist = fs.existsSync(path.join(webDistDir, 'index.html'));

  if (hasWebDist) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/') || request.url === '/api') {
      return reply.status(404).send({
        error: {
          code: ErrorCodes.NOT_FOUND,
          message: 'API route not found',
        },
      });
    }

    if (hasWebDist && (request.method === 'GET' || request.method === 'HEAD')) {
      return reply.sendFile('index.html');
    }

    return reply.status(404).send({
      error: {
        code: ErrorCodes.NOT_FOUND,
        message: 'Route not found',
      },
    });
  });

  return app;
}
