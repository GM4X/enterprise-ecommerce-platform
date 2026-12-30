import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { AppError, ErrorCodes } from '@ecommerce/shared';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function getPathWithoutQuery(url: string): string {
  const qIdx = url.indexOf('?');
  return qIdx === -1 ? url : url.slice(0, qIdx);
}

export function isCsrfExemptPath(url: string): boolean {
  const pathname = getPathWithoutQuery(url);
  if (pathname === '/api/v1/auth/login' || pathname === '/api/v1/auth/register') {
    return true;
  }
  if (pathname.startsWith('/api/v1/webhooks/payments/')) {
    return true;
  }
  return false;
}

/**
 * Enforces X-CSRF-Token matching session.csrfToken on all state-changing requests
 * that carry an active authenticated session (including POST /api/v1/auth/logout).
 */
export function verifyCsrfForRequest(
  request: FastifyRequest,
  expectedCsrfToken: string | null | undefined
): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return;
  }
  if (isCsrfExemptPath(request.url)) {
    return;
  }
  if (!expectedCsrfToken) {
    // Unauthenticated guest mutation (no valid sid session)
    return;
  }

  const headerVal = request.headers['x-csrf-token'];
  const provided = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (!provided || typeof provided !== 'string') {
    throw new AppError(403, ErrorCodes.CSRF_INVALID, 'Missing X-CSRF-Token header');
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedCsrfToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError(403, ErrorCodes.CSRF_INVALID, 'Invalid X-CSRF-Token header');
  }
}
