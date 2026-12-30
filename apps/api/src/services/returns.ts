import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  ErrorCodes,
  ORDER_TRANSITIONS,
  RETURN_TRANSITIONS,
  assertTransition,
  canTransition,
  nowIso,
  type ReturnStatus,
} from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog } from '../security/audit.js';
import { assertBranchAccess } from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import type { AuditActorMeta } from './business.js';
import { restockInventory } from './inventory.js';
import { enqueueNotification } from './notifications.js';
import {
  authorizeOrderRead,
  getAllowedBranchIdsForUser,
  recordOrderStatusHistory,
  type OrderRow,
} from './oms.js';

export const createReturnSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  items: z
    .array(
      z.object({
        orderItemId: z.string().trim().min(1),
        qty: z.number().int().min(1),
        conditionNote: z.string().trim().max(300).optional().nullable(),
      })
    )
    .min(1),
});

export const decideReturnSchema = z
  .object({
    toStatus: z
      .enum(['requested', 'approved', 'rejected', 'item_received', 'refund_pending', 'refunded'])
      .optional(),
    decision: z
      .enum(['approve', 'reject', 'mark_received', 'refund_pending', 'refund'])
      .optional(),
    staffNote: z.string().trim().max(500).optional().nullable(),
    refundAmountMinor: z.number().int().min(0).optional(),
    restockInventory: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.toStatus || v.decision), {
    message: 'Either toStatus or decision is required',
  });

type RecordRefundForOrderFn = (
  executor: DbExecutor,
  input: {
    orderId: string;
    returnId?: string | null;
    amountMinor: number;
    reason: string;
    actorUserId: string;
  },
  audit?: AuditActorMeta
) => Promise<{ refundTxId: string; newPaymentStatus: 'partially_refunded' | 'refunded' }>;

async function invokeRecordRefundForOrder(
  tx: DbExecutor,
  input: {
    orderId: string;
    returnId?: string | null;
    amountMinor: number;
    reason: string;
    actorUserId: string;
  },
  audit: AuditActorMeta
): Promise<{ refundTxId: string; newPaymentStatus: 'partially_refunded' | 'refunded' }> {
  const paymentModulePath = './payment.js';
  let paymentMod: { recordRefundForOrder?: RecordRefundForOrderFn };
  try {
    paymentMod = (await import(paymentModulePath)) as {
      recordRefundForOrder?: RecordRefundForOrderFn;
    };
  } catch (err) {
    throw new AppError(
      501,
      'PAYMENT_SERVICE_UNAVAILABLE',
      'Payment service module is not available to process refund',
      { cause: err instanceof Error ? err.message : String(err) }
    );
  }

  if (typeof paymentMod.recordRefundForOrder !== 'function') {
    throw new AppError(
      501,
      'PAYMENT_SERVICE_UNAVAILABLE',
      'Payment service does not export recordRefundForOrder'
    );
  }

  return paymentMod.recordRefundForOrder(tx, input, audit);
}

interface ReturnRow {
  id: string;
  order_id: string;
  requested_by_user_id: string | null;
  status: ReturnStatus;
  reason: string;
  staff_note: string | null;
  refund_amount_minor: number;
  restock_inventory: number | boolean;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
}

function toIsoString(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

export async function createReturnRequest(
  db: DbClient,
  orderNumber: string,
  rawInput: unknown,
  ctx: {
    auth?: ResolvedAuthContext | null;
    trackingToken?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
) {
  const data = createReturnSchema.parse(rawInput);
  const { order } = await authorizeOrderRead(db, orderNumber, {
    auth: ctx.auth,
    trackingToken: ctx.trackingToken,
  });

  if (!['delivered', 'completed'].includes(order.order_status)) {
    throw new AppError(
      409,
      ErrorCodes.INVALID_STATE_TRANSITION,
      `Returns can only be requested for delivered or completed orders (current: '${order.order_status}')`
    );
  }

  // Merge duplicate orderItemIds in request
  const mergedItems = new Map<string, { orderItemId: string; qty: number; conditionNote: string | null }>();
  for (const item of data.items) {
    const prev = mergedItems.get(item.orderItemId);
    if (prev) {
      prev.qty += item.qty;
      if (item.conditionNote) prev.conditionNote = item.conditionNote;
    } else {
      mergedItems.set(item.orderItemId, {
        orderItemId: item.orderItemId,
        qty: item.qty,
        conditionNote: item.conditionNote ?? null,
      });
    }
  }
  const requestedItems = Array.from(mergedItems.values());

  return db.transaction(async (tx) => {
    const orderItems = await tx.query<{
      id: string;
      variant_id: string;
      qty: number;
      line_total_minor: number;
    }>('SELECT id, variant_id, qty, line_total_minor FROM order_items WHERE order_id = ?', [
      order.id,
    ]);
    const orderItemMap = new Map(orderItems.map((oi) => [oi.id, oi]));

    let estimatedRefundMinor = 0;

    for (const reqItem of requestedItems) {
      const oi = orderItemMap.get(reqItem.orderItemId);
      if (!oi) {
        throw new AppError(
          404,
          ErrorCodes.NOT_FOUND,
          `Order item '${reqItem.orderItemId}' not found on order ${order.order_number}`
        );
      }

      const sumRow = await tx.get<{ already_returned: number | string | null }>(
        `SELECT COALESCE(SUM(ri.qty), 0) AS already_returned
         FROM return_items ri
         JOIN returns r ON r.id = ri.return_id
         WHERE ri.order_item_id = ? AND r.status != 'rejected'`,
        [oi.id]
      );
      const alreadyReturned = Number(sumRow?.already_returned ?? 0);
      const orderedQty = Number(oi.qty);

      if (alreadyReturned + reqItem.qty > orderedQty) {
        throw new AppError(
          422,
          'RETURN_QTY_EXCEEDED',
          `Return quantity (${reqItem.qty}) plus prior non-rejected returns (${alreadyReturned}) exceeds ordered quantity (${orderedQty})`,
          {
            orderItemId: oi.id,
            orderedQty,
            alreadyReturned,
            requestedQty: reqItem.qty,
          }
        );
      }

      const lineRefund = Math.round((Number(oi.line_total_minor) * reqItem.qty) / orderedQty);
      estimatedRefundMinor += lineRefund;
    }

    estimatedRefundMinor = Math.min(estimatedRefundMinor, Number(order.total_minor));

    const returnId = crypto.randomUUID();
    const now = nowIso();
    const requestedBy = ctx.auth?.user.id ?? null;

    await tx.run(
      `INSERT INTO returns (
        id, order_id, requested_by_user_id, status, reason, staff_note,
        refund_amount_minor, restock_inventory, reviewed_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'requested', ?, NULL, ?, ?, NULL, ?, ?)`,
      [returnId, order.id, requestedBy, data.reason, estimatedRefundMinor, true, now, now]
    );

    for (const reqItem of requestedItems) {
      await tx.run(
        `INSERT INTO return_items (id, return_id, order_item_id, qty, condition_note)
         VALUES (?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), returnId, reqItem.orderItemId, reqItem.qty, reqItem.conditionNote]
      );
    }

    await recordOrderStatusHistory(tx, {
      orderId: order.id,
      domain: 'return',
      fromStatus: null,
      toStatus: 'requested',
      actorUserId: requestedBy,
      note: data.reason,
    });

    await enqueueNotification(tx, {
      dedupKey: `return-requested:${returnId}`,
      channel: 'in_app',
      recipient: order.guest_email ?? order.guest_phone ?? order.user_id ?? 'customer',
      templateKey: 'return_requested',
      userId: order.user_id,
      orderId: order.id,
      titleEn: `Return request submitted for ${order.order_number}`,
      titleAr: `تم تقديم طلب استرجاع للطلب ${order.order_number}`,
      bodyEn: `Your return request (${returnId.slice(0, 8)}) has been received and is pending review.`,
      bodyAr: `تم استلام طلب الاسترجاع للطلب ${order.order_number} وهو قيد المراجعة.`,
      payload: {
        returnId,
        orderId: order.id,
        orderNumber: order.order_number,
        refundAmountMinor: estimatedRefundMinor,
      },
    });

    return {
      id: returnId,
      orderId: order.id,
      orderNumber: order.order_number,
      status: 'requested' as ReturnStatus,
      reason: data.reason,
      refundAmountMinor: estimatedRefundMinor,
      restockInventory: true,
      items: requestedItems,
      createdAt: now,
    };
  });
}

export async function listAdminReturns(
  db: DbExecutor,
  filters: { branchId?: string; status?: string; orderId?: string },
  auth: ResolvedAuthContext
) {
  if (filters.branchId) {
    assertBranchAccess(auth, filters.branchId);
  }
  const allowedBranches = getAllowedBranchIdsForUser(auth);

  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.branchId) {
    where.push('o.branch_id = ?');
    params.push(filters.branchId);
  } else if (allowedBranches !== null) {
    if (allowedBranches.length === 0) return [];
    where.push(`o.branch_id IN (${allowedBranches.map(() => '?').join(', ')})`);
    params.push(...allowedBranches);
  }

  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.orderId) {
    where.push('r.order_id = ?');
    params.push(filters.orderId);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query<
    ReturnRow & {
      order_number: string;
      branch_id: string;
      currency: string;
      order_total_minor: number;
    }
  >(
    `SELECT r.*, o.order_number, o.branch_id, o.currency, o.total_minor AS order_total_minor
     FROM returns r
     JOIN orders o ON o.id = r.order_id
     ${whereSql}
     ORDER BY r.created_at DESC`,
    params
  );

  const result = await Promise.all(
    rows.map(async (r) => {
      const items = await db.query<{
        id: string;
        order_item_id: string;
        qty: number;
        condition_note: string | null;
        sku: string;
        title_en: string;
        title_ar: string;
      }>(
        `SELECT ri.id, ri.order_item_id, ri.qty, ri.condition_note,
                oi.sku, oi.title_en, oi.title_ar
         FROM return_items ri
         JOIN order_items oi ON oi.id = ri.order_item_id
         WHERE ri.return_id = ?`,
        [r.id]
      );

      return {
        id: r.id,
        orderId: r.order_id,
        orderNumber: r.order_number,
        branchId: r.branch_id,
        currency: r.currency,
        orderTotalMinor: Number(r.order_total_minor),
        requestedByUserId: r.requested_by_user_id,
        status: r.status,
        reason: r.reason,
        staffNote: r.staff_note,
        refundAmountMinor: Number(r.refund_amount_minor),
        restockInventory: Boolean(r.restock_inventory),
        reviewedBy: r.reviewed_by,
        createdAt: toIsoString(r.created_at),
        updatedAt: toIsoString(r.updated_at),
        items: items.map((it) => ({
          id: it.id,
          orderItemId: it.order_item_id,
          qty: Number(it.qty),
          conditionNote: it.condition_note,
          sku: it.sku,
          titleEn: it.title_en,
          titleAr: it.title_ar,
        })),
      };
    })
  );

  return result;
}

function mapDecisionToStatus(
  decision?: 'approve' | 'reject' | 'mark_received' | 'refund_pending' | 'refund'
): ReturnStatus | undefined {
  switch (decision) {
    case 'approve':
      return 'approved';
    case 'reject':
      return 'rejected';
    case 'mark_received':
      return 'item_received';
    case 'refund_pending':
      return 'refund_pending';
    case 'refund':
      return 'refunded';
    default:
      return undefined;
  }
}

export async function decideReturn(
  db: DbClient,
  returnId: string,
  rawInput: unknown,
  auth: ResolvedAuthContext,
  audit: AuditActorMeta
) {
  const data = decideReturnSchema.parse(rawInput);
  const targetStatus = data.toStatus ?? mapDecisionToStatus(data.decision)!;

  const existing = await db.get<ReturnRow>('SELECT * FROM returns WHERE id = ?', [returnId]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Return request not found');
  }

  const order = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [existing.order_id]);
  if (!order) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Associated order not found');
  }

  assertBranchAccess(auth, order.branch_id);
  assertTransition('return', RETURN_TRANSITIONS, existing.status, targetStatus);

  const effectiveRefundMinor =
    data.refundAmountMinor !== undefined
      ? data.refundAmountMinor
      : Number(existing.refund_amount_minor);
  const effectiveRestock =
    data.restockInventory !== undefined
      ? data.restockInventory
      : Boolean(existing.restock_inventory);

  if (effectiveRefundMinor > Number(order.total_minor)) {
    throw new AppError(
      422,
      ErrorCodes.AMOUNT_MISMATCH,
      'Refund amount cannot exceed order total'
    );
  }

  const now = nowIso();
  const reviewerId = audit.effectiveUserId ?? audit.actorUserId;

  const outcome = await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE returns
       SET status = ?, staff_note = ?, refund_amount_minor = ?, restock_inventory = ?,
           reviewed_by = ?, updated_at = ?
       WHERE id = ?`,
      [
        targetStatus,
        data.staffNote !== undefined ? data.staffNote : existing.staff_note,
        effectiveRefundMinor,
        effectiveRestock,
        reviewerId,
        now,
        existing.id,
      ]
    );

    let refundResult: { refundTxId: string; newPaymentStatus: 'partially_refunded' | 'refunded' } | null =
      null;

    if (targetStatus === 'refunded') {
      if (effectiveRestock) {
        const retItems = await tx.query<{ variant_id: string; qty: number }>(
          `SELECT oi.variant_id, ri.qty
           FROM return_items ri
           JOIN order_items oi ON oi.id = ri.order_item_id
           WHERE ri.return_id = ?`,
          [existing.id]
        );
        if (retItems.length > 0) {
          await restockInventory(
            tx,
            retItems.map((it) => ({
              branchId: order.branch_id,
              variantId: it.variant_id,
              qty: Number(it.qty),
            }))
          );
        }
      }

      if (effectiveRefundMinor > 0) {
        refundResult = await invokeRecordRefundForOrder(
          tx,
          {
            orderId: order.id,
            returnId: existing.id,
            amountMinor: effectiveRefundMinor,
            reason: data.staffNote ?? existing.reason,
            actorUserId: reviewerId,
          },
          audit
        );
      }

      const orderedQtyRow = await tx.get<{ total_ordered: number | string | null }>(
        'SELECT COALESCE(SUM(qty), 0) AS total_ordered FROM order_items WHERE order_id = ?',
        [order.id]
      );
      const returnedQtyRow = await tx.get<{ total_returned: number | string | null }>(
        `SELECT COALESCE(SUM(ri.qty), 0) AS total_returned
         FROM return_items ri
         JOIN returns r ON r.id = ri.return_id
         WHERE r.order_id = ? AND r.status = 'refunded'`,
        [order.id]
      );
      const totalOrderedQty = Number(orderedQtyRow?.total_ordered ?? 0);
      const totalReturnedQty = Number(returnedQtyRow?.total_returned ?? 0);
      const allItemsReturned = totalOrderedQty > 0 && totalReturnedQty >= totalOrderedQty;

      const paidRow = await tx.get<{ total_paid: number | string | null }>(
        `SELECT COALESCE(SUM(amount_minor), 0) AS total_paid
         FROM payment_transactions
         WHERE order_id = ? AND tx_type IN ('charge', 'cod_collection')
           AND status IN ('paid', 'partially_refunded', 'refunded')`,
        [order.id]
      );
      const refundedPayRow = await tx.get<{ total_refunded: number | string | null }>(
        `SELECT COALESCE(SUM(amount_minor), 0) AS total_refunded
         FROM payment_transactions
         WHERE order_id = ? AND tx_type = 'refund' AND status = 'paid'`,
        [order.id]
      );
      const totalPaidMinor = Number(paidRow?.total_paid ?? 0);
      const totalRefundedMinor = Number(refundedPayRow?.total_refunded ?? 0);
      const fullyRefundedPayment =
        refundResult?.newPaymentStatus === 'refunded' ||
        (totalPaidMinor > 0 && totalRefundedMinor >= totalPaidMinor);

      if (
        (allItemsReturned || fullyRefundedPayment) &&
        canTransition(ORDER_TRANSITIONS, order.order_status, 'returned')
      ) {
        await tx.run('UPDATE orders SET order_status = ?, updated_at = ? WHERE id = ?', [
          'returned',
          now,
          order.id,
        ]);
        await recordOrderStatusHistory(tx, {
          orderId: order.id,
          domain: 'order',
          fromStatus: order.order_status,
          toStatus: 'returned',
          actorUserId: reviewerId,
          note: `Return ${existing.id} completed full order return`,
        });
      }
    }

    await recordOrderStatusHistory(tx, {
      orderId: order.id,
      domain: 'return',
      fromStatus: existing.status,
      toStatus: targetStatus,
      actorUserId: reviewerId,
      note: data.staffNote ?? null,
    });

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: reviewerId,
      impersonationId: audit.impersonationId ?? null,
      action: `return.${targetStatus}`,
      resourceType: 'return',
      resourceId: existing.id,
      branchId: order.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: {
        status: existing.status,
        refundAmountMinor: Number(existing.refund_amount_minor),
        restockInventory: Boolean(existing.restock_inventory),
      },
      after: {
        status: targetStatus,
        refundAmountMinor: effectiveRefundMinor,
        restockInventory: effectiveRestock,
        refundResult,
      },
    });

    await enqueueNotification(tx, {
      dedupKey: `return-status:${existing.id}:${targetStatus}`,
      channel: 'in_app',
      recipient: order.guest_email ?? order.guest_phone ?? order.user_id ?? 'customer',
      templateKey: 'return_status_updated',
      userId: order.user_id,
      orderId: order.id,
      titleEn: `Return ${targetStatus.replace(/_/g, ' ')} for ${order.order_number}`,
      titleAr: `تحديث طلب الاسترجاع للطلب ${order.order_number}`,
      bodyEn: `Your return request status is now ${targetStatus.replace(/_/g, ' ')}.`,
      bodyAr: `أصبحت حالة طلب الاسترجاع الآن: ${targetStatus}.`,
      payload: {
        returnId: existing.id,
        orderId: order.id,
        orderNumber: order.order_number,
        status: targetStatus,
        refundResult,
      },
    });

    return {
      id: existing.id,
      orderId: order.id,
      orderNumber: order.order_number,
      status: targetStatus,
      refundAmountMinor: effectiveRefundMinor,
      restockInventory: effectiveRestock,
      staffNote: data.staffNote ?? existing.staff_note,
      refundResult,
      updatedAt: now,
    };
  });

  return outcome;
}
