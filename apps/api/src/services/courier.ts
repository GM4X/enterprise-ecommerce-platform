import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  DELIVERY_TRANSITIONS,
  ErrorCodes,
  ORDER_TRANSITIONS,
  addMinutesIso,
  assertTransition,
  canTransition,
  nowIso,
  type DeliveryAssignmentStatus,
} from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import type { StorageAdapter } from '../integrations/storage/types.js';
import { writeAuditLog } from '../security/audit.js';
import { assertBranchAccess } from '../security/rbac.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import { validateUploadBuffer } from '../security/upload-validator.js';
import type { AuditActorMeta } from './business.js';
import { commitReservation } from './inventory.js';
import { enqueueNotification } from './notifications.js';
import { getAllowedBranchIdsForUser, recordOrderStatusHistory, type OrderRow } from './oms.js';

export const courierCreateSchema = z.object({
  userId: z.string().trim().min(1),
  branchId: z.string().trim().min(1),
  vehicleType: z.string().trim().min(1).max(60),
  plateNumber: z.string().trim().max(40).nullable().optional(),
  nationalId: z.string().trim().max(60).nullable().optional(),
  isAvailable: z.boolean().optional().default(true),
});

export const courierUpdateSchema = z.object({
  branchId: z.string().trim().min(1).optional(),
  vehicleType: z.string().trim().min(1).max(60).optional(),
  plateNumber: z.string().trim().max(40).nullable().optional(),
  nationalId: z.string().trim().max(60).nullable().optional(),
  isAvailable: z.boolean().optional(),
  locationSharingEnabled: z.boolean().optional(),
});

export const assignCourierSchema = z.object({
  courierId: z.string().trim().min(1).optional(),
  acceptTimeoutMinutes: z.number().int().min(1).max(120).optional().default(10),
});

export const courierRejectSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

export const courierStatusSchema = z.object({
  status: z.enum(['picked_up', 'in_transit', 'arrived', 'failed']),
  failureReason: z.string().trim().max(500).optional(),
});

export const courierAvailabilitySchema = z.object({
  isAvailable: z.boolean().optional(),
  locationSharingEnabled: z.boolean().optional(),
});

export const courierLocationSchema = z.object({
  orderId: z.string().trim().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(10000).optional().nullable(),
});

interface CourierRow {
  id: string;
  user_id: string;
  branch_id: string;
  vehicle_type: string;
  plate_number: string | null;
  national_id: string | null;
  is_available: number | boolean;
  location_sharing_enabled: number | boolean;
  active_order_count: number;
  created_at: string;
  updated_at: string;
}

interface AssignmentRow {
  id: string;
  order_id: string;
  courier_id: string;
  status: DeliveryAssignmentStatus;
  assigned_by: string | null;
  assigned_at: string;
  accept_deadline_at: string;
  responded_at: string | null;
  reject_reason: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  failure_reason: string | null;
  cod_collected_minor: number | null;
  pod_type: 'otp' | 'signature' | 'photo' | 'none';
  pod_otp_hash: string | null;
  pod_signature_data: string | null;
  pod_file_id: string | null;
}

export interface CourierDTO {
  id: string;
  userId: string;
  fullName?: string;
  email?: string | null;
  phone?: string | null;
  branchId: string;
  branchCode?: string;
  branchNameEn?: string;
  branchNameAr?: string;
  vehicleType: string;
  plateNumber: string | null;
  nationalId: string | null;
  isAvailable: boolean;
  locationSharingEnabled: boolean;
  activeOrderCount: number;
  createdAt: string;
  updatedAt: string;
}

function toIsoString(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

export function hashPodOtp(otp: string): string {
  return crypto.createHash('sha256').update(otp.trim(), 'utf8').digest('hex');
}

function safeHexCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function mapCourier(
  row: CourierRow & {
    full_name?: string;
    email?: string | null;
    phone?: string | null;
    branch_code?: string;
    branch_name_en?: string;
    branch_name_ar?: string;
  }
): CourierDTO {
  return {
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    branchId: row.branch_id,
    branchCode: row.branch_code,
    branchNameEn: row.branch_name_en,
    branchNameAr: row.branch_name_ar,
    vehicleType: row.vehicle_type,
    plateNumber: row.plate_number,
    nationalId: row.national_id,
    isAvailable: Boolean(row.is_available),
    locationSharingEnabled: Boolean(row.location_sharing_enabled),
    activeOrderCount: Number(row.active_order_count),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

// ---------------- Admin Courier CRUD ----------------

export async function listCouriers(
  db: DbExecutor,
  filters: { branchId?: string; availableOnly?: boolean },
  auth: ResolvedAuthContext
): Promise<CourierDTO[]> {
  if (filters.branchId) {
    assertBranchAccess(auth, filters.branchId);
  }
  const allowedBranches = getAllowedBranchIdsForUser(auth);

  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.branchId) {
    where.push('c.branch_id = ?');
    params.push(filters.branchId);
  } else if (allowedBranches !== null) {
    if (allowedBranches.length === 0) return [];
    where.push(`c.branch_id IN (${allowedBranches.map(() => '?').join(', ')})`);
    params.push(...allowedBranches);
  }

  if (filters.availableOnly) {
    where.push('c.is_available = ?');
    params.push(true);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query<
    CourierRow & {
      full_name: string;
      email: string | null;
      phone: string | null;
      branch_code: string;
      branch_name_en: string;
      branch_name_ar: string;
    }
  >(
    `SELECT c.*, u.full_name, u.email, u.phone,
            b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar
     FROM couriers c
     JOIN users u ON u.id = c.user_id
     JOIN branches b ON b.id = c.branch_id
     ${whereSql}
     ORDER BY c.active_order_count ASC, u.full_name ASC`,
    params
  );

  return rows.map(mapCourier);
}

export async function createCourier(
  db: DbClient,
  input: z.infer<typeof courierCreateSchema>,
  auth: ResolvedAuthContext,
  audit: AuditActorMeta
): Promise<CourierDTO> {
  const data = courierCreateSchema.parse(input);
  assertBranchAccess(auth, data.branchId);

  const user = await db.get<{ id: string; full_name: string }>(
    'SELECT id, full_name FROM users WHERE id = ?',
    [data.userId]
  );
  if (!user) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'User not found');
  }

  const branch = await db.get<{ id: string }>('SELECT id FROM branches WHERE id = ?', [data.branchId]);
  if (!branch) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found');
  }

  const existing = await db.get<{ id: string }>('SELECT id FROM couriers WHERE user_id = ?', [
    data.userId,
  ]);
  if (existing) {
    throw new AppError(409, ErrorCodes.CONFLICT, 'Courier profile already exists for this user');
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO couriers (
        id, user_id, branch_id, vehicle_type, plate_number, national_id,
        is_available, location_sharing_enabled, active_order_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        id,
        data.userId,
        data.branchId,
        data.vehicleType,
        data.plateNumber ?? null,
        data.nationalId ?? null,
        data.isAvailable,
        false,
        now,
        now,
      ]
    );

    // Ensure user has courier role if not already assigned
    const courierRole = await tx.get<{ id: string }>(
      "SELECT id FROM roles WHERE slug = 'courier'"
    );
    if (courierRole) {
      const hasRoleRow = await tx.get<{ id: string }>(
        'SELECT id FROM user_roles WHERE user_id = ? AND role_id = ?',
        [data.userId, courierRole.id]
      );
      if (!hasRoleRow) {
        await tx.run(
          `INSERT INTO user_roles (id, user_id, role_id, branch_id, assigned_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), data.userId, courierRole.id, data.branchId, audit.actorUserId, now]
        );
      }
    }

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'courier.create',
      resourceType: 'courier',
      resourceId: id,
      branchId: data.branchId,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: data,
    });
  });

  const row = await db.get<
    CourierRow & {
      full_name: string;
      email: string | null;
      phone: string | null;
      branch_code: string;
      branch_name_en: string;
      branch_name_ar: string;
    }
  >(
    `SELECT c.*, u.full_name, u.email, u.phone,
            b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar
     FROM couriers c
     JOIN users u ON u.id = c.user_id
     JOIN branches b ON b.id = c.branch_id
     WHERE c.id = ?`,
    [id]
  );

  return mapCourier(row!);
}

export async function updateCourier(
  db: DbClient,
  courierId: string,
  input: z.infer<typeof courierUpdateSchema>,
  auth: ResolvedAuthContext,
  audit: AuditActorMeta
): Promise<CourierDTO> {
  const data = courierUpdateSchema.parse(input);
  const existing = await db.get<CourierRow>('SELECT * FROM couriers WHERE id = ?', [courierId]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Courier not found');
  }

  assertBranchAccess(auth, existing.branch_id);
  if (data.branchId) {
    assertBranchAccess(auth, data.branchId);
    const branch = await db.get<{ id: string }>('SELECT id FROM branches WHERE id = ?', [
      data.branchId,
    ]);
    if (!branch) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Target branch not found');
    }
  }

  const now = nowIso();
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE couriers SET
        branch_id = ?, vehicle_type = ?, plate_number = ?, national_id = ?,
        is_available = ?, location_sharing_enabled = ?, updated_at = ?
       WHERE id = ?`,
      [
        data.branchId ?? existing.branch_id,
        data.vehicleType ?? existing.vehicle_type,
        data.plateNumber !== undefined ? data.plateNumber : existing.plate_number,
        data.nationalId !== undefined ? data.nationalId : existing.national_id,
        data.isAvailable !== undefined ? data.isAvailable : Boolean(existing.is_available),
        data.locationSharingEnabled !== undefined
          ? data.locationSharingEnabled
          : Boolean(existing.location_sharing_enabled),
        now,
        courierId,
      ]
    );

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'courier.update',
      resourceType: 'courier',
      resourceId: courierId,
      branchId: data.branchId ?? existing.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: mapCourier(existing),
      after: data,
    });
  });

  const row = await db.get<
    CourierRow & {
      full_name: string;
      email: string | null;
      phone: string | null;
      branch_code: string;
      branch_name_en: string;
      branch_name_ar: string;
    }
  >(
    `SELECT c.*, u.full_name, u.email, u.phone,
            b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar
     FROM couriers c
     JOIN users u ON u.id = c.user_id
     JOIN branches b ON b.id = c.branch_id
     WHERE c.id = ?`,
    [courierId]
  );

  return mapCourier(row!);
}

export async function deleteCourier(
  db: DbClient,
  courierId: string,
  auth: ResolvedAuthContext,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<CourierRow>('SELECT * FROM couriers WHERE id = ?', [courierId]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Courier not found');
  }
  assertBranchAccess(auth, existing.branch_id);

  const active = await db.get<{ id: string }>(
    `SELECT id FROM courier_assignments
     WHERE courier_id = ? AND status IN ('assigned', 'accepted', 'picked_up', 'in_transit', 'arrived')
     LIMIT 1`,
    [courierId]
  );
  if (active) {
    throw new AppError(409, ErrorCodes.CONFLICT, 'Cannot delete courier with active assignments');
  }

  await db.transaction(async (tx) => {
    try {
      await tx.run('DELETE FROM couriers WHERE id = ?', [courierId]);
    } catch {
      throw new AppError(
        409,
        ErrorCodes.CONFLICT,
        'Cannot delete courier with historical assignments; mark unavailable instead'
      );
    }

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'courier.delete',
      resourceType: 'courier',
      resourceId: courierId,
      branchId: existing.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: mapCourier(existing),
    });
  });
}

// ---------------- Assignment & Reassignment ----------------

async function findNextAvailableCourier(
  tx: DbExecutor,
  branchId: string,
  orderId: string
): Promise<CourierRow | undefined> {
  return tx.get<CourierRow>(
    `SELECT c.*
     FROM couriers c
     WHERE c.branch_id = ?
       AND c.is_available = ?
       AND NOT EXISTS (
         SELECT 1 FROM courier_assignments ca
         WHERE ca.order_id = ?
           AND ca.courier_id = c.id
           AND ca.status IN ('rejected', 'timed_out', 'assigned', 'accepted', 'picked_up', 'in_transit', 'arrived')
       )
     ORDER BY c.active_order_count ASC, c.created_at ASC
     LIMIT 1`,
    [branchId, true, orderId]
  );
}

async function createAssignmentRecord(
  tx: DbExecutor,
  params: {
    order: OrderRow;
    courier: CourierRow;
    assignedBy: string | null;
    acceptTimeoutMinutes: number;
    note?: string;
  }
): Promise<{ assignmentId: string; otp: string; acceptDeadlineAt: string }> {
  const assignmentId = crypto.randomUUID();
  const otp = String(crypto.randomInt(100000, 1000000));
  const podOtpHash = hashPodOtp(otp);
  const now = nowIso();
  const acceptDeadlineAt = addMinutesIso(params.acceptTimeoutMinutes);

  await tx.run(
    `INSERT INTO courier_assignments (
      id, order_id, courier_id, status, assigned_by, assigned_at, accept_deadline_at,
      pod_type, pod_otp_hash
    ) VALUES (?, ?, ?, 'assigned', ?, ?, ?, 'none', ?)`,
    [
      assignmentId,
      params.order.id,
      params.courier.id,
      params.assignedBy,
      now,
      acceptDeadlineAt,
      podOtpHash,
    ]
  );

  await tx.run('UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ?', [
    'assigned',
    now,
    params.order.id,
  ]);

  await recordOrderStatusHistory(tx, {
    orderId: params.order.id,
    domain: 'delivery',
    fromStatus: params.order.delivery_status,
    toStatus: 'assigned',
    actorUserId: params.assignedBy,
    note: params.note ?? `Assigned to courier ${params.courier.id}`,
  });

  // Notify courier (never include POD OTP!)
  await enqueueNotification(tx, {
    dedupKey: `courier-assign:${assignmentId}`,
    channel: 'in_app',
    recipient: params.courier.user_id,
    templateKey: 'courier_assignment_received',
    userId: params.courier.user_id,
    orderId: params.order.id,
    titleEn: `New delivery assignment: ${params.order.order_number}`,
    titleAr: `مهمة توصيل جديدة: ${params.order.order_number}`,
    bodyEn: `Please accept or reject order ${params.order.order_number} before ${acceptDeadlineAt}.`,
    bodyAr: `يرجى قبول أو رفض الطلب ${params.order.order_number} قبل انتهاء المهلة.`,
    payload: {
      assignmentId,
      orderId: params.order.id,
      orderNumber: params.order.order_number,
      acceptDeadlineAt,
    },
  });

  // Notify customer with POD OTP
  const customerRecipient =
    params.order.guest_email ?? params.order.guest_phone ?? params.order.user_id ?? 'customer';
  await enqueueNotification(tx, {
    dedupKey: `customer-pod-otp:${assignmentId}`,
    channel: 'in_app',
    recipient: customerRecipient,
    templateKey: 'delivery_pod_otp',
    userId: params.order.user_id,
    orderId: params.order.id,
    titleEn: `Delivery verification OTP for ${params.order.order_number}`,
    titleAr: `رمز تأكيد التسليم للطلب ${params.order.order_number}`,
    bodyEn: `Your delivery OTP code is ${otp}. Share it with the courier upon delivery.`,
    bodyAr: `رمز تأكيد التسليم الخاص بك هو ${otp}. يرجى إعطاؤه للمندوب عند الاستلام.`,
    payload: {
      orderId: params.order.id,
      orderNumber: params.order.order_number,
      otp,
    },
  });

  if (params.order.guest_phone) {
    await enqueueNotification(tx, {
      dedupKey: `customer-pod-otp-wa:${assignmentId}`,
      channel: 'whatsapp',
      recipient: params.order.guest_phone,
      templateKey: 'delivery_pod_otp',
      orderId: params.order.id,
      titleEn: `Delivery OTP ${params.order.order_number}`,
      titleAr: `رمز التسليم ${params.order.order_number}`,
      bodyEn: `Your delivery OTP for order ${params.order.order_number} is ${otp}.`,
      bodyAr: `رمز تسليم الطلب ${params.order.order_number} هو ${otp}.`,
      payload: {
        orderNumber: params.order.order_number,
        otp,
        whatsappTemplateName: 'delivery_otp',
        whatsappParams: [params.order.order_number, otp],
      },
    });
  }

  return { assignmentId, otp, acceptDeadlineAt };
}

export async function assignCourierToOrder(
  db: DbClient,
  orderIdOrNumber: string,
  input: z.infer<typeof assignCourierSchema>,
  auth: ResolvedAuthContext,
  audit: AuditActorMeta
): Promise<{
  assignmentId: string;
  orderId: string;
  orderNumber: string;
  courierId: string;
  status: 'assigned';
  acceptDeadlineAt: string;
  podOtp: string;
}> {
  const data = assignCourierSchema.parse(input);
  const order = await db.get<OrderRow>(
    'SELECT * FROM orders WHERE id = ? OR order_number = ?',
    [orderIdOrNumber, orderIdOrNumber]
  );
  if (!order) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
  }

  assertBranchAccess(auth, order.branch_id);

  if (order.fulfillment_type !== 'delivery') {
    throw new AppError(
      422,
      ErrorCodes.VALIDATION_ERROR,
      'Cannot assign a courier to a branch pickup order'
    );
  }
  if (['cancelled', 'returned', 'completed'].includes(order.order_status)) {
    throw new AppError(
      409,
      ErrorCodes.INVALID_STATE_TRANSITION,
      `Cannot assign courier when order status is '${order.order_status}'`
    );
  }

  return db.transaction(async (tx) => {
    const activeAssignment = await tx.get<{ id: string; status: string }>(
      `SELECT id, status FROM courier_assignments
       WHERE order_id = ? AND status IN ('assigned', 'accepted', 'picked_up', 'in_transit', 'arrived')
       LIMIT 1`,
      [order.id]
    );
    if (activeAssignment) {
      throw new AppError(
        409,
        ErrorCodes.CONFLICT,
        `Order already has an active assignment in status '${activeAssignment.status}'`
      );
    }

    let courier: CourierRow | undefined;
    if (data.courierId) {
      courier = await tx.get<CourierRow>('SELECT * FROM couriers WHERE id = ?', [data.courierId]);
      if (!courier) {
        throw new AppError(404, ErrorCodes.NOT_FOUND, 'Courier not found');
      }
      if (courier.branch_id !== order.branch_id) {
        throw new AppError(
          422,
          ErrorCodes.BRANCH_SCOPE_DENIED,
          'Courier does not belong to the same branch as the order'
        );
      }
      if (!Boolean(courier.is_available)) {
        throw new AppError(409, ErrorCodes.CONFLICT, 'Selected courier is currently unavailable');
      }
    } else {
      courier = await findNextAvailableCourier(tx, order.branch_id, order.id);
      if (!courier) {
        throw new AppError(
          409,
          'NO_COURIER_AVAILABLE',
          'No available courier found for this branch'
        );
      }
    }

    const created = await createAssignmentRecord(tx, {
      order,
      courier,
      assignedBy: audit.effectiveUserId ?? audit.actorUserId,
      acceptTimeoutMinutes: data.acceptTimeoutMinutes,
    });

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'courier.assign',
      resourceType: 'courier_assignment',
      resourceId: created.assignmentId,
      branchId: order.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: {
        orderId: order.id,
        orderNumber: order.order_number,
        courierId: courier.id,
        acceptDeadlineAt: created.acceptDeadlineAt,
      },
    });

    return {
      assignmentId: created.assignmentId,
      orderId: order.id,
      orderNumber: order.order_number,
      courierId: courier.id,
      status: 'assigned',
      acceptDeadlineAt: created.acceptDeadlineAt,
      podOtp: created.otp,
    };
  });
}

export async function reassignOrderToNextCourier(
  tx: DbExecutor,
  orderId: string,
  actorUserId: string | null,
  acceptTimeoutMinutes = 10
): Promise<{
  reassigned: boolean;
  newAssignmentId?: string;
  courierId?: string;
}> {
  const order = await tx.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) {
    return { reassigned: false };
  }
  if (
    order.fulfillment_type !== 'delivery' ||
    ['cancelled', 'returned', 'completed', 'delivered'].includes(order.order_status)
  ) {
    return { reassigned: false };
  }

  const nextCourier = await findNextAvailableCourier(tx, order.branch_id, order.id);
  if (!nextCourier) {
    const now = nowIso();
    await tx.run('UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ?', [
      'unassigned',
      now,
      order.id,
    ]);
    await recordOrderStatusHistory(tx, {
      orderId: order.id,
      domain: 'delivery',
      fromStatus: order.delivery_status,
      toStatus: 'unassigned',
      actorUserId,
      note: 'No eligible available courier left for automatic reassignment',
    });
    return { reassigned: false };
  }

  const created = await createAssignmentRecord(tx, {
    order,
    courier: nextCourier,
    assignedBy: actorUserId,
    acceptTimeoutMinutes,
    note: `Auto-reassigned to courier ${nextCourier.id}`,
  });

  return {
    reassigned: true,
    newAssignmentId: created.assignmentId,
    courierId: nextCourier.id,
  };
}

// ---------------- Courier PWA Self-Service ----------------

async function getCourierForUser(db: DbExecutor, userId: string): Promise<CourierRow> {
  const courier = await db.get<CourierRow>('SELECT * FROM couriers WHERE user_id = ?', [userId]);
  if (!courier) {
    throw new AppError(404, 'COURIER_NOT_FOUND', 'Courier profile not found for this user');
  }
  return courier;
}

export async function listCourierAssignments(
  db: DbExecutor,
  userId: string,
  filters: { status?: string } = {}
) {
  const courier = await getCourierForUser(db, userId);

  const where = ['ca.courier_id = ?'];
  const params: unknown[] = [courier.id];
  if (filters.status) {
    where.push('ca.status = ?');
    params.push(filters.status);
  }

  const rows = await db.query<{
    id: string;
    order_id: string;
    courier_id: string;
    status: DeliveryAssignmentStatus;
    assigned_at: string;
    accept_deadline_at: string;
    responded_at: string | null;
    reject_reason: string | null;
    picked_up_at: string | null;
    delivered_at: string | null;
    failure_reason: string | null;
    cod_collected_minor: number | null;
    pod_type: string;
    pod_file_id: string | null;
    order_number: string;
    order_status: string;
    payment_status: string;
    delivery_status: string;
    currency: string;
    total_minor: number;
    shipping_address_json: string;
    guest_name: string | null;
    guest_phone: string | null;
    customer_name: string | null;
    customer_phone: string | null;
    branch_name_en: string;
    branch_name_ar: string;
    payment_mode: string | null;
  }>(
    `SELECT ca.id, ca.order_id, ca.courier_id, ca.status, ca.assigned_at, ca.accept_deadline_at,
            ca.responded_at, ca.reject_reason, ca.picked_up_at, ca.delivered_at, ca.failure_reason,
            ca.cod_collected_minor, ca.pod_type, ca.pod_file_id,
            o.order_number, o.order_status, o.payment_status, o.delivery_status,
            o.currency, o.total_minor, o.shipping_address_json,
            o.guest_name, o.guest_phone,
            u.full_name AS customer_name, u.phone AS customer_phone,
            b.name_en AS branch_name_en, b.name_ar AS branch_name_ar,
            (
              SELECT pm.mode FROM payment_transactions pt
              JOIN payment_methods pm ON pm.id = pt.payment_method_id
              WHERE pt.order_id = o.id
              ORDER BY pt.created_at DESC LIMIT 1
            ) AS payment_mode
     FROM courier_assignments ca
     JOIN orders o ON o.id = ca.order_id
     JOIN branches b ON b.id = o.branch_id
     LEFT JOIN users u ON u.id = o.user_id
     WHERE ${where.join(' AND ')}
     ORDER BY ca.assigned_at DESC`,
    params
  );

  // Never expose pod_otp_hash to courier!
  const items = await Promise.all(
    rows.map(async (r) => {
      const orderItems = await db.query<{
        id: string;
        sku: string;
        title_en: string;
        title_ar: string;
        qty: number;
      }>('SELECT id, sku, title_en, title_ar, qty FROM order_items WHERE order_id = ?', [
        r.order_id,
      ]);

      let shippingAddress: Record<string, unknown> = {};
      try {
        shippingAddress = JSON.parse(r.shipping_address_json) as Record<string, unknown>;
      } catch {
        shippingAddress = {};
      }

      return {
        id: r.id,
        orderId: r.order_id,
        orderNumber: r.order_number,
        courierId: r.courier_id,
        status: r.status,
        orderStatus: r.order_status,
        paymentStatus: r.payment_status,
        paymentMode: r.payment_mode,
        deliveryStatus: r.delivery_status,
        currency: r.currency,
        totalMinor: Number(r.total_minor),
        codDueMinor:
          r.payment_mode === 'cod' || r.payment_status === 'cod_pending'
            ? Number(r.total_minor)
            : 0,
        customerName: r.customer_name ?? r.guest_name,
        customerPhone: r.customer_phone ?? r.guest_phone,
        branchNameEn: r.branch_name_en,
        branchNameAr: r.branch_name_ar,
        shippingAddress,
        assignedAt: toIsoString(r.assigned_at),
        acceptDeadlineAt: toIsoString(r.accept_deadline_at),
        respondedAt: r.responded_at ? toIsoString(r.responded_at) : null,
        rejectReason: r.reject_reason,
        pickedUpAt: r.picked_up_at ? toIsoString(r.picked_up_at) : null,
        deliveredAt: r.delivered_at ? toIsoString(r.delivered_at) : null,
        failureReason: r.failure_reason,
        codCollectedMinor:
          r.cod_collected_minor !== null ? Number(r.cod_collected_minor) : null,
        podType: r.pod_type,
        podFileId: r.pod_file_id,
        items: orderItems.map((it) => ({
          id: it.id,
          sku: it.sku,
          titleEn: it.title_en,
          titleAr: it.title_ar,
          qty: Number(it.qty),
        })),
      };
    })
  );

  return {
    courier: mapCourier(courier),
    assignments: items,
  };
}

export async function acceptAssignment(
  db: DbClient,
  assignmentId: string,
  userId: string,
  audit: AuditActorMeta
) {
  const courier = await getCourierForUser(db, userId);
  const assignment = await db.get<AssignmentRow>(
    'SELECT * FROM courier_assignments WHERE id = ? AND courier_id = ?',
    [assignmentId, courier.id]
  );
  if (!assignment) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Assignment not found');
  }

  assertTransition('delivery', DELIVERY_TRANSITIONS, assignment.status, 'accepted');

  const now = nowIso();
  await db.transaction(async (tx) => {
    const upd = await tx.run(
      `UPDATE courier_assignments
       SET status = 'accepted', responded_at = ?
       WHERE id = ? AND status = 'assigned'`,
      [now, assignment.id]
    );
    if (upd.changes !== 1) {
      throw new AppError(409, ErrorCodes.CONFLICT, 'Assignment is no longer in assigned state');
    }

    await tx.run(
      `UPDATE couriers
       SET active_order_count = active_order_count + 1, updated_at = ?
       WHERE id = ?`,
      [now, courier.id]
    );

    await tx.run('UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ?', [
      'accepted',
      now,
      assignment.order_id,
    ]);

    const order = await tx.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [assignment.order_id]);

    await recordOrderStatusHistory(tx, {
      orderId: assignment.order_id,
      domain: 'delivery',
      fromStatus: 'assigned',
      toStatus: 'accepted',
      actorUserId: userId,
      note: 'Courier accepted delivery assignment',
    });

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'courier.assignment_accept',
      resourceType: 'courier_assignment',
      resourceId: assignment.id,
      branchId: courier.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { status: assignment.status },
      after: { status: 'accepted' },
    });

    if (order) {
      await enqueueNotification(tx, {
        dedupKey: `assignment-accepted:${assignment.id}`,
        channel: 'in_app',
        recipient: order.guest_email ?? order.guest_phone ?? order.user_id ?? 'customer',
        templateKey: 'courier_accepted',
        userId: order.user_id,
        orderId: order.id,
        titleEn: `Courier accepted order ${order.order_number}`,
        titleAr: `قبل المندوب توصيل الطلب ${order.order_number}`,
        bodyEn: `A courier has accepted your delivery for order ${order.order_number}.`,
        bodyAr: `قبل المندوب استلام وتوصيل طلبك رقم ${order.order_number}.`,
        payload: { orderNumber: order.order_number, assignmentId: assignment.id },
      });
    }
  });

  return { assignmentId: assignment.id, status: 'accepted' as const };
}

export async function rejectAssignment(
  db: DbClient,
  assignmentId: string,
  userId: string,
  input: z.infer<typeof courierRejectSchema>,
  audit: AuditActorMeta
) {
  const data = courierRejectSchema.parse(input);
  const courier = await getCourierForUser(db, userId);
  const assignment = await db.get<AssignmentRow>(
    'SELECT * FROM courier_assignments WHERE id = ? AND courier_id = ?',
    [assignmentId, courier.id]
  );
  if (!assignment) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Assignment not found');
  }

  assertTransition('delivery', DELIVERY_TRANSITIONS, assignment.status, 'rejected');

  const now = nowIso();
  return db.transaction(async (tx) => {
    const upd = await tx.run(
      `UPDATE courier_assignments
       SET status = 'rejected', reject_reason = ?, responded_at = ?
       WHERE id = ? AND status = 'assigned'`,
      [data.reason, now, assignment.id]
    );
    if (upd.changes !== 1) {
      throw new AppError(409, ErrorCodes.CONFLICT, 'Assignment is no longer in assigned state');
    }

    await recordOrderStatusHistory(tx, {
      orderId: assignment.order_id,
      domain: 'delivery',
      fromStatus: 'assigned',
      toStatus: 'rejected',
      actorUserId: userId,
      note: data.reason,
    });

    const reassignment = await reassignOrderToNextCourier(tx, assignment.order_id, userId);

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'courier.assignment_reject',
      resourceType: 'courier_assignment',
      resourceId: assignment.id,
      branchId: courier.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { status: assignment.status },
      after: { status: 'rejected', reason: data.reason, reassignment },
    });

    return {
      assignmentId: assignment.id,
      status: 'rejected' as const,
      reassignment,
    };
  });
}

export async function updateAssignmentStatus(
  db: DbClient,
  assignmentId: string,
  userId: string,
  input: z.infer<typeof courierStatusSchema>,
  audit: AuditActorMeta
) {
  const data = courierStatusSchema.parse(input);
  if (data.status === 'failed' && (!data.failureReason || data.failureReason.trim().length < 2)) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'failureReason is required when marking delivery as failed'
    );
  }

  const courier = await getCourierForUser(db, userId);
  const assignment = await db.get<AssignmentRow>(
    'SELECT * FROM courier_assignments WHERE id = ? AND courier_id = ?',
    [assignmentId, courier.id]
  );
  if (!assignment) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Assignment not found');
  }

  assertTransition('delivery', DELIVERY_TRANSITIONS, assignment.status, data.status);

  const now = nowIso();
  await db.transaction(async (tx) => {
    const pickedUpAt =
      data.status === 'picked_up' ? assignment.picked_up_at ?? now : assignment.picked_up_at;

    await tx.run(
      `UPDATE courier_assignments
       SET status = ?, picked_up_at = ?, failure_reason = ?
       WHERE id = ?`,
      [data.status, pickedUpAt, data.status === 'failed' ? data.failureReason!.trim() : null, assignment.id]
    );

    if (data.status === 'failed') {
      await tx.run(
        `UPDATE couriers
         SET active_order_count = CASE WHEN active_order_count > 0 THEN active_order_count - 1 ELSE 0 END,
             updated_at = ?
         WHERE id = ?`,
        [now, courier.id]
      );
    }

    const order = await tx.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [assignment.order_id]);
    if (order) {
      let nextOrderStatus = order.order_status;
      if (
        data.status === 'picked_up' &&
        canTransition(ORDER_TRANSITIONS, order.order_status, 'out_for_delivery')
      ) {
        nextOrderStatus = 'out_for_delivery';
        await commitReservation(tx, order.id);
      } else if (
        data.status === 'failed' &&
        canTransition(ORDER_TRANSITIONS, order.order_status, 'delivery_failed')
      ) {
        nextOrderStatus = 'delivery_failed';
      }

      await tx.run(
        'UPDATE orders SET delivery_status = ?, order_status = ?, updated_at = ? WHERE id = ?',
        [data.status, nextOrderStatus, now, order.id]
      );

      if (nextOrderStatus !== order.order_status) {
        await recordOrderStatusHistory(tx, {
          orderId: order.id,
          domain: 'order',
          fromStatus: order.order_status,
          toStatus: nextOrderStatus,
          actorUserId: userId,
          note: data.failureReason ?? `Courier status: ${data.status}`,
        });
      }

      await enqueueNotification(tx, {
        dedupKey: `delivery-status:${assignment.id}:${data.status}`,
        channel: 'in_app',
        recipient: order.guest_email ?? order.guest_phone ?? order.user_id ?? 'customer',
        templateKey: 'delivery_status_updated',
        userId: order.user_id,
        orderId: order.id,
        titleEn: `Delivery update for ${order.order_number}`,
        titleAr: `تحديث توصيل الطلب ${order.order_number}`,
        bodyEn: `Delivery status is now: ${data.status.replace(/_/g, ' ')}.`,
        bodyAr: `حالة التوصيل الآن: ${data.status}.`,
        payload: { orderNumber: order.order_number, status: data.status },
      });
    }

    await recordOrderStatusHistory(tx, {
      orderId: assignment.order_id,
      domain: 'delivery',
      fromStatus: assignment.status,
      toStatus: data.status,
      actorUserId: userId,
      note: data.failureReason ?? null,
    });

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: `courier.assignment_${data.status}`,
      resourceType: 'courier_assignment',
      resourceId: assignment.id,
      branchId: courier.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { status: assignment.status },
      after: { status: data.status, failureReason: data.failureReason ?? null },
    });
  });

  return { assignmentId: assignment.id, status: data.status };
}

export async function submitProofOfDelivery(
  db: DbClient,
  storage: StorageAdapter,
  assignmentId: string,
  userId: string,
  input: {
    podType: 'otp' | 'signature' | 'photo';
    otp?: string;
    signatureData?: string;
    photoUpload?: { buffer: Buffer; mimetype?: string; filename: string };
    codCollectedMinor?: number;
  },
  audit: AuditActorMeta
) {
  const courier = await getCourierForUser(db, userId);
  const assignment = await db.get<AssignmentRow>(
    'SELECT * FROM courier_assignments WHERE id = ? AND courier_id = ?',
    [assignmentId, courier.id]
  );
  if (!assignment) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Assignment not found');
  }

  assertTransition('delivery', DELIVERY_TRANSITIONS, assignment.status, 'delivered');

  const order = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [assignment.order_id]);
  if (!order) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
  }

  // Validate POD evidence
  let podSignatureData: string | null = null;
  let storedPhoto: {
    fileId: string;
    storageKey: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    sha256Hex: string;
  } | null = null;

  if (input.podType === 'otp') {
    const otp = input.otp?.trim() ?? '';
    if (!/^\d{6}$/.test(otp)) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Valid 6-digit OTP is required');
    }
    if (!assignment.pod_otp_hash) {
      throw new AppError(409, ErrorCodes.CONFLICT, 'No POD OTP hash configured for this assignment');
    }
    const candidateHash = hashPodOtp(otp);
    if (!safeHexCompare(candidateHash, assignment.pod_otp_hash)) {
      throw new AppError(422, 'INVALID_OTP', 'Invalid delivery verification OTP');
    }
  } else if (input.podType === 'signature') {
    const sig = input.signatureData?.trim() ?? '';
    if (sig.length < 10) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Non-empty signature payload is required');
    }
    podSignatureData = sig;
  } else if (input.podType === 'photo') {
    if (!input.photoUpload) {
      throw new AppError(400, 'POD_REQUIRED', 'POD photo file is required');
    }
    const validated = validateUploadBuffer({
      buffer: input.photoUpload.buffer,
      declaredMimeType: input.photoUpload.mimetype,
      originalFilename: input.photoUpload.filename,
      category: 'pod',
    });
    const stored = await storage.putObject({
      category: 'pod',
      extension: validated.extension,
      buffer: input.photoUpload.buffer,
    });
    storedPhoto = {
      fileId: crypto.randomUUID(),
      storageKey: stored.storageKey,
      originalFilename: validated.sanitizedFilename,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      sha256Hex: validated.sha256Hex,
    };
  } else {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Invalid podType');
  }

  // Check if COD order requires exact cash collection matching order.total_minor
  const latestPayment = await db.get<{
    id: string;
    status: string;
    tx_type: string;
    mode: string;
  }>(
    `SELECT pt.id, pt.status, pt.tx_type, pm.mode
     FROM payment_transactions pt
     JOIN payment_methods pm ON pm.id = pt.payment_method_id
     WHERE pt.order_id = ?
     ORDER BY pt.created_at DESC
     LIMIT 1`,
    [order.id]
  );

  const isCodOrder =
    latestPayment?.mode === 'cod' || order.payment_status === 'cod_pending';

  if (isCodOrder) {
    if (
      input.codCollectedMinor === undefined ||
      input.codCollectedMinor === null ||
      Number(input.codCollectedMinor) !== Number(order.total_minor)
    ) {
      if (storedPhoto) {
        await storage.deleteObject(storedPhoto.storageKey).catch(() => undefined);
      }
      throw new AppError(
        422,
        'COD_AMOUNT_MISMATCH',
        `COD collected amount (${input.codCollectedMinor ?? 'missing'}) must match order total (${order.total_minor})`,
        { expectedMinor: Number(order.total_minor), providedMinor: input.codCollectedMinor ?? null }
      );
    }
  }

  const now = nowIso();

  try {
    await db.transaction(async (tx) => {
      if (storedPhoto) {
        await tx.run(
          `INSERT INTO uploaded_files (
            id, storage_key, category, original_filename, mime_type, size_bytes, sha256_hex, uploaded_by, is_public, created_at
          ) VALUES (?, ?, 'pod', ?, ?, ?, ?, ?, ?, ?)`,
          [
            storedPhoto.fileId,
            storedPhoto.storageKey,
            storedPhoto.originalFilename,
            storedPhoto.mimeType,
            storedPhoto.sizeBytes,
            storedPhoto.sha256Hex,
            userId,
            false,
            now,
          ]
        );
      }

      await tx.run(
        `UPDATE courier_assignments
         SET status = 'delivered', delivered_at = ?, pod_type = ?,
             pod_signature_data = ?, pod_file_id = ?, cod_collected_minor = ?
         WHERE id = ?`,
        [
          now,
          input.podType,
          podSignatureData,
          storedPhoto?.fileId ?? null,
          isCodOrder ? Number(input.codCollectedMinor) : null,
          assignment.id,
        ]
      );

      await tx.run(
        `UPDATE couriers
         SET active_order_count = CASE WHEN active_order_count > 0 THEN active_order_count - 1 ELSE 0 END,
             updated_at = ?
         WHERE id = ?`,
        [now, courier.id]
      );

      let nextOrderStatus = order.order_status;
      if (canTransition(ORDER_TRANSITIONS, order.order_status, 'delivered')) {
        nextOrderStatus = 'delivered';
      }
      await commitReservation(tx, order.id);

      let nextPaymentStatus = order.payment_status;
      if (isCodOrder && latestPayment) {
        await tx.run(
          `UPDATE payment_transactions
           SET status = 'cod_collected', tx_type = 'cod_collection', updated_at = ?
           WHERE id = ?`,
          [now, latestPayment.id]
        );
        nextPaymentStatus = 'cod_collected';
        await recordOrderStatusHistory(tx, {
          orderId: order.id,
          domain: 'payment',
          fromStatus: latestPayment.status,
          toStatus: 'cod_collected',
          actorUserId: userId,
          note: `COD collected (${input.codCollectedMinor} minor)`,
        });
      }

      await tx.run(
        `UPDATE orders
         SET delivery_status = 'delivered', order_status = ?, payment_status = ?, updated_at = ?
         WHERE id = ?`,
        [nextOrderStatus, nextPaymentStatus, now, order.id]
      );

      await recordOrderStatusHistory(tx, {
        orderId: order.id,
        domain: 'delivery',
        fromStatus: assignment.status,
        toStatus: 'delivered',
        actorUserId: userId,
        note: `POD submitted via ${input.podType}`,
      });

      if (nextOrderStatus !== order.order_status) {
        await recordOrderStatusHistory(tx, {
          orderId: order.id,
          domain: 'order',
          fromStatus: order.order_status,
          toStatus: nextOrderStatus,
          actorUserId: userId,
          note: 'Delivered with proof of delivery',
        });
      }

      await writeAuditLog(tx, {
        actorUserId: audit.actorUserId,
        effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
        impersonationId: audit.impersonationId ?? null,
        action: 'courier.pod_submit',
        resourceType: 'courier_assignment',
        resourceId: assignment.id,
        branchId: courier.branch_id,
        ipAddress: audit.ipAddress ?? null,
        userAgent: audit.userAgent ?? null,
        before: { status: assignment.status, paymentStatus: order.payment_status },
        after: {
          status: 'delivered',
          podType: input.podType,
          podFileId: storedPhoto?.fileId ?? null,
          codCollectedMinor: isCodOrder ? input.codCollectedMinor : null,
          paymentStatus: nextPaymentStatus,
        },
      });

      await enqueueNotification(tx, {
        dedupKey: `order-delivered:${assignment.id}`,
        channel: 'in_app',
        recipient: order.guest_email ?? order.guest_phone ?? order.user_id ?? 'customer',
        templateKey: 'order_delivered',
        userId: order.user_id,
        orderId: order.id,
        titleEn: `Order ${order.order_number} delivered`,
        titleAr: `تم تسليم الطلب ${order.order_number}`,
        bodyEn: `Your order ${order.order_number} has been delivered (${input.podType.toUpperCase()} verified).`,
        bodyAr: `تم تسليم طلبك رقم ${order.order_number} بنجاح.`,
        payload: {
          orderId: order.id,
          orderNumber: order.order_number,
          podType: input.podType,
        },
      });
    });
  } catch (err) {
    if (storedPhoto) {
      await storage.deleteObject(storedPhoto.storageKey).catch(() => undefined);
    }
    throw err;
  }

  return {
    assignmentId: assignment.id,
    status: 'delivered' as const,
    podType: input.podType,
    podFileId: storedPhoto?.fileId ?? null,
    codCollectedMinor: isCodOrder ? Number(input.codCollectedMinor) : null,
  };
}

export async function toggleCourierAvailability(
  db: DbClient,
  userId: string,
  input: z.infer<typeof courierAvailabilitySchema>,
  audit: AuditActorMeta
): Promise<CourierDTO> {
  const data = courierAvailabilitySchema.parse(input);
  const courier = await getCourierForUser(db, userId);

  const nextAvailable =
    data.isAvailable !== undefined ? data.isAvailable : Boolean(courier.is_available);
  const nextLocationSharing =
    data.locationSharingEnabled !== undefined
      ? data.locationSharingEnabled
      : Boolean(courier.location_sharing_enabled);

  const now = nowIso();
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE couriers
       SET is_available = ?, location_sharing_enabled = ?, updated_at = ?
       WHERE id = ?`,
      [nextAvailable, nextLocationSharing, now, courier.id]
    );

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'courier.availability_update',
      resourceType: 'courier',
      resourceId: courier.id,
      branchId: courier.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: {
        isAvailable: Boolean(courier.is_available),
        locationSharingEnabled: Boolean(courier.location_sharing_enabled),
      },
      after: {
        isAvailable: nextAvailable,
        locationSharingEnabled: nextLocationSharing,
      },
    });
  });

  const updated = await db.get<CourierRow>('SELECT * FROM couriers WHERE id = ?', [courier.id]);
  return mapCourier(updated!);
}

export async function recordCourierLocation(
  db: DbClient,
  userId: string,
  input: z.infer<typeof courierLocationSchema>
) {
  const data = courierLocationSchema.parse(input);
  const courier = await getCourierForUser(db, userId);

  if (!Boolean(courier.location_sharing_enabled)) {
    throw new AppError(
      403,
      'LOCATION_SHARING_DISABLED',
      'Courier location sharing is disabled; opt-in toggle must be enabled'
    );
  }

  const activeAssignment = await db.get<{ id: string; status: string }>(
    `SELECT id, status FROM courier_assignments
     WHERE courier_id = ? AND order_id = ?
       AND status IN ('accepted', 'picked_up', 'in_transit', 'arrived')
     LIMIT 1`,
    [courier.id, data.orderId]
  );

  if (!activeAssignment) {
    throw new AppError(
      403,
      'LOCATION_SHARING_DISABLED',
      'Location sharing is only allowed during an active in-progress delivery assignment'
    );
  }

  const id = crypto.randomUUID();
  const recordedAt = nowIso();

  await db.run(
    `INSERT INTO courier_locations (
      id, courier_id, order_id, latitude, longitude, accuracy_meters, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      courier.id,
      data.orderId,
      data.latitude,
      data.longitude,
      data.accuracyMeters ?? null,
      recordedAt,
    ]
  );

  return {
    id,
    courierId: courier.id,
    orderId: data.orderId,
    latitude: data.latitude,
    longitude: data.longitude,
    accuracyMeters: data.accuracyMeters ?? null,
    recordedAt,
  };
}
