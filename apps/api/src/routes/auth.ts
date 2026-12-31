import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  AppError,
  ErrorCodes,
  addMinutesIso,
  isExpired,
  loginSchema,
  mfaCodeSchema,
  mfaRecoverSchema,
  nowIso,
  registerSchema,
} from '@ecommerce/shared';
import { writeAuditLog } from '../security/audit.js';
import { hashPassword, verifyPassword } from '../security/argon2.js';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from '../security/mfa.js';
import { assertAuthenticated } from '../security/rbac.js';
import {
  GUEST_CART_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createSession,
  determineInitialMfaState,
  loadUserRolesAndPermissions,
  mergeGuestCartOnAuth,
  revokeSession,
} from '../security/sessions.js';

function getGuestCartToken(request: FastifyRequest): string | undefined {
  const header = request.headers['x-guest-token'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const cookie = request.cookies?.[GUEST_CART_COOKIE_NAME];
  if (typeof cookie === 'string' && cookie.trim()) return cookie.trim();
  return undefined;
}

function setSessionCookie(
  reply: FastifyReply,
  rawToken: string,
  expiresAtIso: string,
  isProd: boolean
): void {
  reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    expires: new Date(expiresAtIso),
  });
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/v1/auth/register',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = registerSchema.parse(request.body);
      const email = body.email ? body.email.toLowerCase() : null;
      const phone = body.phone ?? null;

      if (email) {
        const existingEmail = await app.db.get<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(email) = ?',
          [email]
        );
        if (existingEmail) {
          throw new AppError(409, ErrorCodes.EMAIL_OR_PHONE_EXISTS, 'Email is already registered');
        }
      }
      if (phone) {
        const existingPhone = await app.db.get<{ id: string }>(
          'SELECT id FROM users WHERE phone = ?',
          [phone]
        );
        if (existingPhone) {
          throw new AppError(409, ErrorCodes.EMAIL_OR_PHONE_EXISTS, 'Phone is already registered');
        }
      }

      const customerRole = await app.db.get<{ id: string }>(
        "SELECT id FROM roles WHERE slug = 'customer'"
      );
      if (!customerRole) {
        throw new AppError(500, ErrorCodes.INTERNAL_ERROR, 'Customer role is not seeded');
      }

      const userId = crypto.randomUUID();
      const passwordHash = hashPassword(body.password);
      const now = nowIso();
      const guestToken = getGuestCartToken(request);

      const sessionData = await app.db.transaction(async (tx) => {
        await tx.run(
          `INSERT INTO users (
            id, email, phone, full_name, password_hash, preferred_locale,
            status, mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json,
            branch_id, failed_login_attempts, locked_until, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, NULL, NULL, NULL, 0, NULL, ?, ?)`,
          [userId, email, phone, body.fullName, passwordHash, body.preferredLocale, false, now, now]
        );

        await tx.run(
          `INSERT INTO user_roles (id, user_id, role_id, branch_id, assigned_by, created_at)
           VALUES (?, ?, ?, NULL, NULL, ?)`,
          [crypto.randomUUID(), userId, customerRole.id, now]
        );

        await tx.run(
          `INSERT INTO loyalty_accounts (id, user_id, points_balance, lifetime_earned, lifetime_redeemed, updated_at)
           VALUES (?, ?, 0, 0, 0, ?)`,
          [crypto.randomUUID(), userId, now]
        );

        await mergeGuestCartOnAuth(tx, userId, guestToken);

        const sess = await createSession(tx, app.config, {
          userId,
          mfaState: 'verified',
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });

        await writeAuditLog(tx, {
          actorUserId: userId,
          effectiveUserId: userId,
          action: 'auth.register',
          resourceType: 'user',
          resourceId: userId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
          after: { email, phone, preferredLocale: body.preferredLocale },
        });

        return sess;
      });

      const { roles, permissions } = await loadUserRolesAndPermissions(app.db, userId);
      setSessionCookie(
        reply,
        sessionData.rawToken,
        sessionData.expiresAt,
        app.config.nodeEnv === 'production'
      );

      return reply.status(201).send({
        user: {
          id: userId,
          email,
          phone,
          fullName: body.fullName,
          preferredLocale: body.preferredLocale,
          status: 'active',
          mfaEnabled: false,
          mfaState: 'verified',
          branchId: null,
          roles,
          permissions,
          impersonation: null,
        },
        csrfToken: sessionData.csrfToken,
        mfaState: 'verified',
      });
    }
  );

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = loginSchema.parse(request.body);
      const idNormalized = body.identifier.trim().toLowerCase();

      const user = await app.db.get<{
        id: string;
        email: string | null;
        phone: string | null;
        full_name: string;
        password_hash: string;
        preferred_locale: 'ar' | 'en';
        status: 'active' | 'suspended' | 'locked';
        mfa_enabled: number | boolean;
        branch_id: string | null;
        failed_login_attempts: number;
        locked_until: string | null;
      }>(
        `SELECT id, email, phone, full_name, password_hash, preferred_locale,
                status, mfa_enabled, branch_id, failed_login_attempts, locked_until
         FROM users
         WHERE LOWER(email) = ? OR phone = ?`,
        [idNormalized, body.identifier.trim()]
      );

      if (!user) {
        throw new AppError(401, ErrorCodes.INVALID_CREDENTIALS, 'Invalid email/phone or password');
      }

      if (user.status === 'suspended') {
        throw new AppError(403, ErrorCodes.ACCOUNT_SUSPENDED, 'Account has been suspended');
      }

      if (user.status === 'locked' || (user.locked_until && !isExpired(user.locked_until))) {
        throw new AppError(
          423,
          ErrorCodes.ACCOUNT_LOCKED,
          'Account is temporarily locked due to failed login attempts'
        );
      }

      const validPassword = verifyPassword(body.password, user.password_hash);
      if (!validPassword) {
        const nextAttempts = user.failed_login_attempts + 1;
        const shouldLock = nextAttempts >= app.config.loginMaxAttempts;
        const lockedUntil = shouldLock ? addMinutesIso(app.config.loginLockoutMinutes) : null;

        await app.db.transaction(async (tx) => {
          await tx.run(
            `UPDATE users
             SET failed_login_attempts = ?, locked_until = ?, updated_at = ?
             WHERE id = ?`,
            [nextAttempts, lockedUntil, nowIso(), user.id]
          );
          await writeAuditLog(tx, {
            actorUserId: user.id,
            effectiveUserId: user.id,
            action: shouldLock ? 'auth.account_locked' : 'auth.login_failed',
            resourceType: 'user',
            resourceId: user.id,
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] ?? null,
            after: { attempts: nextAttempts, lockedUntil },
          });
        });

        throw new AppError(401, ErrorCodes.INVALID_CREDENTIALS, 'Invalid email/phone or password');
      }

      const { roles, permissions } = await loadUserRolesAndPermissions(app.db, user.id);
      const mfaState = determineInitialMfaState(
        roles.map((r) => r.slug),
        Boolean(user.mfa_enabled),
        app.config.enforceMfa
      );
      const guestToken = getGuestCartToken(request);

      const sessionData = await app.db.transaction(async (tx) => {
        await tx.run(
          `UPDATE users
           SET failed_login_attempts = 0, locked_until = NULL, updated_at = ?
           WHERE id = ?`,
          [nowIso(), user.id]
        );

        await mergeGuestCartOnAuth(tx, user.id, guestToken);

        const sess = await createSession(tx, app.config, {
          userId: user.id,
          mfaState,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
          deviceLabel: body.deviceLabel ?? null,
        });

        await writeAuditLog(tx, {
          actorUserId: user.id,
          effectiveUserId: user.id,
          action: 'auth.login',
          resourceType: 'session',
          resourceId: sess.sessionId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
          after: { mfaState },
        });

        return sess;
      });

      setSessionCookie(
        reply,
        sessionData.rawToken,
        sessionData.expiresAt,
        app.config.nodeEnv === 'production'
      );

      return reply.status(200).send({
        user: {
          id: user.id,
          email: user.email,
          phone: user.phone,
          fullName: user.full_name,
          preferredLocale: user.preferred_locale,
          status: user.status,
          mfaEnabled: Boolean(user.mfa_enabled),
          mfaState,
          branchId: user.branch_id,
          roles,
          permissions,
          impersonation: null,
        },
        csrfToken: sessionData.csrfToken,
        mfaState,
      });
    }
  );

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const auth = assertAuthenticated(request.auth, { allowPendingMfa: true });
    await app.db.transaction(async (tx) => {
      await revokeSession(tx, auth.sessionId, auth.user.id);
      await writeAuditLog(tx, {
        actorUserId: auth.user.impersonation?.impersonatorUserId ?? auth.user.id,
        effectiveUserId: auth.user.id,
        impersonationId: auth.user.impersonation?.impersonationId ?? null,
        action: 'auth.logout',
        resourceType: 'session',
        resourceId: auth.sessionId,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
    });

    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.status(200).send({ ok: true });
  });

  app.get('/api/v1/auth/me', async (request, reply) => {
    const auth = assertAuthenticated(request.auth, { allowPendingMfa: true });
    return reply.status(200).send({
      user: auth.user,
      csrfToken: auth.csrfToken,
    });
  });

  app.get('/api/v1/auth/csrf', async (request, reply) => {
    if (!request.auth) {
      return reply.status(200).send({ csrfToken: null });
    }
    return reply.status(200).send({ csrfToken: request.auth.csrfToken });
  });

  app.post('/api/v1/auth/mfa/setup', async (request, reply) => {
    const auth = assertAuthenticated(request.auth, { allowPendingMfa: true });
    if (auth.user.mfaEnabled) {
      throw new AppError(409, ErrorCodes.MFA_ALREADY_ENABLED, 'MFA is already enabled');
    }

    const secretBase32 = generateTotpSecret();
    const encrypted = encryptMfaSecret(secretBase32, app.config.encryptionKeyBytes);
    const label = auth.user.email ?? auth.user.phone ?? auth.user.id;
    const otpauthUri = buildOtpAuthUri(label, secretBase32);

    await app.db.run('UPDATE users SET mfa_secret_enc = ?, updated_at = ? WHERE id = ?', [
      encrypted,
      nowIso(),
      auth.user.id,
    ]);

    return reply.status(200).send({
      secretBase32,
      otpauthUri,
    });
  });

  app.post('/api/v1/auth/mfa/enable', async (request, reply) => {
    const auth = assertAuthenticated(request.auth, { allowPendingMfa: true });
    const body = mfaCodeSchema.parse(request.body);

    const row = await app.db.get<{
      mfa_enabled: number | boolean;
      mfa_secret_enc: string | null;
    }>('SELECT mfa_enabled, mfa_secret_enc FROM users WHERE id = ?', [auth.user.id]);

    if (!row || !row.mfa_secret_enc) {
      throw new AppError(400, ErrorCodes.MFA_NOT_ENABLED, 'Run /auth/mfa/setup first');
    }
    if (row.mfa_enabled) {
      throw new AppError(409, ErrorCodes.MFA_ALREADY_ENABLED, 'MFA is already enabled');
    }

    const secretBase32 = decryptMfaSecret(row.mfa_secret_enc, app.config.encryptionKeyBytes);
    if (!verifyTotpCode(secretBase32, body.code)) {
      throw new AppError(401, ErrorCodes.MFA_INVALID_CODE, 'Invalid TOTP verification code');
    }

    const recovery = generateRecoveryCodes(app.config.sessionSecret, 8);

    await app.db.transaction(async (tx) => {
      await tx.run(
        `UPDATE users
         SET mfa_enabled = ?, mfa_recovery_hashes_json = ?, updated_at = ?
         WHERE id = ?`,
        [true, recovery.hashesJson, nowIso(), auth.user.id]
      );
      await tx.run("UPDATE sessions SET mfa_state = 'verified' WHERE id = ?", [auth.sessionId]);
      await writeAuditLog(tx, {
        actorUserId: auth.user.id,
        effectiveUserId: auth.user.id,
        action: 'auth.mfa_enabled',
        resourceType: 'user',
        resourceId: auth.user.id,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
    });

    return reply.status(200).send({
      enabled: true,
      mfaState: 'verified',
      recoveryCodes: recovery.plaintextCodes,
    });
  });

  app.post(
    '/api/v1/auth/mfa/verify',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const auth = assertAuthenticated(request.auth, { allowPendingMfa: true });
      const body = mfaCodeSchema.parse(request.body);

      const row = await app.db.get<{
        mfa_enabled: number | boolean;
        mfa_secret_enc: string | null;
      }>('SELECT mfa_enabled, mfa_secret_enc FROM users WHERE id = ?', [auth.user.id]);

      if (!row || !row.mfa_enabled || !row.mfa_secret_enc) {
        throw new AppError(400, ErrorCodes.MFA_NOT_ENABLED, 'MFA is not enabled on this account');
      }

      const secretBase32 = decryptMfaSecret(row.mfa_secret_enc, app.config.encryptionKeyBytes);
      if (!verifyTotpCode(secretBase32, body.code)) {
        throw new AppError(401, ErrorCodes.MFA_INVALID_CODE, 'Invalid TOTP verification code');
      }

      await app.db.transaction(async (tx) => {
        await tx.run("UPDATE sessions SET mfa_state = 'verified' WHERE id = ?", [auth.sessionId]);
        await writeAuditLog(tx, {
          actorUserId: auth.user.id,
          effectiveUserId: auth.user.id,
          action: 'auth.mfa_verified',
          resourceType: 'session',
          resourceId: auth.sessionId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
      });

      return reply.status(200).send({
        verified: true,
        mfaState: 'verified',
      });
    }
  );

  app.post(
    '/api/v1/auth/mfa/recover',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const auth = assertAuthenticated(request.auth, { allowPendingMfa: true });
      const body = mfaRecoverSchema.parse(request.body);

      const row = await app.db.get<{
        mfa_enabled: number | boolean;
        mfa_recovery_hashes_json: string | null;
      }>('SELECT mfa_enabled, mfa_recovery_hashes_json FROM users WHERE id = ?', [auth.user.id]);

      if (!row || !row.mfa_enabled) {
        throw new AppError(400, ErrorCodes.MFA_NOT_ENABLED, 'MFA is not enabled on this account');
      }

      const res = consumeRecoveryCode(
        body.recoveryCode,
        row.mfa_recovery_hashes_json,
        app.config.sessionSecret
      );
      if (!res.matched) {
        throw new AppError(401, ErrorCodes.MFA_INVALID_CODE, 'Invalid recovery code');
      }

      const remainingArr = JSON.parse(res.remainingHashesJson) as string[];

      await app.db.transaction(async (tx) => {
        await tx.run(
          'UPDATE users SET mfa_recovery_hashes_json = ?, updated_at = ? WHERE id = ?',
          [res.remainingHashesJson, nowIso(), auth.user.id]
        );
        await tx.run("UPDATE sessions SET mfa_state = 'verified' WHERE id = ?", [auth.sessionId]);
        await writeAuditLog(tx, {
          actorUserId: auth.user.id,
          effectiveUserId: auth.user.id,
          action: 'auth.mfa_recovered',
          resourceType: 'session',
          resourceId: auth.sessionId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
          after: { remainingRecoveryCodes: remainingArr.length },
        });
      });

      return reply.status(200).send({
        verified: true,
        mfaState: 'verified',
        remainingRecoveryCodesCount: remainingArr.length,
      });
    }
  );
}
