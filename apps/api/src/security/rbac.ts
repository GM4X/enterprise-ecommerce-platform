import { AppError, ErrorCodes } from '@ecommerce/shared';
import type { ResolvedAuthContext } from './sessions.js';

export function assertAuthenticated(
  auth: ResolvedAuthContext | null | undefined,
  options: { allowPendingMfa?: boolean } = {}
): ResolvedAuthContext {
  if (!auth) {
    throw new AppError(401, ErrorCodes.UNAUTHORIZED, 'Authentication required');
  }
  if (!options.allowPendingMfa) {
    if (auth.mfaState === 'pending_setup') {
      throw new AppError(
        403,
        ErrorCodes.MFA_SETUP_REQUIRED,
        'MFA setup is required for your role before accessing this resource'
      );
    }
    if (auth.mfaState === 'pending_verify') {
      throw new AppError(
        403,
        ErrorCodes.MFA_REQUIRED,
        'MFA verification is required before accessing this resource'
      );
    }
  }
  return auth;
}

export function assertPermission(
  auth: ResolvedAuthContext | null | undefined,
  permissionCode: string
): ResolvedAuthContext {
  const ctx = assertAuthenticated(auth);
  if (!ctx.user.permissions.includes(permissionCode)) {
    throw new AppError(
      403,
      ErrorCodes.FORBIDDEN,
      `Missing required permission: ${permissionCode}`
    );
  }
  return ctx;
}

export function assertAnyPermission(
  auth: ResolvedAuthContext | null | undefined,
  permissionCodes: string[]
): ResolvedAuthContext {
  const ctx = assertAuthenticated(auth);
  const ok = permissionCodes.some((code) => ctx.user.permissions.includes(code));
  if (!ok) {
    throw new AppError(
      403,
      ErrorCodes.FORBIDDEN,
      `Missing any required permission: ${permissionCodes.join(', ')}`
    );
  }
  return ctx;
}

export function hasRole(auth: ResolvedAuthContext, roleSlug: string): boolean {
  return auth.user.roles.some((r) => r.slug === roleSlug);
}

/**
 * Returns `null` if the user holds at least one global non-courier/non-customer/non-guest role,
 * or the deduplicated list of allowed branch IDs otherwise.
 */
export function getAllowedBranchIds(auth: ResolvedAuthContext): string[] | null {
  const hasGlobalAdminRole = auth.user.roles.some(
    (r) => !r.isBranchScoped && r.slug !== 'customer' && r.slug !== 'guest' && r.slug !== 'courier'
  );
  if (hasGlobalAdminRole) {
    return null;
  }

  const allowedBranchIds = new Set<string>();
  if (auth.user.branchId) {
    allowedBranchIds.add(auth.user.branchId);
  }
  for (const r of auth.user.roles) {
    if (r.branchId) {
      allowedBranchIds.add(r.branchId);
    }
  }

  return Array.from(allowedBranchIds);
}

/**
 * Checks branch isolation:
 * - If the user has at least one global (non-branch-scoped) role, they can access any branch.
 * - Otherwise, targetBranchId must match one of their assigned branchIds (or user.branchId).
 */
export function assertBranchAccess(
  auth: ResolvedAuthContext,
  targetBranchId: string | null | undefined
): void {
  if (!targetBranchId) return;

  const allowedBranchIds = getAllowedBranchIds(auth);
  if (allowedBranchIds === null) {
    return;
  }

  if (!allowedBranchIds.includes(targetBranchId)) {
    throw new AppError(
      403,
      ErrorCodes.BRANCH_SCOPE_DENIED,
      'You are not authorized to access resources in this branch'
    );
  }
}
