import crypto from 'node:crypto';
import { AppError, ErrorCodes, nowIso, type NotificationChannel } from '@ecommerce/shared';
import type { DbExecutor } from '../db/client.js';

export interface EnqueueNotificationParams {
  dedupKey?: string | null;
  channel: NotificationChannel;
  recipient: string;
  templateKey: string;
  payload?: Record<string, unknown>;
  userId?: string | null;
  orderId?: string | null;
  titleEn?: string;
  titleAr?: string;
  bodyEn?: string;
  bodyAr?: string;
  maxAttempts?: number;
  nextRunAt?: string;
  createInApp?: boolean;
}

export interface EnqueueNotificationResult {
  enqueued: boolean;
  deduplicated: boolean;
  jobId: string | null;
  notificationId: string | null;
}

export interface NotificationDTO {
  id: string;
  userId: string | null;
  orderId: string | null;
  channel: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

function toIsoString(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

export async function enqueueNotification(
  executor: DbExecutor,
  params: EnqueueNotificationParams
): Promise<EnqueueNotificationResult> {
  const now = nowIso();
  const jobId = crypto.randomUUID();
  const dedupKey = params.dedupKey ? params.dedupKey.trim() : null;
  const maxAttempts = Math.max(1, params.maxAttempts ?? 5);
  const nextRunAt = params.nextRunAt ?? now;

  const titleEn = params.titleEn ?? params.templateKey;
  const titleAr = params.titleAr ?? titleEn;
  const bodyEn = params.bodyEn ?? '';
  const bodyAr = params.bodyAr ?? bodyEn;

  const mergedPayload: Record<string, unknown> = {
    ...(params.payload ?? {}),
    titleEn,
    titleAr,
    bodyEn,
    bodyAr,
  };

  let insertedJob = false;

  if (dedupKey) {
    const res = await executor.run(
      `INSERT INTO notification_jobs (
        id, dedup_key, channel, recipient, template_key, payload_json,
        status, attempts, max_attempts, next_run_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?)
      ON CONFLICT (dedup_key) DO NOTHING`,
      [
        jobId,
        dedupKey,
        params.channel,
        params.recipient,
        params.templateKey,
        JSON.stringify(mergedPayload),
        maxAttempts,
        nextRunAt,
        now,
      ]
    );
    insertedJob = res.changes === 1;
  } else {
    await executor.run(
      `INSERT INTO notification_jobs (
        id, dedup_key, channel, recipient, template_key, payload_json,
        status, attempts, max_attempts, next_run_at, created_at
      ) VALUES (?, NULL, ?, ?, ?, ?, 'queued', 0, ?, ?, ?)`,
      [
        jobId,
        params.channel,
        params.recipient,
        params.templateKey,
        JSON.stringify(mergedPayload),
        maxAttempts,
        nextRunAt,
        now,
      ]
    );
    insertedJob = true;
  }

  if (!insertedJob) {
    return {
      enqueued: false,
      deduplicated: true,
      jobId: null,
      notificationId: null,
    };
  }

  let notificationId: string | null = null;
  const shouldCreateInApp =
    Boolean(params.userId) &&
    (params.createInApp === true || (params.createInApp !== false && params.channel === 'in_app'));

  if (shouldCreateInApp && params.userId) {
    notificationId = crypto.randomUUID();
    await executor.run(
      `INSERT INTO notifications (
        id, user_id, order_id, channel, title_en, title_ar, body_en, body_ar, is_read, read_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        notificationId,
        params.userId,
        params.orderId ?? null,
        params.channel,
        titleEn,
        titleAr,
        bodyEn,
        bodyAr,
        false,
        now,
      ]
    );
  }

  return {
    enqueued: true,
    deduplicated: false,
    jobId,
    notificationId,
  };
}

export async function listUserNotifications(
  db: DbExecutor,
  userId: string,
  options: { unreadOnly?: boolean; limit?: number; offset?: number } = {}
): Promise<{ items: NotificationDTO[]; unreadCount: number }> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 30));
  const offset = Math.max(0, options.offset ?? 0);

  const where = options.unreadOnly ? 'WHERE user_id = ? AND is_read = ?' : 'WHERE user_id = ?';
  const params: unknown[] = options.unreadOnly ? [userId, false, limit, offset] : [userId, limit, offset];

  const rows = await db.query<{
    id: string;
    user_id: string | null;
    order_id: string | null;
    channel: string;
    title_en: string;
    title_ar: string;
    body_en: string;
    body_ar: string;
    is_read: number | boolean;
    read_at: string | null;
    created_at: string;
  }>(
    `SELECT * FROM notifications ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    params
  );

  const unreadRow = await db.get<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = ?',
    [userId, false]
  );

  return {
    items: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      orderId: r.order_id,
      channel: r.channel,
      titleEn: r.title_en,
      titleAr: r.title_ar,
      bodyEn: r.body_en,
      bodyAr: r.body_ar,
      isRead: Boolean(r.is_read),
      readAt: toIsoString(r.read_at),
      createdAt: toIsoString(r.created_at) ?? nowIso(),
    })),
    unreadCount: Number(unreadRow?.cnt ?? 0),
  };
}

export async function markNotificationRead(
  db: DbExecutor,
  notificationId: string,
  userId: string
): Promise<NotificationDTO> {
  const existing = await db.get<{
    id: string;
    user_id: string | null;
    order_id: string | null;
    channel: string;
    title_en: string;
    title_ar: string;
    body_en: string;
    body_ar: string;
    is_read: number | boolean;
    read_at: string | null;
    created_at: string;
  }>('SELECT * FROM notifications WHERE id = ? AND user_id = ?', [notificationId, userId]);

  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Notification not found');
  }

  const readAt = existing.read_at ? toIsoString(existing.read_at)! : nowIso();
  if (!Boolean(existing.is_read)) {
    await db.run('UPDATE notifications SET is_read = ?, read_at = ? WHERE id = ?', [
      true,
      readAt,
      notificationId,
    ]);
  }

  return {
    id: existing.id,
    userId: existing.user_id,
    orderId: existing.order_id,
    channel: existing.channel,
    titleEn: existing.title_en,
    titleAr: existing.title_ar,
    bodyEn: existing.body_en,
    bodyAr: existing.body_ar,
    isRead: true,
    readAt,
    createdAt: toIsoString(existing.created_at) ?? readAt,
  };
}

export async function markAllNotificationsRead(db: DbExecutor, userId: string): Promise<number> {
  const res = await db.run(
    'UPDATE notifications SET is_read = ?, read_at = ? WHERE user_id = ? AND is_read = ?',
    [true, nowIso(), userId, false]
  );
  return res.changes;
}
