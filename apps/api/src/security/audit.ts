import crypto from 'node:crypto';
import { nowIso } from '@ecommerce/shared';
import type { DbExecutor } from '../db/client.js';

export interface AuditEntryInput {
  actorUserId?: string | null;
  effectiveUserId?: string | null;
  impersonationId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  branchId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  before?: unknown;
  after?: unknown;
}

export interface AuditLogRow {
  id: number;
  actor_user_id: string | null;
  effective_user_id: string | null;
  impersonation_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  branch_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  before_json: string | null;
  after_json: string | null;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
}

export function computeAuditEntryHash(payload: {
  prevHash: string;
  actorUserId: string | null;
  effectiveUserId: string | null;
  impersonationId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  branchId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  createdAt: string;
}): string {
  const canonical = JSON.stringify([
    payload.prevHash,
    payload.actorUserId,
    payload.effectiveUserId,
    payload.impersonationId,
    payload.action,
    payload.resourceType,
    payload.resourceId,
    payload.branchId,
    payload.ipAddress,
    payload.userAgent,
    payload.beforeJson,
    payload.afterJson,
    payload.createdAt,
  ]);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Inserts an immutable hash-chained audit entry.
 * Must be invoked inside a serialized transaction (or `db.transaction`) so prev_hash ordering is deterministic.
 */
export async function writeAuditLog(tx: DbExecutor, input: AuditEntryInput): Promise<string> {
  if (tx.dialect === 'postgres') {
    await tx.run('SELECT pg_advisory_xact_lock(?)', [918273645]);
  }
  const lastRow = await tx.get<{ id: number; entry_hash: string }>(
    'SELECT id, entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1'
  );
  const prevHash = lastRow?.entry_hash ?? 'GENESIS';
  const createdAt = nowIso();

  const actorUserId = input.actorUserId ?? null;
  const effectiveUserId = input.effectiveUserId ?? actorUserId;
  const impersonationId = input.impersonationId ?? null;
  const resourceId = input.resourceId ?? null;
  const branchId = input.branchId ?? null;
  const ipAddress = input.ipAddress ?? null;
  const userAgent = input.userAgent ?? null;
  const beforeJson = input.before !== undefined ? JSON.stringify(input.before) : null;
  const afterJson = input.after !== undefined ? JSON.stringify(input.after) : null;

  const entryHash = computeAuditEntryHash({
    prevHash,
    actorUserId,
    effectiveUserId,
    impersonationId,
    action: input.action,
    resourceType: input.resourceType,
    resourceId,
    branchId,
    ipAddress,
    userAgent,
    beforeJson,
    afterJson,
    createdAt,
  });

  await tx.run(
    `INSERT INTO audit_logs (
      actor_user_id, effective_user_id, impersonation_id,
      action, resource_type, resource_id, branch_id,
      ip_address, user_agent, before_json, after_json,
      prev_hash, entry_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      actorUserId,
      effectiveUserId,
      impersonationId,
      input.action,
      input.resourceType,
      resourceId,
      branchId,
      ipAddress,
      userAgent,
      beforeJson,
      afterJson,
      prevHash,
      entryHash,
      createdAt,
    ]
  );

  return entryHash;
}

export async function verifyAuditChain(
  db: DbExecutor
): Promise<{ valid: boolean; count: number; brokenAtId?: number }> {
  const rows = await db.query<AuditLogRow>('SELECT * FROM audit_logs ORDER BY id ASC');
  let expectedPrev = 'GENESIS';

  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return { valid: false, count: rows.length, brokenAtId: row.id };
    }
    const recomputed = computeAuditEntryHash({
      prevHash: row.prev_hash,
      actorUserId: row.actor_user_id,
      effectiveUserId: row.effective_user_id,
      impersonationId: row.impersonation_id,
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      branchId: row.branch_id,
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      beforeJson: row.before_json,
      afterJson: row.after_json,
      createdAt:
        typeof row.created_at === 'string'
          ? row.created_at
          : new Date(row.created_at).toISOString(),
    });
    if (recomputed !== row.entry_hash) {
      return { valid: false, count: rows.length, brokenAtId: row.id };
    }
    expectedPrev = row.entry_hash;
  }

  return { valid: true, count: rows.length };
}
