import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog } from '../security/audit.js';
import type { AuditActorMeta } from './business.js';

export interface InventoryItemRequest {
  branchId: string;
  variantId: string;
  qty: number;
}

export interface InventoryReservationRecord {
  id: string;
  branchId: string;
  variantId: string;
  orderId: string;
  qty: number;
  status: 'active' | 'committed' | 'released' | 'expired';
  expiresAt: string;
}

export interface BranchInventoryDTO {
  id: string;
  branchId: string;
  branchCode: string;
  branchNameEn: string;
  branchNameAr: string;
  variantId: string;
  sku: string;
  barcode: string | null;
  productId: string;
  productNameEn: string;
  productNameAr: string;
  variantTitleEn: string;
  variantTitleAr: string;
  stockQty: number;
  reservedQty: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export const inventoryUpsertSchema = z
  .object({
    branchId: z.string().trim().min(1),
    variantId: z.string().trim().min(1),
    stockQty: z.number().int().min(0).optional(),
    deltaQty: z.number().int().optional(),
    lowStockThreshold: z.number().int().min(0).optional(),
  })
  .refine((v) => v.stockQty !== undefined || v.deltaQty !== undefined || v.lowStockThreshold !== undefined, {
    message: 'Provide stockQty, deltaQty, or lowStockThreshold',
  });

function normalizeAndSortItems(items: InventoryItemRequest[]): InventoryItemRequest[] {
  const merged = new Map<string, InventoryItemRequest>();
  for (const item of items) {
    if (!Number.isInteger(item.qty) || item.qty <= 0) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Inventory quantity must be a positive integer');
    }
    const key = `${item.branchId}::${item.variantId}`;
    const existing = merged.get(key);
    if (existing) {
      existing.qty += item.qty;
    } else {
      merged.set(key, {
        branchId: item.branchId,
        variantId: item.variantId,
        qty: item.qty,
      });
    }
  }
  return Array.from(merged.values()).sort(
    (a, b) => a.branchId.localeCompare(b.branchId) || a.variantId.localeCompare(b.variantId)
  );
}

/**
 * Atomically reserves inventory for an order inside a transaction using deterministic
 * (branch_id, variant_id) ordering and conditional stock_qty >= qty updates.
 */
export async function reserveInventory(
  executor: DbExecutor,
  params: {
    orderId: string;
    expiresAt: string;
    items: InventoryItemRequest[];
  }
): Promise<InventoryReservationRecord[]> {
  const sorted = normalizeAndSortItems(params.items);
  if (sorted.length === 0) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'At least one item is required to reserve inventory');
  }

  return executor.transaction(async (tx) => {
    const now = nowIso();
    const created: InventoryReservationRecord[] = [];

    for (const item of sorted) {
      const updateRes = await tx.run(
        `UPDATE branch_inventory
         SET stock_qty = stock_qty - ?, reserved_qty = reserved_qty + ?, updated_at = ?
         WHERE branch_id = ? AND variant_id = ? AND stock_qty >= ?`,
        [item.qty, item.qty, now, item.branchId, item.variantId, item.qty]
      );

      if (updateRes.changes !== 1) {
        const current = await tx.get<{ stock_qty: number }>(
          'SELECT stock_qty FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
          [item.branchId, item.variantId]
        );
        throw new AppError(
          409,
          ErrorCodes.INSUFFICIENT_STOCK,
          `Insufficient stock for variant ${item.variantId} at branch ${item.branchId}`,
          {
            branchId: item.branchId,
            variantId: item.variantId,
            requestedQty: item.qty,
            availableQty: current ? Number(current.stock_qty) : 0,
          }
        );
      }

      const resId = crypto.randomUUID();
      await tx.run(
        `INSERT INTO inventory_reservations (
          id, branch_id, variant_id, order_id, qty, status, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        [resId, item.branchId, item.variantId, params.orderId, item.qty, params.expiresAt, now, now]
      );

      created.push({
        id: resId,
        branchId: item.branchId,
        variantId: item.variantId,
        orderId: params.orderId,
        qty: item.qty,
        status: 'active',
        expiresAt: params.expiresAt,
      });
    }

    return created;
  });
}

/**
 * Commits all active reservations for an order (removes qty from reserved_qty, marks committed).
 * Idempotent if already committed.
 */
export async function commitReservation(executor: DbExecutor, orderId: string): Promise<number> {
  return executor.transaction(async (tx) => {
    const now = nowIso();
    const activeRows = await tx.query<{
      id: string;
      branch_id: string;
      variant_id: string;
      qty: number;
    }>(
      `SELECT id, branch_id, variant_id, qty
       FROM inventory_reservations
       WHERE order_id = ? AND status = 'active'
       ORDER BY branch_id ASC, variant_id ASC`,
      [orderId]
    );

    let committedCount = 0;
    for (const row of activeRows) {
      const mark = await tx.run(
        `UPDATE inventory_reservations
         SET status = 'committed', updated_at = ?
         WHERE id = ? AND status = 'active'`,
        [now, row.id]
      );
      if (mark.changes !== 1) continue;

      const inv = await tx.run(
        `UPDATE branch_inventory
         SET reserved_qty = reserved_qty - ?, updated_at = ?
         WHERE branch_id = ? AND variant_id = ? AND reserved_qty >= ?`,
        [row.qty, now, row.branch_id, row.variant_id, row.qty]
      );
      if (inv.changes !== 1) {
        throw new AppError(
          409,
          ErrorCodes.CONFLICT,
          `Reserved inventory mismatch while committing reservation ${row.id}`
        );
      }
      committedCount += 1;
    }
    return committedCount;
  });
}

/**
 * Releases active reservations for an order back to stock_qty.
 * Idempotent: only transitions rows currently in status = 'active'.
 */
export async function releaseReservation(
  executor: DbExecutor,
  orderId: string,
  targetStatus: 'released' | 'expired' = 'released'
): Promise<number> {
  return executor.transaction(async (tx) => {
    const now = nowIso();
    const activeRows = await tx.query<{
      id: string;
      branch_id: string;
      variant_id: string;
      qty: number;
    }>(
      `SELECT id, branch_id, variant_id, qty
       FROM inventory_reservations
       WHERE order_id = ? AND status = 'active'
       ORDER BY branch_id ASC, variant_id ASC`,
      [orderId]
    );

    let releasedCount = 0;
    for (const row of activeRows) {
      const mark = await tx.run(
        `UPDATE inventory_reservations
         SET status = ?, updated_at = ?
         WHERE id = ? AND status = 'active'`,
        [targetStatus, now, row.id]
      );
      if (mark.changes !== 1) continue;

      const inv = await tx.run(
        `UPDATE branch_inventory
         SET stock_qty = stock_qty + ?, reserved_qty = reserved_qty - ?, updated_at = ?
         WHERE branch_id = ? AND variant_id = ? AND reserved_qty >= ?`,
        [row.qty, row.qty, now, row.branch_id, row.variant_id, row.qty]
      );
      if (inv.changes !== 1) {
        throw new AppError(
          409,
          ErrorCodes.CONFLICT,
          `Reserved inventory mismatch while releasing reservation ${row.id}`
        );
      }
      releasedCount += 1;
    }
    return releasedCount;
  });
}

/**
 * Restocks branch inventory (e.g., approved return with restock_inventory = true).
 */
export async function restockInventory(
  executor: DbExecutor,
  items: InventoryItemRequest[]
): Promise<void> {
  const sorted = normalizeAndSortItems(items);
  if (sorted.length === 0) return;

  await executor.transaction(async (tx) => {
    const now = nowIso();
    for (const item of sorted) {
      const upd = await tx.run(
        `UPDATE branch_inventory
         SET stock_qty = stock_qty + ?, updated_at = ?
         WHERE branch_id = ? AND variant_id = ?`,
        [item.qty, now, item.branchId, item.variantId]
      );
      if (upd.changes === 0) {
        await tx.run(
          `INSERT INTO branch_inventory (
            id, branch_id, variant_id, stock_qty, reserved_qty, low_stock_threshold, updated_at
          ) VALUES (?, ?, ?, ?, 0, 5, ?)`,
          [crypto.randomUUID(), item.branchId, item.variantId, item.qty, now]
        );
      }
    }
  });
}

export async function listBranchInventory(
  db: DbExecutor,
  filters: { branchId?: string; variantId?: string; lowStockOnly?: boolean } = {}
): Promise<BranchInventoryDTO[]> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.branchId) {
    where.push('bi.branch_id = ?');
    params.push(filters.branchId);
  }
  if (filters.variantId) {
    where.push('bi.variant_id = ?');
    params.push(filters.variantId);
  }
  if (filters.lowStockOnly) {
    where.push('bi.stock_qty <= bi.low_stock_threshold');
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query<{
    id: string;
    branch_id: string;
    branch_code: string;
    branch_name_en: string;
    branch_name_ar: string;
    variant_id: string;
    sku: string;
    barcode: string | null;
    product_id: string;
    product_name_en: string;
    product_name_ar: string;
    variant_title_en: string;
    variant_title_ar: string;
    stock_qty: number;
    reserved_qty: number;
    low_stock_threshold: number;
    updated_at: string;
  }>(
    `SELECT bi.id, bi.branch_id, b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar,
            bi.variant_id, pv.sku, pv.barcode, p.id AS product_id,
            p.name_en AS product_name_en, p.name_ar AS product_name_ar,
            pv.title_en AS variant_title_en, pv.title_ar AS variant_title_ar,
            bi.stock_qty, bi.reserved_qty, bi.low_stock_threshold, bi.updated_at
     FROM branch_inventory bi
     JOIN branches b ON b.id = bi.branch_id
     JOIN product_variants pv ON pv.id = bi.variant_id
     JOIN products p ON p.id = pv.product_id
     ${whereClause}
     ORDER BY b.code ASC, p.name_en ASC, pv.sku ASC`,
    params
  );

  return rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    branchCode: r.branch_code,
    branchNameEn: r.branch_name_en,
    branchNameAr: r.branch_name_ar,
    variantId: r.variant_id,
    sku: r.sku,
    barcode: r.barcode,
    productId: r.product_id,
    productNameEn: r.product_name_en,
    productNameAr: r.product_name_ar,
    variantTitleEn: r.variant_title_en,
    variantTitleAr: r.variant_title_ar,
    stockQty: Number(r.stock_qty),
    reservedQty: Number(r.reserved_qty),
    lowStockThreshold: Number(r.low_stock_threshold),
    updatedAt: typeof r.updated_at === 'string' ? r.updated_at : new Date(r.updated_at).toISOString(),
  }));
}

export async function adjustBranchInventory(
  db: DbClient,
  input: z.infer<typeof inventoryUpsertSchema>,
  audit: AuditActorMeta
): Promise<BranchInventoryDTO> {
  const data = inventoryUpsertSchema.parse(input);
  const branch = await db.get<{ id: string }>('SELECT id FROM branches WHERE id = ?', [data.branchId]);
  if (!branch) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found');
  }
  const variant = await db.get<{ id: string }>('SELECT id FROM product_variants WHERE id = ?', [
    data.variantId,
  ]);
  if (!variant) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Product variant not found');
  }

  const now = nowIso();
  await db.transaction(async (tx) => {
    const existing = await tx.get<{
      id: string;
      stock_qty: number;
      reserved_qty: number;
      low_stock_threshold: number;
    }>('SELECT id, stock_qty, reserved_qty, low_stock_threshold FROM branch_inventory WHERE branch_id = ? AND variant_id = ?', [
      data.branchId,
      data.variantId,
    ]);

    const currentStock = existing ? Number(existing.stock_qty) : 0;
    const nextStock =
      data.stockQty !== undefined
        ? data.stockQty
        : data.deltaQty !== undefined
          ? currentStock + data.deltaQty
          : currentStock;

    if (nextStock < 0) {
      throw new AppError(409, ErrorCodes.INSUFFICIENT_STOCK, 'Stock quantity cannot become negative');
    }

    const nextThreshold = data.lowStockThreshold ?? (existing ? Number(existing.low_stock_threshold) : 5);

    if (!existing) {
      const id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO branch_inventory (
          id, branch_id, variant_id, stock_qty, reserved_qty, low_stock_threshold, updated_at
        ) VALUES (?, ?, ?, ?, 0, ?, ?)`,
        [id, data.branchId, data.variantId, nextStock, nextThreshold, now]
      );
    } else {
      await tx.run(
        `UPDATE branch_inventory
         SET stock_qty = ?, low_stock_threshold = ?, updated_at = ?
         WHERE id = ?`,
        [nextStock, nextThreshold, now, existing.id]
      );
    }

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'inventory.adjust',
      resourceType: 'branch_inventory',
      resourceId: `${data.branchId}:${data.variantId}`,
      branchId: data.branchId,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: existing ? { stockQty: currentStock, lowStockThreshold: existing.low_stock_threshold } : null,
      after: { stockQty: nextStock, lowStockThreshold: nextThreshold },
    });
  });

  const list = await listBranchInventory(db, { branchId: data.branchId, variantId: data.variantId });
  return list[0]!;
}
