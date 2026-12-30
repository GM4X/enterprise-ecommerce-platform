import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog } from '../security/audit.js';
import type { AuditActorMeta } from './business.js';

export interface LoyaltySettingsDTO {
  loyaltyEnabled: boolean;
  loyaltyEarnRateBps: number;
  loyaltyRedeemMinorPerPoint: number;
}

export interface LoyaltyAccountDTO {
  id: string;
  userId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  pointsBalance: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  updatedAt: string;
}

export interface LoyaltyLedgerDTO {
  id: string;
  accountId: string;
  userId: string;
  fullName: string;
  orderId: string | null;
  deltaPoints: number;
  reason: string;
  createdAt: string;
}

export interface LoyaltyOverviewDTO {
  settings: LoyaltySettingsDTO;
  summary: {
    totalAccounts: number;
    totalPointsBalance: number;
    totalLifetimeEarned: number;
    totalLifetimeRedeemed: number;
  };
  accounts: LoyaltyAccountDTO[];
  recentLedger: LoyaltyLedgerDTO[];
}

export const loyaltySettingsUpdateSchema = z.object({
  loyaltyEnabled: z.boolean().optional(),
  loyaltyEarnRateBps: z.number().int().min(0).max(10000).optional(),
  loyaltyRedeemMinorPerPoint: z.number().int().min(0).max(100000).optional(),
});

export const loyaltyAdjustmentSchema = z.object({
  deltaPoints: z.number().int().refine((n) => n !== 0, 'deltaPoints must be non-zero'),
  reason: z.string().trim().min(2).max(250),
});

function toIso(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

export async function getLoyaltyOverview(
  db: DbExecutor,
  options: { q?: string; limit?: number } = {}
): Promise<LoyaltyOverviewDTO> {
  const profile = await db.get<{
    loyalty_enabled: number | boolean;
    loyalty_earn_rate_bps: number;
    loyalty_redeem_minor_per_point: number;
  }>(
    'SELECT loyalty_enabled, loyalty_earn_rate_bps, loyalty_redeem_minor_per_point FROM business_profile LIMIT 1'
  );

  const summaryRow = await db.get<{
    total_accounts: number;
    total_balance: number | null;
    total_earned: number | null;
    total_redeemed: number | null;
  }>(
    `SELECT COUNT(*) AS total_accounts,
            SUM(points_balance) AS total_balance,
            SUM(lifetime_earned) AS total_earned,
            SUM(lifetime_redeemed) AS total_redeemed
     FROM loyalty_accounts`
  );

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const where: string[] = [];
  const params: unknown[] = [];
  if (options.q && options.q.trim()) {
    const pattern = `%${options.q.trim().toLowerCase()}%`;
    where.push('(LOWER(u.full_name) LIKE ? OR LOWER(COALESCE(u.email, \'\')) LIKE ? OR COALESCE(u.phone, \'\') LIKE ?)');
    params.push(pattern, pattern, pattern);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const accountRows = await db.query<{
    id: string;
    user_id: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    points_balance: number;
    lifetime_earned: number;
    lifetime_redeemed: number;
    updated_at: string;
  }>(
    `SELECT la.id, la.user_id, u.full_name, u.email, u.phone,
            la.points_balance, la.lifetime_earned, la.lifetime_redeemed, la.updated_at
     FROM loyalty_accounts la
     JOIN users u ON u.id = la.user_id
     ${whereSql}
     ORDER BY la.points_balance DESC, la.updated_at DESC
     LIMIT ?`,
    [...params, limit]
  );

  const ledgerRows = await db.query<{
    id: string;
    account_id: string;
    user_id: string;
    full_name: string;
    order_id: string | null;
    delta_points: number;
    reason: string;
    created_at: string;
  }>(
    `SELECT ll.id, ll.account_id, la.user_id, u.full_name,
            ll.order_id, ll.delta_points, ll.reason, ll.created_at
     FROM loyalty_ledger ll
     JOIN loyalty_accounts la ON la.id = ll.account_id
     JOIN users u ON u.id = la.user_id
     ORDER BY ll.created_at DESC
     LIMIT 40`
  );

  return {
    settings: {
      loyaltyEnabled: Boolean(profile?.loyalty_enabled),
      loyaltyEarnRateBps: Number(profile?.loyalty_earn_rate_bps ?? 100),
      loyaltyRedeemMinorPerPoint: Number(profile?.loyalty_redeem_minor_per_point ?? 10),
    },
    summary: {
      totalAccounts: Number(summaryRow?.total_accounts ?? 0),
      totalPointsBalance: Number(summaryRow?.total_balance ?? 0),
      totalLifetimeEarned: Number(summaryRow?.total_earned ?? 0),
      totalLifetimeRedeemed: Number(summaryRow?.total_redeemed ?? 0),
    },
    accounts: accountRows.map((a) => ({
      id: a.id,
      userId: a.user_id,
      fullName: a.full_name,
      email: a.email,
      phone: a.phone,
      pointsBalance: Number(a.points_balance),
      lifetimeEarned: Number(a.lifetime_earned),
      lifetimeRedeemed: Number(a.lifetime_redeemed),
      updatedAt: toIso(a.updated_at),
    })),
    recentLedger: ledgerRows.map((l) => ({
      id: l.id,
      accountId: l.account_id,
      userId: l.user_id,
      fullName: l.full_name,
      orderId: l.order_id,
      deltaPoints: Number(l.delta_points),
      reason: l.reason,
      createdAt: toIso(l.created_at),
    })),
  };
}

export async function updateLoyaltySettings(
  db: DbClient,
  input: z.infer<typeof loyaltySettingsUpdateSchema>,
  audit: AuditActorMeta
): Promise<LoyaltySettingsDTO> {
  const data = loyaltySettingsUpdateSchema.parse(input);
  const existing = await db.get<{
    id: string;
    loyalty_enabled: number | boolean;
    loyalty_earn_rate_bps: number;
    loyalty_redeem_minor_per_point: number;
  }>(
    'SELECT id, loyalty_enabled, loyalty_earn_rate_bps, loyalty_redeem_minor_per_point FROM business_profile LIMIT 1'
  );
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Business profile not initialized');
  }

  const before: LoyaltySettingsDTO = {
    loyaltyEnabled: Boolean(existing.loyalty_enabled),
    loyaltyEarnRateBps: Number(existing.loyalty_earn_rate_bps),
    loyaltyRedeemMinorPerPoint: Number(existing.loyalty_redeem_minor_per_point),
  };

  const next: LoyaltySettingsDTO = {
    loyaltyEnabled: data.loyaltyEnabled ?? before.loyaltyEnabled,
    loyaltyEarnRateBps: data.loyaltyEarnRateBps ?? before.loyaltyEarnRateBps,
    loyaltyRedeemMinorPerPoint: data.loyaltyRedeemMinorPerPoint ?? before.loyaltyRedeemMinorPerPoint,
  };

  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE business_profile
       SET loyalty_enabled = ?, loyalty_earn_rate_bps = ?, loyalty_redeem_minor_per_point = ?, updated_at = ?
       WHERE id = ?`,
      [
        next.loyaltyEnabled,
        next.loyaltyEarnRateBps,
        next.loyaltyRedeemMinorPerPoint,
        nowIso(),
        existing.id,
      ]
    );
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'loyalty.settings_update',
      resourceType: 'business_profile',
      resourceId: existing.id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before,
      after: next,
    });
  });

  return next;
}

export async function adjustCustomerLoyaltyPoints(
  db: DbClient,
  userId: string,
  input: z.infer<typeof loyaltyAdjustmentSchema>,
  audit: AuditActorMeta
): Promise<LoyaltyAccountDTO> {
  const data = loyaltyAdjustmentSchema.parse(input);
  const user = await db.get<{
    id: string;
    full_name: string;
    email: string | null;
    phone: string | null;
  }>('SELECT id, full_name, email, phone FROM users WHERE id = ?', [userId]);
  if (!user) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Customer user not found');
  }

  const now = nowIso();
  return db.transaction(async (tx) => {
    let acct = await tx.get<{
      id: string;
      points_balance: number;
      lifetime_earned: number;
      lifetime_redeemed: number;
    }>(
      'SELECT id, points_balance, lifetime_earned, lifetime_redeemed FROM loyalty_accounts WHERE user_id = ?',
      [userId]
    );

    if (!acct) {
      const accountId = crypto.randomUUID();
      await tx.run(
        `INSERT INTO loyalty_accounts (id, user_id, points_balance, lifetime_earned, lifetime_redeemed, updated_at)
         VALUES (?, ?, 0, 0, 0, ?)`,
        [accountId, userId, now]
      );
      acct = { id: accountId, points_balance: 0, lifetime_earned: 0, lifetime_redeemed: 0 };
    }

    const currentBalance = Number(acct.points_balance);
    const nextBalance = currentBalance + data.deltaPoints;
    if (nextBalance < 0) {
      throw new AppError(
        409,
        ErrorCodes.CONFLICT,
        `Cannot deduct ${Math.abs(data.deltaPoints)} points from balance ${currentBalance}`
      );
    }

    const nextEarned =
      Number(acct.lifetime_earned) + (data.deltaPoints > 0 ? data.deltaPoints : 0);
    const nextRedeemed =
      Number(acct.lifetime_redeemed) + (data.deltaPoints < 0 ? Math.abs(data.deltaPoints) : 0);

    await tx.run(
      `UPDATE loyalty_accounts
       SET points_balance = ?, lifetime_earned = ?, lifetime_redeemed = ?, updated_at = ?
       WHERE id = ?`,
      [nextBalance, nextEarned, nextRedeemed, now, acct.id]
    );

    const ledgerId = crypto.randomUUID();
    await tx.run(
      `INSERT INTO loyalty_ledger (id, account_id, order_id, delta_points, reason, created_at)
       VALUES (?, ?, NULL, ?, ?, ?)`,
      [ledgerId, acct.id, data.deltaPoints, data.reason, now]
    );

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'loyalty.points_adjust',
      resourceType: 'loyalty_account',
      resourceId: acct.id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { pointsBalance: currentBalance },
      after: { pointsBalance: nextBalance, deltaPoints: data.deltaPoints, reason: data.reason },
    });

    return {
      id: acct.id,
      userId: user.id,
      fullName: user.full_name,
      email: user.email,
      phone: user.phone,
      pointsBalance: nextBalance,
      lifetimeEarned: nextEarned,
      lifetimeRedeemed: nextRedeemed,
      updatedAt: now,
    };
  });
}
