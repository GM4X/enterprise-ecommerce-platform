import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { assertAuthenticated, assertBranchAccess } from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import { enqueueNotification } from './notifications.js';
import { safeTokenCompare, type OrderRow } from './oms.js';

export const WHATSAPP_TEMPLATES = [
  'order_update',
  'courier_arriving',
  'delivery_otp',
  'payment_reminder',
] as const;

export const postOrderMessageSchema = z
  .object({
    body: z.string().trim().min(1).max(2000),
    channel: z.enum(['in_app', 'whatsapp']).optional().default('in_app'),
    whatsappTemplateName: z.string().trim().max(120).optional().nullable(),
    whatsapp_template_name: z.string().trim().max(120).optional().nullable(),
    whatsappParams: z.array(z.string().max(500)).max(6).optional(),
  })
  .transform((v) => ({
    body: v.body,
    channel:
      v.whatsappTemplateName || v.whatsapp_template_name ? ('whatsapp' as const) : v.channel,
    whatsappTemplateName: v.whatsappTemplateName ?? v.whatsapp_template_name ?? null,
    whatsappParams: v.whatsappParams,
  }));

export interface OrderMessageDTO {
  id: string;
  orderId: string;
  senderType: 'customer' | 'guest' | 'courier' | 'staff' | 'system';
  senderUserId: string | null;
  senderName: string | null;
  channel: 'in_app' | 'whatsapp';
  body: string;
  whatsappTemplateName: string | null;
  createdAt: string;
}

function toIsoString(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

export async function authorizeOrderMessaging(
  db: DbExecutor,
  orderNumber: string,
  ctx: {
    auth?: ResolvedAuthContext | null;
    trackingToken?: string | null;
    write?: boolean;
  }
): Promise<{
  order: OrderRow;
  senderType: 'customer' | 'guest' | 'courier' | 'staff';
  senderUserId: string | null;
}> {
  const order = await db.get<OrderRow>('SELECT * FROM orders WHERE order_number = ?', [
    orderNumber.trim(),
  ]);
  if (!order) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
  }

  if (ctx.trackingToken && safeTokenCompare(order.tracking_token, ctx.trackingToken.trim())) {
    return {
      order,
      senderType: 'guest',
      senderUserId: ctx.auth?.user.id ?? null,
    };
  }

  if (ctx.auth) {
    const auth = assertAuthenticated(ctx.auth);
    const userId = auth.user.id;
    if (order.user_id && order.user_id === userId) {
      return { order, senderType: 'customer', senderUserId: userId };
    }

    // Assigned courier check
    const courierRow = await db.get<{ id: string }>(
      `SELECT ca.id
       FROM courier_assignments ca
       JOIN couriers c ON c.id = ca.courier_id
       WHERE ca.order_id = ? AND c.user_id = ?
       LIMIT 1`,
      [order.id, userId]
    );
    if (courierRow) {
      return { order, senderType: 'courier', senderUserId: userId };
    }

    // Authorized staff check
    const requiredPerms = ctx.write
      ? ['messages:write', 'orders:manage']
      : ['messages:read', 'orders:read'];
    const hasStaffPerm = requiredPerms.some((p) => auth.user.permissions.includes(p));
    const isStaffRole = auth.user.roles.some(
      (r) => r.slug !== 'customer' && r.slug !== 'guest' && r.slug !== 'courier'
    );

    if (hasStaffPerm && isStaffRole) {
      assertBranchAccess(auth, order.branch_id);
      return { order, senderType: 'staff', senderUserId: userId };
    }
  }

  if (!ctx.auth) {
    throw new AppError(
      401,
      ErrorCodes.UNAUTHORIZED,
      'Authentication or valid tracking token required for order messages'
    );
  }
  throw new AppError(403, ErrorCodes.FORBIDDEN, 'Not authorized to access messages for this order');
}

export async function listOrderMessages(
  db: DbExecutor,
  orderNumber: string,
  ctx: { auth?: ResolvedAuthContext | null; trackingToken?: string | null }
): Promise<OrderMessageDTO[]> {
  const { order } = await authorizeOrderMessaging(db, orderNumber, {
    ...ctx,
    write: false,
  });

  const rows = await db.query<{
    id: string;
    order_id: string;
    sender_type: 'customer' | 'guest' | 'courier' | 'staff' | 'system';
    sender_user_id: string | null;
    sender_name: string | null;
    channel: 'in_app' | 'whatsapp';
    body: string;
    whatsapp_template_name: string | null;
    created_at: string;
  }>(
    `SELECT om.*, u.full_name AS sender_name
     FROM order_messages om
     LEFT JOIN users u ON u.id = om.sender_user_id
     WHERE om.order_id = ?
     ORDER BY om.created_at ASC`,
    [order.id]
  );

  return rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    senderType: r.sender_type,
    senderUserId: r.sender_user_id,
    senderName: r.sender_name,
    channel: r.channel,
    body: r.body,
    whatsappTemplateName: r.whatsapp_template_name,
    createdAt: toIsoString(r.created_at),
  }));
}

export async function postOrderMessage(
  db: DbClient,
  orderNumber: string,
  rawInput: unknown,
  ctx: { auth?: ResolvedAuthContext | null; trackingToken?: string | null }
): Promise<OrderMessageDTO> {
  const data = postOrderMessageSchema.parse(rawInput);
  const { order, senderType, senderUserId } = await authorizeOrderMessaging(db, orderNumber, {
    ...ctx,
    write: true,
  });

  const msgId = crypto.randomUUID();
  const now = nowIso();

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO order_messages (
        id, order_id, sender_type, sender_user_id, channel, body, whatsapp_template_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        msgId,
        order.id,
        senderType,
        senderUserId,
        data.channel,
        data.body,
        data.whatsappTemplateName,
        now,
      ]
    );

    if (data.channel === 'whatsapp' || data.whatsappTemplateName) {
      const customerUser = order.user_id
        ? await tx.get<{ phone: string | null }>('SELECT phone FROM users WHERE id = ?', [
            order.user_id,
          ])
        : undefined;
      const recipientPhone =
        customerUser?.phone ?? order.guest_phone ?? order.guest_email ?? order.order_number;

      await enqueueNotification(tx, {
        dedupKey: `order-msg-wa:${msgId}`,
        channel: 'whatsapp',
        recipient: recipientPhone,
        templateKey: data.whatsappTemplateName ?? 'order_message',
        orderId: order.id,
        titleEn: `Order ${order.order_number} message`,
        titleAr: `رسالة بخصوص الطلب ${order.order_number}`,
        bodyEn: data.body,
        bodyAr: data.body,
        payload: {
          orderId: order.id,
          orderNumber: order.order_number,
          body: data.body,
          whatsappTemplateName: data.whatsappTemplateName,
          whatsappParams: data.whatsappParams ?? [order.order_number, data.body],
        },
      });
    }

    // Notify counterparty in-app
    if ((senderType === 'staff' || senderType === 'courier') && order.user_id) {
      await enqueueNotification(tx, {
        dedupKey: `order-msg-inapp-cust:${msgId}`,
        channel: 'in_app',
        recipient: order.user_id,
        templateKey: 'order_message_received',
        userId: order.user_id,
        orderId: order.id,
        titleEn: `New message on order ${order.order_number}`,
        titleAr: `رسالة جديدة على الطلب ${order.order_number}`,
        bodyEn: data.body,
        bodyAr: data.body,
        payload: { orderId: order.id, orderNumber: order.order_number, messageId: msgId },
      });
    } else if (senderType === 'customer' || senderType === 'guest') {
      const assignedCourier = await tx.get<{ user_id: string }>(
        `SELECT c.user_id
         FROM courier_assignments ca
         JOIN couriers c ON c.id = ca.courier_id
         WHERE ca.order_id = ? AND ca.status IN ('assigned', 'accepted', 'picked_up', 'in_transit', 'arrived')
         ORDER BY ca.assigned_at DESC LIMIT 1`,
        [order.id]
      );
      if (assignedCourier) {
        await enqueueNotification(tx, {
          dedupKey: `order-msg-inapp-courier:${msgId}`,
          channel: 'in_app',
          recipient: assignedCourier.user_id,
          templateKey: 'order_message_received',
          userId: assignedCourier.user_id,
          orderId: order.id,
          titleEn: `Customer message on ${order.order_number}`,
          titleAr: `رسالة من العميل على الطلب ${order.order_number}`,
          bodyEn: data.body,
          bodyAr: data.body,
          payload: { orderId: order.id, orderNumber: order.order_number, messageId: msgId },
        });
      }
    }
  });

  const row = await db.get<{
    id: string;
    order_id: string;
    sender_type: 'customer' | 'guest' | 'courier' | 'staff' | 'system';
    sender_user_id: string | null;
    sender_name: string | null;
    channel: 'in_app' | 'whatsapp';
    body: string;
    whatsapp_template_name: string | null;
    created_at: string;
  }>(
    `SELECT om.*, u.full_name AS sender_name
     FROM order_messages om
     LEFT JOIN users u ON u.id = om.sender_user_id
     WHERE om.id = ?`,
    [msgId]
  );

  return {
    id: row!.id,
    orderId: row!.order_id,
    senderType: row!.sender_type,
    senderUserId: row!.sender_user_id,
    senderName: row!.sender_name,
    channel: row!.channel,
    body: row!.body,
    whatsappTemplateName: row!.whatsapp_template_name,
    createdAt: toIsoString(row!.created_at),
  };
}
