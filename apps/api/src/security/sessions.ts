import crypto from 'node:crypto';
import {
  SENSITIVE_MFA_ROLES,
  addHoursIso,
  isExpired,
  nowIso,
  type AuthUserDTO,
  type Locale,
  type MfaState,
  type SystemRoleSlug,
  type UserStatus,
} from '@ecommerce/shared';
import type { DbExecutor } from '../db/client.js';
import type { AppConfig } from '../config/env.js';

export const SESSION_COOKIE_NAME = 'sid';
export const GUEST_CART_COOKIE_NAME = 'guest_cart';

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export interface SessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  csrf_token: string;
  ip_address: string | null;
  user_agent: string | null;
  device_label: string | null;
  mfa_state: MfaState;
  impersonator_user_id: string | null;
  impersonation_id: string | null;
  expires_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  last_seen_at: string;
  created_at: string;
}

export interface ResolvedAuthContext {
  sessionId: string;
  csrfToken: string;
  mfaState: MfaState;
  user: AuthUserDTO;
}

export async function loadUserRolesAndPermissions(
  db: DbExecutor,
  userId: string
): Promise<{
  roles: AuthUserDTO['roles'];
  permissions: string[];
}> {
  const roleRows = await db.query<{
    id: string;
    slug: string;
    name_en: string;
    name_ar: string;
    branch_id: string | null;
    is_branch_scoped: number | boolean;
  }>(
    `SELECT r.id, r.slug, r.name_en, r.name_ar, ur.branch_id, r.is_branch_scoped
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ?`,
    [userId]
  );

  const permRows = await db.query<{ code: string }>(
    `SELECT DISTINCT p.code
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = ?
     ORDER BY p.code ASC`,
    [userId]
  );

  return {
    roles: roleRows.map((r) => ({
      id: r.id,
      slug: r.slug,
      nameEn: r.name_en,
      nameAr: r.name_ar,
      branchId: r.branch_id,
      isBranchScoped: Boolean(r.is_branch_scoped),
    })),
    permissions: permRows.map((p) => p.code),
  };
}

export function determineInitialMfaState(
  roleSlugs: string[],
  userMfaEnabled: boolean,
  enforceMfa = false
): MfaState {
  if (!enforceMfa) {
    return 'verified';
  }
  const requiresMfa = roleSlugs.some((slug) =>
    (SENSITIVE_MFA_ROLES as readonly string[]).includes(slug as SystemRoleSlug)
  );
  if (userMfaEnabled) {
    return 'pending_verify';
  }
  if (requiresMfa) {
    return 'pending_setup';
  }
  return 'verified';
}

export async function createSession(
  tx: DbExecutor,
  config: AppConfig,
  params: {
    userId: string;
    mfaState: MfaState;
    ipAddress?: string | null;
    userAgent?: string | null;
    deviceLabel?: string | null;
    impersonatorUserId?: string | null;
    impersonationId?: string | null;
    expiresAt?: string;
  }
): Promise<{
  sessionId: string;
  rawToken: string;
  csrfToken: string;
  expiresAt: string;
}> {
  const sessionId = crypto.randomUUID();
  const rawToken = generateRandomToken(32);
  const tokenHash = hashSessionToken(rawToken);
  const csrfToken = generateRandomToken(24);
  const now = nowIso();
  const expiresAt = params.expiresAt ?? addHoursIso(config.sessionTtlHours);

  await tx.run(
    `INSERT INTO sessions (
      id, user_id, token_hash, csrf_token,
      ip_address, user_agent, device_label,
      mfa_state, impersonator_user_id, impersonation_id,
      expires_at, revoked_at, revoked_by, last_seen_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
    [
      sessionId,
      params.userId,
      tokenHash,
      csrfToken,
      params.ipAddress ?? null,
      params.userAgent ?? null,
      params.deviceLabel ?? null,
      params.mfaState,
      params.impersonatorUserId ?? null,
      params.impersonationId ?? null,
      expiresAt,
      now,
      now,
    ]
  );

  return { sessionId, rawToken, csrfToken, expiresAt };
}

export async function resolveSessionByRawToken(
  db: DbExecutor,
  rawToken: string
): Promise<ResolvedAuthContext | null> {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);

  const session = await db.get<SessionRecord>(
    'SELECT * FROM sessions WHERE token_hash = ?',
    [tokenHash]
  );
  if (!session) return null;
  if (session.revoked_at) return null;
  if (isExpired(session.expires_at)) return null;

  const user = await db.get<{
    id: string;
    email: string | null;
    phone: string | null;
    full_name: string;
    preferred_locale: Locale;
    status: UserStatus;
    mfa_enabled: number | boolean;
    branch_id: string | null;
  }>(
    `SELECT id, email, phone, full_name, preferred_locale, status, mfa_enabled, branch_id
     FROM users WHERE id = ?`,
    [session.user_id]
  );

  if (!user || user.status !== 'active') {
    return null;
  }

  let impersonation: AuthUserDTO['impersonation'] = null;
  if (session.impersonation_id && session.impersonator_user_id) {
    const imp = await db.get<{
      id: string;
      actor_user_id: string;
      reason: string;
      expires_at: string;
      ended_at: string | null;
    }>('SELECT * FROM impersonation_sessions WHERE id = ?', [session.impersonation_id]);

    if (!imp || imp.ended_at || isExpired(imp.expires_at)) {
      await db.run('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [
        nowIso(),
        session.id,
      ]);
      return null;
    }

    const impersonator = await db.get<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = ?',
      [session.impersonator_user_id]
    );
    impersonation = {
      impersonationId: imp.id,
      impersonatorUserId: imp.actor_user_id,
      impersonatorName: impersonator?.full_name ?? 'Super Admin',
      reason: imp.reason,
      expiresAt: imp.expires_at,
    };
  }

  const { roles, permissions } = await loadUserRolesAndPermissions(db, user.id);

  // Update last_seen_at asynchronously/cleanly without failing read
  await db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [nowIso(), session.id]);

  return {
    sessionId: session.id,
    csrfToken: session.csrf_token,
    mfaState: session.mfa_state,
    user: {
      id: user.id,
      email: user.email,
      phone: user.phone,
      fullName: user.full_name,
      preferredLocale: user.preferred_locale,
      status: user.status,
      mfaEnabled: Boolean(user.mfa_enabled),
      mfaState: session.mfa_state,
      branchId: user.branch_id,
      roles,
      permissions,
      impersonation,
    },
  };
}

export async function revokeSession(
  db: DbExecutor,
  sessionId: string,
  revokedBy: string | null
): Promise<void> {
  await db.run(
    'UPDATE sessions SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL',
    [nowIso(), revokedBy, sessionId]
  );
}

/**
 * Merges an anonymous guest cart into the authenticated user's cart on login/register.
 */
export async function mergeGuestCartOnAuth(
  tx: DbExecutor,
  userId: string,
  guestToken: string | undefined | null
): Promise<void> {
  if (!guestToken || !guestToken.trim()) return;

  const guestCart = await tx.get<{
    id: string;
    branch_id: string | null;
    coupon_code: string | null;
    currency: string;
  }>('SELECT id, branch_id, coupon_code, currency FROM carts WHERE guest_token = ?', [
    guestToken.trim(),
  ]);

  if (!guestCart) return;

  const userCart = await tx.get<{
    id: string;
    branch_id: string | null;
    coupon_code: string | null;
  }>('SELECT id, branch_id, coupon_code FROM carts WHERE user_id = ?', [userId]);

  const now = nowIso();

  if (!userCart) {
    await tx.run(
      'UPDATE carts SET user_id = ?, guest_token = NULL, updated_at = ? WHERE id = ?',
      [userId, now, guestCart.id]
    );
    return;
  }

  const guestItems = await tx.query<{
    id: string;
    variant_id: string;
    qty: number;
  }>('SELECT id, variant_id, qty FROM cart_items WHERE cart_id = ?', [guestCart.id]);

  for (const item of guestItems) {
    const existing = await tx.get<{ id: string; qty: number }>(
      'SELECT id, qty FROM cart_items WHERE cart_id = ? AND variant_id = ?',
      [userCart.id, item.variant_id]
    );
    if (existing) {
      await tx.run('UPDATE cart_items SET qty = ? WHERE id = ?', [
        existing.qty + item.qty,
        existing.id,
      ]);
      await tx.run('DELETE FROM cart_items WHERE id = ?', [item.id]);
    } else {
      await tx.run('UPDATE cart_items SET cart_id = ? WHERE id = ?', [userCart.id, item.id]);
    }
  }

  if (!userCart.coupon_code && guestCart.coupon_code) {
    await tx.run('UPDATE carts SET coupon_code = ?, updated_at = ? WHERE id = ?', [
      guestCart.coupon_code,
      now,
      userCart.id,
    ]);
  } else {
    await tx.run('UPDATE carts SET updated_at = ? WHERE id = ?', [now, userCart.id]);
  }

  await tx.run('DELETE FROM carts WHERE id = ?', [guestCart.id]);
}

// Re-export helper to avoid unused import warning
export { addHoursIso };
