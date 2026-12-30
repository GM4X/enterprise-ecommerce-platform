import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  ErrorCodes,
  ORDER_TRANSITIONS,
  assertTransition,
  canTransition,
  nowIso,
  type OrderStatus,
} from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog } from '../security/audit.js';
import { assertAuthenticated, assertBranchAccess } from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import type { AuditActorMeta } from './business.js';
import { commitReservation, releaseReservation, restockInventory } from './inventory.js';
import { enqueueNotification } from './notifications.js';

export const orderStatusUpdateSchema = z.object({
  toStatus: z.enum([
    'pending_confirmation',
    'confirmed',
    'preparing',
    'ready_for_dispatch',
    'out_for_delivery',
    'delivered',
    'delivery_failed',
    'completed',
    'cancelled',
    'returned',
  ]),
  note: z.string().trim().max(500).optional(),
});

export interface OrderRow {
  id: string;
  order_number: string;
  tracking_token: string;
  user_id: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  guest_name: string | null;
  branch_id: string;
  fulfillment_type: 'delivery' | 'branch_pickup';
  order_status: OrderStatus;
  payment_status: string;
  delivery_status: string;
  currency: string;
  subtotal_minor: number;
  discount_minor: number;
  delivery_fee_minor: number;
  tax_minor: number;
  loyalty_discount_minor: number;
  total_minor: number;
  coupon_code: string | null;
  shipping_address_json: string;
  is_urgent: number | boolean;
  idempotency_key: string | null;
  placed_at: string;
  updated_at: string;
}

export interface OrderSummaryDTO {
  id: string;
  orderNumber: string;
  branchId: string;
  branchCode?: string;
  branchNameEn?: string;
  branchNameAr?: string;
  userId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  fulfillmentType: 'delivery' | 'branch_pickup';
  orderStatus: OrderStatus;
  paymentStatus: string;
  deliveryStatus: string;
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  taxMinor: number;
  loyaltyDiscountMinor: number;
  totalMinor: number;
  couponCode: string | null;
  shippingAddress: Record<string, unknown>;
  isUrgent: boolean;
  placedAt: string;
  updatedAt: string;
}

function toIsoString(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeTokenCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAllowedBranchIdsForUser(auth: ResolvedAuthContext): string[] | null {
  const hasGlobalAdminRole = auth.user.roles.some(
    (r) => !r.isBranchScoped && r.slug !== 'customer' && r.slug !== 'guest' && r.slug !== 'courier'
  );
  if (hasGlobalAdminRole) return null;

  const ids = new Set<string>();
  if (auth.user.branchId) ids.add(auth.user.branchId);
  for (const r of auth.user.roles) {
    if (r.branchId) ids.add(r.branchId);
  }
  return Array.from(ids);
}

export function mapOrderSummary(
  row: OrderRow & {
    branch_code?: string;
    branch_name_en?: string;
    branch_name_ar?: string;
    user_full_name?: string | null;
    user_email?: string | null;
    user_phone?: string | null;
  }
): OrderSummaryDTO {
  return {
    id: row.id,
    orderNumber: row.order_number,
    branchId: row.branch_id,
    branchCode: row.branch_code,
    branchNameEn: row.branch_name_en,
    branchNameAr: row.branch_name_ar,
    userId: row.user_id,
    customerName: row.user_full_name ?? row.guest_name,
    customerEmail: row.user_email ?? row.guest_email,
    customerPhone: row.user_phone ?? row.guest_phone,
    fulfillmentType: row.fulfillment_type,
    orderStatus: row.order_status,
    paymentStatus: row.payment_status,
    deliveryStatus: row.delivery_status,
    currency: row.currency,
    subtotalMinor: Number(row.subtotal_minor),
    discountMinor: Number(row.discount_minor),
    deliveryFeeMinor: Number(row.delivery_fee_minor),
    taxMinor: Number(row.tax_minor),
    loyaltyDiscountMinor: Number(row.loyalty_discount_minor),
    totalMinor: Number(row.total_minor),
    couponCode: row.coupon_code,
    shippingAddress: safeParseJson<Record<string, unknown>>(row.shipping_address_json, {}),
    isUrgent: Boolean(row.is_urgent),
    placedAt: toIsoString(row.placed_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export async function recordOrderStatusHistory(
  tx: DbExecutor,
  params: {
    orderId: string;
    domain: 'order' | 'payment' | 'delivery' | 'return';
    fromStatus: string | null;
    toStatus: string;
    actorUserId?: string | null;
    note?: string | null;
  }
): Promise<void> {
  await tx.run(
    `INSERT INTO order_status_history (
      id, order_id, domain, from_status, to_status, actor_user_id, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      params.orderId,
      params.domain,
      params.fromStatus,
      params.toStatus,
      params.actorUserId ?? null,
      params.note ?? null,
      nowIso(),
    ]
  );
}

export async function listCustomerOrders(
  db: DbExecutor,
  userId: string,
  options: { page?: number; limit?: number } = {}
): Promise<{ items: OrderSummaryDTO[]; total: number; page: number; limit: number }> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(50, Math.max(1, options.limit ?? 20));
  const offset = (page - 1) * limit;

  const countRow = await db.get<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM orders WHERE user_id = ?',
    [userId]
  );

  const rows = await db.query<
    OrderRow & {
      branch_code: string;
      branch_name_en: string;
      branch_name_ar: string;
    }
  >(
    `SELECT o.*, b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar
     FROM orders o
     JOIN branches b ON b.id = o.branch_id
     WHERE o.user_id = ?
     ORDER BY o.placed_at DESC
     LIMIT ? OFFSET ?`,
    [userId, limit, offset]
  );

  return {
    items: rows.map(mapOrderSummary),
    total: Number(countRow?.cnt ?? 0),
    page,
    limit,
  };
}

export async function listAdminOrders(
  db: DbExecutor,
  filters: {
    branchId?: string;
    orderStatus?: string;
    paymentStatus?: string;
    deliveryStatus?: string;
    q?: string;
    page?: number;
    limit?: number;
  },
  auth: ResolvedAuthContext
): Promise<{ items: OrderSummaryDTO[]; total: number; page: number; limit: number }> {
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
    if (allowedBranches.length === 0) {
      return { items: [], total: 0, page: 1, limit: filters.limit ?? 20 };
    }
    where.push(`o.branch_id IN (${allowedBranches.map(() => '?').join(', ')})`);
    params.push(...allowedBranches);
  }

  if (filters.orderStatus) {
    where.push('o.order_status = ?');
    params.push(filters.orderStatus);
  }
  if (filters.paymentStatus) {
    where.push('o.payment_status = ?');
    params.push(filters.paymentStatus);
  }
  if (filters.deliveryStatus) {
    where.push('o.delivery_status = ?');
    params.push(filters.deliveryStatus);
  }
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().toLowerCase()}%`;
    where.push(
      `(LOWER(o.order_number) LIKE ? OR LOWER(COALESCE(o.guest_email, '')) LIKE ? OR LOWER(COALESCE(o.guest_phone, '')) LIKE ? OR LOWER(COALESCE(u.full_name, o.guest_name, '')) LIKE ?)`
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const offset = (page - 1) * limit;

  const countRow = await db.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     ${whereSql}`,
    params
  );

  const rows = await db.query<
    OrderRow & {
      branch_code: string;
      branch_name_en: string;
      branch_name_ar: string;
      user_full_name: string | null;
      user_email: string | null;
      user_phone: string | null;
    }
  >(
    `SELECT o.*, b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar,
            u.full_name AS user_full_name, u.email AS user_email, u.phone AS user_phone
     FROM orders o
     JOIN branches b ON b.id = o.branch_id
     LEFT JOIN users u ON u.id = o.user_id
     ${whereSql}
     ORDER BY o.placed_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows.map(mapOrderSummary),
    total: Number(countRow?.cnt ?? 0),
    page,
    limit,
  };
}

export async function authorizeOrderRead(
  db: DbExecutor,
  orderNumber: string,
  ctx: {
    auth?: ResolvedAuthContext | null;
    trackingToken?: string | null;
  }
): Promise<{
  order: OrderRow;
  accessType: 'staff' | 'owner' | 'guest' | 'courier';
}> {
  const order = await db.get<OrderRow>('SELECT * FROM orders WHERE order_number = ?', [
    orderNumber.trim(),
  ]);
  if (!order) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
  }

  if (ctx.trackingToken && safeTokenCompare(order.tracking_token, ctx.trackingToken.trim())) {
    return { order, accessType: 'guest' };
  }

  if (ctx.auth) {
    const auth = assertAuthenticated(ctx.auth);
    if (order.user_id && order.user_id === auth.user.id) {
      return { order, accessType: 'owner' };
    }

    if (auth.user.permissions.includes('orders:read')) {
      // Check if user is ONLY a courier vs staff
      const isCourierOnly =
        auth.user.roles.some((r) => r.slug === 'courier') &&
        !auth.user.roles.some(
          (r) => r.slug !== 'courier' && r.slug !== 'customer' && r.slug !== 'guest'
        );

      if (isCourierOnly) {
        const assigned = await db.get<{ id: string }>(
          `SELECT ca.id
           FROM courier_assignments ca
           JOIN couriers c ON c.id = ca.courier_id
           WHERE ca.order_id = ? AND c.user_id = ?`,
          [order.id, auth.user.id]
        );
        if (assigned) {
          return { order, accessType: 'courier' };
        }
      } else {
        assertBranchAccess(auth, order.branch_id);
        return { order, accessType: 'staff' };
      }
    }
  }

  if (!ctx.auth) {
    throw new AppError(401, ErrorCodes.UNAUTHORIZED, 'Authentication or valid tracking token required');
  }
  throw new AppError(403, ErrorCodes.FORBIDDEN, 'Not authorized to access this order');
}

export async function getOrderDetailForTracking(
  db: DbExecutor,
  orderNumber: string,
  ctx: {
    auth?: ResolvedAuthContext | null;
    trackingToken?: string | null;
  }
) {
  const { order, accessType } = await authorizeOrderRead(db, orderNumber, ctx);

  const branch = await db.get<{
    id: string;
    code: string;
    name_en: string;
    name_ar: string;
    address_en: string;
    address_ar: string;
    phone: string | null;
  }>('SELECT id, code, name_en, name_ar, address_en, address_ar, phone FROM branches WHERE id = ?', [
    order.branch_id,
  ]);

  const owner = order.user_id
    ? await db.get<{ full_name: string; email: string | null; phone: string | null }>(
        'SELECT full_name, email, phone FROM users WHERE id = ?',
        [order.user_id]
      )
    : undefined;

  const items = await db.query<{
    id: string;
    product_id: string;
    variant_id: string;
    sku: string;
    title_en: string;
    title_ar: string;
    qty: number;
    unit_price_minor: number;
    discount_minor: number;
    line_total_minor: number;
    weight_grams: number;
  }>('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC', [order.id]);

  const history = await db.query<{
    id: string;
    domain: string;
    from_status: string | null;
    to_status: string;
    actor_user_id: string | null;
    note: string | null;
    created_at: string;
  }>('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC', [order.id]);

  const payments = await db.query<{
    id: string;
    payment_method_id: string;
    provider_code: string;
    tx_type: string;
    status: string;
    amount_minor: number;
    currency: string;
    transaction_reference: string | null;
    rejection_reason: string | null;
    expires_at: string | null;
    created_at: string;
    method_name_en: string;
    method_name_ar: string;
    method_mode: string;
  }>(
    `SELECT pt.id, pt.payment_method_id, pt.provider_code, pt.tx_type, pt.status,
            pt.amount_minor, pt.currency, pt.transaction_reference, pt.rejection_reason,
            pt.expires_at, pt.created_at,
            pm.name_en AS method_name_en, pm.name_ar AS method_name_ar, pm.mode AS method_mode
     FROM payment_transactions pt
     JOIN payment_methods pm ON pm.id = pt.payment_method_id
     WHERE pt.order_id = ?
     ORDER BY pt.created_at DESC`,
    [order.id]
  );

  const receipts = await db.query<{
    id: string;
    payment_transaction_id: string;
    uploaded_file_id: string;
    original_filename: string;
    mime_type: string;
    created_at: string;
  }>(
    `SELECT pr.id, pr.payment_transaction_id, pr.uploaded_file_id, pr.original_filename, pr.mime_type, pr.created_at
     FROM payment_receipts pr
     JOIN payment_transactions pt ON pt.id = pr.payment_transaction_id
     WHERE pt.order_id = ?
     ORDER BY pr.created_at DESC`,
    [order.id]
  );

  const latestAssignment = await db.get<{
    id: string;
    courier_id: string;
    status: string;
    assigned_at: string;
    accept_deadline_at: string;
    responded_at: string | null;
    picked_up_at: string | null;
    delivered_at: string | null;
    failure_reason: string | null;
    pod_type: string;
    pod_file_id: string | null;
    cod_collected_minor: number | null;
    courier_name: string;
    vehicle_type: string;
    plate_number: string | null;
    location_sharing_enabled: number | boolean;
  }>(
    `SELECT ca.id, ca.courier_id, ca.status, ca.assigned_at, ca.accept_deadline_at,
            ca.responded_at, ca.picked_up_at, ca.delivered_at, ca.failure_reason,
            ca.pod_type, ca.pod_file_id, ca.cod_collected_minor,
            u.full_name AS courier_name, c.vehicle_type, c.plate_number, c.location_sharing_enabled
     FROM courier_assignments ca
     JOIN couriers c ON c.id = ca.courier_id
     JOIN users u ON u.id = c.user_id
     WHERE ca.order_id = ?
     ORDER BY ca.assigned_at DESC
     LIMIT 1`,
    [order.id]
  );

  let latestLocation: {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
    recordedAt: string;
  } | null = null;

  if (
    latestAssignment &&
    Boolean(latestAssignment.location_sharing_enabled) &&
    ['accepted', 'picked_up', 'in_transit', 'arrived'].includes(latestAssignment.status)
  ) {
    const loc = await db.get<{
      latitude: number;
      longitude: number;
      accuracy_meters: number | null;
      recorded_at: string;
    }>(
      `SELECT latitude, longitude, accuracy_meters, recorded_at
       FROM courier_locations
       WHERE order_id = ? AND courier_id = ?
       ORDER BY recorded_at DESC
       LIMIT 1`,
      [order.id, latestAssignment.courier_id]
    );
    if (loc) {
      latestLocation = {
        latitude: Number(loc.latitude),
        longitude: Number(loc.longitude),
        accuracyMeters: loc.accuracy_meters !== null ? Number(loc.accuracy_meters) : null,
        recordedAt: toIsoString(loc.recorded_at),
      };
    }
  }

  const returnRows = await db.query<{
    id: string;
    status: string;
    reason: string;
    staff_note: string | null;
    refund_amount_minor: number;
    restock_inventory: number | boolean;
    created_at: string;
    updated_at: string;
  }>('SELECT * FROM returns WHERE order_id = ? ORDER BY created_at DESC', [order.id]);

  const returnItems = await db.query<{
    id: string;
    return_id: string;
    order_item_id: string;
    qty: number;
    condition_note: string | null;
  }>(
    `SELECT ri.*
     FROM return_items ri
     JOIN returns r ON r.id = ri.return_id
     WHERE r.order_id = ?`,
    [order.id]
  );

  const itemsByReturn = new Map<string, typeof returnItems>();
  for (const ri of returnItems) {
    const list = itemsByReturn.get(ri.return_id) ?? [];
    list.push(ri);
    itemsByReturn.set(ri.return_id, list);
  }

  return {
    accessType,
    order: mapOrderSummary({
      ...order,
      branch_code: branch?.code,
      branch_name_en: branch?.name_en,
      branch_name_ar: branch?.name_ar,
      user_full_name: owner?.full_name ?? null,
      user_email: owner?.email ?? null,
      user_phone: owner?.phone ?? null,
    }),
    branch: branch
      ? {
          id: branch.id,
          code: branch.code,
          nameEn: branch.name_en,
          nameAr: branch.name_ar,
          addressEn: branch.address_en,
          addressAr: branch.address_ar,
          phone: branch.phone,
        }
      : null,
    items: items.map((it) => ({
      id: it.id,
      productId: it.product_id,
      variantId: it.variant_id,
      sku: it.sku,
      titleEn: it.title_en,
      titleAr: it.title_ar,
      qty: Number(it.qty),
      unitPriceMinor: Number(it.unit_price_minor),
      discountMinor: Number(it.discount_minor),
      lineTotalMinor: Number(it.line_total_minor),
      weightGrams: Number(it.weight_grams),
    })),
    timeline: history.map((h) => ({
      id: h.id,
      domain: h.domain,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      actorUserId: h.actor_user_id,
      note: h.note,
      createdAt: toIsoString(h.created_at),
    })),
    payments: payments.map((p) => ({
      id: p.id,
      paymentMethodId: p.payment_method_id,
      providerCode: p.provider_code,
      methodNameEn: p.method_name_en,
      methodNameAr: p.method_name_ar,
      methodMode: p.method_mode,
      txType: p.tx_type,
      status: p.status,
      amountMinor: Number(p.amount_minor),
      currency: p.currency,
      transactionReference: p.transaction_reference,
      rejectionReason: p.rejection_reason,
      expiresAt: p.expires_at ? toIsoString(p.expires_at) : null,
      createdAt: toIsoString(p.created_at),
      receipts: receipts
        .filter((r) => r.payment_transaction_id === p.id)
        .map((r) => ({
          id: r.id,
          uploadedFileId: r.uploaded_file_id,
          originalFilename: r.original_filename,
          mimeType: r.mime_type,
          createdAt: toIsoString(r.created_at),
        })),
    })),
    delivery: latestAssignment
      ? {
          assignmentId: latestAssignment.id,
          courierId: latestAssignment.courier_id,
          status: latestAssignment.status,
          courierName: latestAssignment.courier_name,
          vehicleType: latestAssignment.vehicle_type,
          plateNumber: latestAssignment.plate_number,
          assignedAt: toIsoString(latestAssignment.assigned_at),
          acceptDeadlineAt: toIsoString(latestAssignment.accept_deadline_at),
          respondedAt: latestAssignment.responded_at ? toIsoString(latestAssignment.responded_at) : null,
          pickedUpAt: latestAssignment.picked_up_at ? toIsoString(latestAssignment.picked_up_at) : null,
          deliveredAt: latestAssignment.delivered_at ? toIsoString(latestAssignment.delivered_at) : null,
          failureReason: latestAssignment.failure_reason,
          podType: latestAssignment.pod_type,
          podFileId: latestAssignment.pod_file_id,
          codCollectedMinor:
            latestAssignment.cod_collected_minor !== null
              ? Number(latestAssignment.cod_collected_minor)
              : null,
          latestLocation,
        }
      : null,
    returns: returnRows.map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.reason,
      staffNote: r.staff_note,
      refundAmountMinor: Number(r.refund_amount_minor),
      restockInventory: Boolean(r.restock_inventory),
      createdAt: toIsoString(r.created_at),
      updatedAt: toIsoString(r.updated_at),
      items: (itemsByReturn.get(r.id) ?? []).map((ri) => ({
        id: ri.id,
        orderItemId: ri.order_item_id,
        qty: Number(ri.qty),
        conditionNote: ri.condition_note,
      })),
    })),
  };
}

export async function transitionOrderStatus(
  db: DbClient,
  orderIdOrNumber: string,
  input: z.infer<typeof orderStatusUpdateSchema>,
  auth: ResolvedAuthContext,
  audit: AuditActorMeta
): Promise<OrderSummaryDTO> {
  const data = orderStatusUpdateSchema.parse(input);
  const existing = await db.get<OrderRow>(
    'SELECT * FROM orders WHERE id = ? OR order_number = ?',
    [orderIdOrNumber, orderIdOrNumber]
  );
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
  }

  assertBranchAccess(auth, existing.branch_id);
  assertTransition('order', ORDER_TRANSITIONS, existing.order_status, data.toStatus);

  const now = nowIso();

  await db.transaction(async (tx) => {
    let nextDeliveryStatus = existing.delivery_status;
    if (existing.fulfillment_type === 'branch_pickup' && data.toStatus === 'delivered') {
      nextDeliveryStatus = 'delivered';
    }

    await tx.run(
      `UPDATE orders SET order_status = ?, delivery_status = ?, updated_at = ? WHERE id = ?`,
      [data.toStatus, nextDeliveryStatus, now, existing.id]
    );

    if (data.toStatus === 'cancelled') {
      await releaseReservation(tx, existing.id, 'released');

      const committedRows = await tx.query<{
        branch_id: string;
        variant_id: string;
        qty: number;
      }>(
        `SELECT branch_id, variant_id, qty
         FROM inventory_reservations
         WHERE order_id = ? AND status = 'committed'`,
        [existing.id]
      );
      if (committedRows.length > 0) {
        await restockInventory(
          tx,
          committedRows.map((row) => ({
            branchId: row.branch_id,
            variantId: row.variant_id,
            qty: Number(row.qty),
          }))
        );
        await tx.run(
          `UPDATE inventory_reservations
           SET status = 'released', updated_at = ?
           WHERE order_id = ? AND status = 'committed'`,
          [now, existing.id]
        );
      }
    } else if (
      data.toStatus === 'ready_for_dispatch' ||
      data.toStatus === 'out_for_delivery' ||
      data.toStatus === 'delivered' ||
      data.toStatus === 'completed'
    ) {
      await commitReservation(tx, existing.id);
    }

    await recordOrderStatusHistory(tx, {
      orderId: existing.id,
      domain: 'order',
      fromStatus: existing.order_status,
      toStatus: data.toStatus,
      actorUserId: audit.effectiveUserId ?? audit.actorUserId,
      note: data.note ?? null,
    });

    if (nextDeliveryStatus !== existing.delivery_status) {
      await recordOrderStatusHistory(tx, {
        orderId: existing.id,
        domain: 'delivery',
        fromStatus: existing.delivery_status,
        toStatus: nextDeliveryStatus,
        actorUserId: audit.effectiveUserId ?? audit.actorUserId,
        note: 'Branch pickup completed',
      });
    }

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'order.status_transition',
      resourceType: 'order',
      resourceId: existing.id,
      branchId: existing.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { orderStatus: existing.order_status, deliveryStatus: existing.delivery_status },
      after: { orderStatus: data.toStatus, deliveryStatus: nextDeliveryStatus, note: data.note ?? null },
    });

    const recipient = existing.guest_email ?? existing.guest_phone ?? existing.user_id ?? 'customer';
    await enqueueNotification(tx, {
      dedupKey: `order-status:${existing.id}:${data.toStatus}:${now.slice(0, 19)}`,
      channel: 'in_app',
      recipient,
      templateKey: 'order_status_updated',
      userId: existing.user_id,
      orderId: existing.id,
      titleEn: `Order ${existing.order_number} updated`,
      titleAr: `تحديث حالة الطلب ${existing.order_number}`,
      bodyEn: `Your order status is now ${data.toStatus.replace(/_/g, ' ')}.`,
      bodyAr: `أصبحت حالة طلبك الآن: ${data.toStatus}.`,
      payload: {
        orderId: existing.id,
        orderNumber: existing.order_number,
        fromStatus: existing.order_status,
        toStatus: data.toStatus,
      },
    });
  });

  const updated = await db.get<
    OrderRow & {
      branch_code: string;
      branch_name_en: string;
      branch_name_ar: string;
      user_full_name: string | null;
      user_email: string | null;
      user_phone: string | null;
    }
  >(
    `SELECT o.*, b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar,
            u.full_name AS user_full_name, u.email AS user_email, u.phone AS user_phone
     FROM orders o
     JOIN branches b ON b.id = o.branch_id
     LEFT JOIN users u ON u.id = o.user_id
     WHERE o.id = ?`,
    [existing.id]
  );

  return mapOrderSummary(updated!);
}

export { canTransition };
