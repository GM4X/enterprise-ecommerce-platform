import {
  addSecondsIso,
  nowIso,
  type NotificationChannel,
} from '@ecommerce/shared';
import type { AppConfig } from '../config/env.js';
import type { DbClient } from '../db/client.js';
import {
  createNotificationAdapters,
  type NotificationChannelAdapter,
} from '../integrations/notifications/index.js';
import { reassignOrderToNextCourier } from '../services/courier.js';
import { releaseReservation } from '../services/inventory.js';
import { recordOrderStatusHistory } from '../services/oms.js';

interface NotificationJobRow {
  id: string;
  dedup_key: string | null;
  channel: NotificationChannel;
  recipient: string;
  template_key: string;
  payload_json: string;
  status: 'queued' | 'processing' | 'sent' | 'failed';
  attempts: number;
  max_attempts: number;
  locked_at: string | null;
  locked_by: string | null;
  last_error: string | null;
  next_run_at: string;
}

export interface ProcessNotificationBatchResult {
  recoveredStale: number;
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

export interface ScheduledSweepsResult {
  expiredPayments: number;
  releasedOrders: number;
  timedOutAssignments: number;
  reassignedCount: number;
  unassignedOrders: number;
}

export async function processNotificationBatch(
  db: DbClient,
  workerId: string,
  config?: Partial<AppConfig>,
  batchSize = 20,
  customAdapters?: Partial<Record<NotificationChannel, NotificationChannelAdapter>>
): Promise<ProcessNotificationBatchResult> {
  const now = new Date();
  const nowStr = now.toISOString();
  const staleCutoff = new Date(now.getTime() - 5 * 60_000).toISOString();
  const adapters = { ...createNotificationAdapters(config), ...(customAdapters ?? {}) };

  let recoveredStale = 0;
  let claimedJobs: NotificationJobRow[] = [];

  await db.transaction(async (tx) => {
    const staleRes = await tx.run(
      `UPDATE notification_jobs
       SET status = 'queued', locked_at = NULL, locked_by = NULL
       WHERE status = 'processing' AND locked_at IS NOT NULL AND locked_at < ?`,
      [staleCutoff]
    );
    recoveredStale = staleRes.changes;

    const candidates = await tx.query<NotificationJobRow>(
      `SELECT * FROM notification_jobs
       WHERE status = 'queued' AND next_run_at <= ?
       ORDER BY next_run_at ASC, created_at ASC
       LIMIT ?`,
      [nowStr, batchSize]
    );

    for (const job of candidates) {
      const claimRes = await tx.run(
        `UPDATE notification_jobs
         SET status = 'processing', locked_at = ?, locked_by = ?
         WHERE id = ? AND status = 'queued'`,
        [nowStr, workerId, job.id]
      );
      if (claimRes.changes === 1) {
        claimedJobs.push(job);
      }
    }
  });

  let sent = 0;
  let retried = 0;
  let failed = 0;

  for (const job of claimedJobs) {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(job.payload_json) as Record<string, unknown>;
    } catch {
      payload = {};
    }

    const adapter = adapters[job.channel];
    let delivered = false;
    let errorMessage = '';
    let deliveryMeta: Record<string, unknown> | undefined;

    try {
      if (!adapter) {
        throw new Error(`No notification adapter registered for channel '${job.channel}'`);
      }
      const res = await adapter.send({
        jobId: job.id,
        channel: job.channel,
        recipient: job.recipient,
        templateKey: job.template_key,
        payload,
      });
      delivered = res.delivered;
      errorMessage = res.error ?? '';
      deliveryMeta = {
        provider: res.provider,
        externalMessageId: res.externalMessageId,
        renderedSubject: res.renderedSubject,
        renderedBody: res.renderedBody,
        ...(res.meta ?? {}),
      };
    } catch (err) {
      delivered = false;
      errorMessage = err instanceof Error ? err.message : String(err);
    }

    const finishedAt = nowIso();
    const nextAttempts = Number(job.attempts) + 1;
    const maxAttempts = Math.max(1, Number(job.max_attempts));

    if (delivered) {
      await db.run(
        `UPDATE notification_jobs
         SET status = 'sent', attempts = ?, sent_at = ?, locked_at = NULL, locked_by = NULL,
             last_error = NULL, delivery_meta_json = ?
         WHERE id = ?`,
        [nextAttempts, finishedAt, JSON.stringify(deliveryMeta ?? {}), job.id]
      );
      sent += 1;
    } else if (nextAttempts >= maxAttempts) {
      await db.run(
        `UPDATE notification_jobs
         SET status = 'failed', attempts = ?, locked_at = NULL, locked_by = NULL,
             last_error = ?, delivery_meta_json = ?
         WHERE id = ?`,
        [
          nextAttempts,
          errorMessage || 'Delivery failed',
          deliveryMeta ? JSON.stringify(deliveryMeta) : null,
          job.id,
        ]
      );
      failed += 1;
    } else {
      const backoffSeconds = Math.pow(2, nextAttempts) * 10;
      const nextRunAt = addSecondsIso(backoffSeconds, new Date());
      await db.run(
        `UPDATE notification_jobs
         SET status = 'queued', attempts = ?, next_run_at = ?,
             locked_at = NULL, locked_by = NULL, last_error = ?
         WHERE id = ?`,
        [nextAttempts, nextRunAt, errorMessage || 'Delivery failed, retrying', job.id]
      );
      retried += 1;
    }
  }

  return {
    recoveredStale,
    claimed: claimedJobs.length,
    sent,
    retried,
    failed,
  };
}

export async function runScheduledSweeps(
  db: DbClient,
  now: Date = new Date()
): Promise<ScheduledSweepsResult> {
  const nowStr = now.toISOString();

  return db.transaction(async (tx) => {
    // (a) Expire unpaid payment_transactions & inventory_reservations
    const expiredPayRows = await tx.query<{
      id: string;
      order_id: string;
      status: string;
    }>(
      `SELECT id, order_id, status
       FROM payment_transactions
       WHERE expires_at IS NOT NULL
         AND expires_at <= ?
         AND status IN ('awaiting_transfer', 'pending_gateway')`,
      [nowStr]
    );

    const affectedOrderIds = new Set<string>();
    let expiredPayments = 0;

    for (const pt of expiredPayRows) {
      const upd = await tx.run(
        `UPDATE payment_transactions
         SET status = 'expired', updated_at = ?
         WHERE id = ? AND status IN ('awaiting_transfer', 'pending_gateway')`,
        [nowStr, pt.id]
      );
      if (upd.changes !== 1) continue;

      expiredPayments += 1;
      affectedOrderIds.add(pt.order_id);

      await tx.run(
        `UPDATE orders
         SET payment_status = 'expired', updated_at = ?
         WHERE id = ? AND payment_status IN ('awaiting_transfer', 'pending_gateway')`,
        [nowStr, pt.order_id]
      );

      await recordOrderStatusHistory(tx, {
        orderId: pt.order_id,
        domain: 'payment',
        fromStatus: pt.status,
        toStatus: 'expired',
        actorUserId: null,
        note: 'Payment transaction expired by scheduled sweep',
      });
    }

    const expiredResOrders = await tx.query<{ order_id: string }>(
      `SELECT DISTINCT order_id
       FROM inventory_reservations
       WHERE status = 'active' AND expires_at <= ?`,
      [nowStr]
    );
    for (const row of expiredResOrders) {
      affectedOrderIds.add(row.order_id);
    }

    let releasedOrders = 0;
    for (const orderId of affectedOrderIds) {
      const releasedCount = await releaseReservation(tx, orderId, 'expired');
      if (releasedCount > 0) {
        releasedOrders += 1;
      }
    }

    // (b) Timeout unaccepted courier_assignments & auto-reassign
    const expiredAssignments = await tx.query<{
      id: string;
      order_id: string;
      courier_id: string;
    }>(
      `SELECT id, order_id, courier_id
       FROM courier_assignments
       WHERE status = 'assigned' AND accept_deadline_at <= ?
       ORDER BY accept_deadline_at ASC`,
      [nowStr]
    );

    let timedOutAssignments = 0;
    let reassignedCount = 0;
    let unassignedOrders = 0;

    for (const ca of expiredAssignments) {
      const mark = await tx.run(
        `UPDATE courier_assignments
         SET status = 'timed_out', responded_at = ?
         WHERE id = ? AND status = 'assigned'`,
        [nowStr, ca.id]
      );
      if (mark.changes !== 1) continue;

      timedOutAssignments += 1;

      await recordOrderStatusHistory(tx, {
        orderId: ca.order_id,
        domain: 'delivery',
        fromStatus: 'assigned',
        toStatus: 'timed_out',
        actorUserId: null,
        note: `Courier ${ca.courier_id} acceptance deadline expired`,
      });

      const res = await reassignOrderToNextCourier(tx, ca.order_id, null);
      if (res.reassigned) {
        reassignedCount += 1;
      } else {
        unassignedOrders += 1;
      }
    }

    return {
      expiredPayments,
      releasedOrders,
      timedOutAssignments,
      reassignedCount,
      unassignedOrders,
    };
  });
}

let activeTimer: ReturnType<typeof setInterval> | null = null;
let cycleInFlight = false;

export function startJobRunner(
  db: DbClient,
  intervalMs = 5000,
  config?: Partial<AppConfig>
): void {
  if (activeTimer) {
    return;
  }
  const workerId = `worker-${process.pid}`;
  activeTimer = setInterval(() => {
    if (cycleInFlight) return;
    cycleInFlight = true;
    void (async () => {
      try {
        await processNotificationBatch(db, workerId, config);
        await runScheduledSweeps(db);
      } catch {
        // Keep background runner resilient across transient errors
      } finally {
        cycleInFlight = false;
      }
    })();
  }, Math.max(250, intervalMs));

  if (typeof activeTimer.unref === 'function') {
    activeTimer.unref();
  }
}

export function stopJobRunner(): void {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
  cycleInFlight = false;
}
