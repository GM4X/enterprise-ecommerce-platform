import crypto from 'node:crypto';
import { AppError, ErrorCodes, addMinutesIso, nowIso } from '@ecommerce/shared';
import type { AppConfig } from '../config/env.js';
import type { DbClient } from '../db/client.js';
import { writeAuditLog } from './audit.js';
import { assertPermission, hasRole } from './rbac.js';
import { createSession, revokeSession, type ResolvedAuthContext } from './sessions.js';

export async function startImpersonation(
  db: DbClient,
  config: AppConfig,
  actorAuth: ResolvedAuthContext,
  params: {
    targetUserId: string;
    reason: string;
    ttlMinutes?: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
): Promise<{
  impersonationId: string;
  sessionId: string;
  rawToken: string;
  csrfToken: string;
  expiresAt: string;
}> {
  // Hard Guard 1: Prevent nested impersonation
  if (actorAuth.user.impersonation) {
    throw new AppError(
      403,
      ErrorCodes.NESTED_IMPERSONATION_FORBIDDEN,
      'Nested impersonation is strictly forbidden'
    );
  }

  assertPermission(actorAuth, 'impersonation:start');

  if (params.targetUserId === actorAuth.user.id) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Cannot impersonate yourself');
  }

  const targetUser = await db.get<{
    id: string;
    full_name: string;
    status: string;
  }>('SELECT id, full_name, status FROM users WHERE id = ?', [params.targetUserId]);

  if (!targetUser) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Target user not found');
  }
  if (targetUser.status !== 'active') {
    throw new AppError(409, ErrorCodes.CONFLICT, 'Cannot impersonate an inactive user');
  }

  // Hard Guard 2: Prevent impersonating another super_admin
  const targetSuperAdmin = await db.get<{ slug: string }>(
    `SELECT r.slug
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ? AND r.slug = 'super_admin'`,
    [targetUser.id]
  );

  if (targetSuperAdmin || !hasRole(actorAuth, 'super_admin')) {
    if (targetSuperAdmin) {
      throw new AppError(
        403,
        ErrorCodes.CANNOT_IMPERSONATE_SUPER_ADMIN,
        'Impersonating another super_admin is strictly forbidden'
      );
    }
    throw new AppError(403, ErrorCodes.FORBIDDEN, 'Only super_admin can impersonate users');
  }

  const ttl = Math.min(
    Math.max(params.ttlMinutes ?? config.impersonationMaxMinutes, 5),
    config.impersonationMaxMinutes
  );
  const startedAt = nowIso();
  const expiresAt = addMinutesIso(ttl);
  const impersonationId = crypto.randomUUID();

  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO impersonation_sessions (
        id, actor_user_id, target_user_id, reason, started_at, expires_at, ended_at, ended_by
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`,
      [impersonationId, actorAuth.user.id, targetUser.id, params.reason, startedAt, expiresAt]
    );

    const sess = await createSession(tx, config, {
      userId: targetUser.id,
      mfaState: 'verified',
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      deviceLabel: `impersonation:${actorAuth.user.id}`,
      impersonatorUserId: actorAuth.user.id,
      impersonationId,
      expiresAt,
    });

    await writeAuditLog(tx, {
      actorUserId: actorAuth.user.id,
      effectiveUserId: targetUser.id,
      impersonationId,
      action: 'impersonation.start',
      resourceType: 'impersonation_session',
      resourceId: impersonationId,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      after: {
        reason: params.reason,
        expiresAt,
        targetUserId: targetUser.id,
      },
    });

    return {
      impersonationId,
      sessionId: sess.sessionId,
      rawToken: sess.rawToken,
      csrfToken: sess.csrfToken,
      expiresAt,
    };
  });
}

export async function stopImpersonation(
  db: DbClient,
  currentAuth: ResolvedAuthContext,
  meta: { ipAddress?: string | null; userAgent?: string | null }
): Promise<void> {
  const imp = currentAuth.user.impersonation;
  if (!imp) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Session is not currently impersonating');
  }

  await db.transaction(async (tx) => {
    await tx.run(
      'UPDATE impersonation_sessions SET ended_at = ?, ended_by = ? WHERE id = ? AND ended_at IS NULL',
      [nowIso(), imp.impersonatorUserId, imp.impersonationId]
    );
    await revokeSession(tx, currentAuth.sessionId, imp.impersonatorUserId);
    await writeAuditLog(tx, {
      actorUserId: imp.impersonatorUserId,
      effectiveUserId: currentAuth.user.id,
      impersonationId: imp.impersonationId,
      action: 'impersonation.stop',
      resourceType: 'impersonation_session',
      resourceId: imp.impersonationId,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    });
  });
}
