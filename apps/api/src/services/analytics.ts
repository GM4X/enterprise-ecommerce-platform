import { z } from 'zod';
import type { DbExecutor } from '../db/client.js';

export const analyticsQuerySchema = z.object({
  branchId: z.string().trim().optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
});

export interface BranchRevenueRowDTO {
  branchId: string;
  branchCode: string;
  branchNameEn: string;
  branchNameAr: string;
  orderCount: number;
  grossPaidMinor: number;
  refundedMinor: number;
  netRevenueMinor: number;
}

export interface PaymentMethodRevenueRowDTO {
  methodCode: string;
  methodNameEn: string;
  methodNameAr: string;
  txCount: number;
  grossPaidMinor: number;
  refundedMinor: number;
  netRevenueMinor: number;
}

export interface DailyRevenuePointDTO {
  date: string;
  ordersCount: number;
  grossPaidMinor: number;
  refundedMinor: number;
  netRevenueMinor: number;
}

export interface TopProductDTO {
  productId: string;
  productNameEn: string;
  productNameAr: string;
  sku: string;
  unitsSold: number;
  revenueMinor: number;
}

export interface AnalyticsSummaryDTO {
  currency: string;
  filters: {
    branchId: string | null;
    from: string | null;
    to: string | null;
  };
  kpis: {
    grossPaidMinor: number;
    refundedMinor: number;
    netRevenueMinor: number;
    totalOrders: number;
    activeOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    returnedOrders: number;
    averageOrderValueMinor: number;
    pendingVerificationCount: number;
    pendingVerificationMinor: number;
    codCollectedMinor: number;
    codPendingMinor: number;
    lowStockCount: number;
  };
  revenueByBranch: BranchRevenueRowDTO[];
  revenueByPaymentMethod: PaymentMethodRevenueRowDTO[];
  dailyRevenue: DailyRevenuePointDTO[];
  topProducts: TopProductDTO[];
}

function toIsoDateDay(val: string | Date): string {
  const iso = typeof val === 'string' ? val : new Date(val).toISOString();
  return iso.slice(0, 10);
}

/**
 * Computes accurate Store Owner / Branch analytics using SPEC 7.3 net-revenue formula:
 * - gross_paid_minor = SUM(tx.amount_minor WHERE tx_type IN ('charge','cod_collection') AND tx.status = 'paid' AND order.order_status NOT IN ('cancelled','returned'))
 * - refunded_minor   = SUM(tx.amount_minor WHERE tx_type = 'refund' AND tx.status = 'paid' AND order.order_status NOT IN ('cancelled','returned') AND parent charge is paid or null)
 * - Excludes declined, expired, cancelled, and fully refunded payments.
 */
export async function getAnalyticsSummary(
  db: DbExecutor,
  filters: { branchId?: string; from?: string; to?: string } = {}
): Promise<AnalyticsSummaryDTO> {
  const profile = await db.get<{ default_currency: string }>(
    'SELECT default_currency FROM business_profile LIMIT 1'
  );
  const currency = profile?.default_currency ?? 'USD';

  const orderWhere: string[] = [];
  const orderParams: unknown[] = [];
  if (filters.branchId) {
    orderWhere.push('o.branch_id = ?');
    orderParams.push(filters.branchId);
  }
  if (filters.from) {
    orderWhere.push('o.placed_at >= ?');
    orderParams.push(filters.from);
  }
  if (filters.to) {
    orderWhere.push('o.placed_at <= ?');
    orderParams.push(filters.to);
  }
  const orderWhereSql = orderWhere.length > 0 ? `WHERE ${orderWhere.join(' AND ')}` : '';

  // Order status counts
  const orderStatsRows = await db.query<{
    id: string;
    branch_id: string;
    order_status: string;
    payment_status: string;
    total_minor: number;
    placed_at: string;
  }>(
    `SELECT o.id, o.branch_id, o.order_status, o.payment_status, o.total_minor, o.placed_at
     FROM orders o
     ${orderWhereSql}`,
    orderParams
  );

  let totalOrders = 0;
  let activeOrders = 0;
  let completedOrders = 0;
  let cancelledOrders = 0;
  let returnedOrders = 0;
  for (const o of orderStatsRows) {
    totalOrders += 1;
    if (o.order_status === 'cancelled') cancelledOrders += 1;
    else if (o.order_status === 'returned') returnedOrders += 1;
    else if (o.order_status === 'completed' || o.order_status === 'delivered') completedOrders += 1;
    else activeOrders += 1;
  }

  // Transaction-level query joined with orders & payment_methods & parent tx status
  const txWhere: string[] = [];
  const txParams: unknown[] = [];
  if (filters.branchId) {
    txWhere.push('o.branch_id = ?');
    txParams.push(filters.branchId);
  }
  if (filters.from) {
    txWhere.push('pt.created_at >= ?');
    txParams.push(filters.from);
  }
  if (filters.to) {
    txWhere.push('pt.created_at <= ?');
    txParams.push(filters.to);
  }
  const txWhereSql = txWhere.length > 0 ? `WHERE ${txWhere.join(' AND ')}` : '';

  const txRows = await db.query<{
    id: string;
    order_id: string;
    branch_id: string;
    order_status: string;
    tx_type: 'charge' | 'cod_collection' | 'refund';
    status: string;
    amount_minor: number;
    provider_code: string;
    method_name_en: string | null;
    method_name_ar: string | null;
    parent_status: string | null;
    created_at: string;
    placed_at: string;
  }>(
    `SELECT pt.id, pt.order_id, o.branch_id, o.order_status,
            pt.tx_type, pt.status, pt.amount_minor, pt.provider_code,
            pm.name_en AS method_name_en, pm.name_ar AS method_name_ar,
            parent.status AS parent_status,
            pt.created_at, o.placed_at
     FROM payment_transactions pt
     JOIN orders o ON o.id = pt.order_id
     LEFT JOIN payment_methods pm ON pm.id = pt.payment_method_id
     LEFT JOIN payment_transactions parent ON parent.id = pt.parent_transaction_id
     ${txWhereSql}`,
    txParams
  );

  let grossPaidMinor = 0;
  let refundedMinor = 0;
  let pendingVerificationCount = 0;
  let pendingVerificationMinor = 0;
  let codCollectedMinor = 0;
  let codPendingMinor = 0;
  const paidOrderIds = new Set<string>();

  const branchAgg = new Map<
    string,
    { orderIds: Set<string>; grossPaidMinor: number; refundedMinor: number }
  >();
  const methodAgg = new Map<
    string,
    {
      methodCode: string;
      methodNameEn: string;
      methodNameAr: string;
      txCount: number;
      grossPaidMinor: number;
      refundedMinor: number;
    }
  >();
  const dailyAgg = new Map<
    string,
    { orderIds: Set<string>; grossPaidMinor: number; refundedMinor: number }
  >();

  for (const o of orderStatsRows) {
    const day = toIsoDateDay(o.placed_at);
    const dEntry = dailyAgg.get(day) ?? {
      orderIds: new Set<string>(),
      grossPaidMinor: 0,
      refundedMinor: 0,
    };
    if (o.order_status !== 'cancelled' && o.order_status !== 'returned') {
      dEntry.orderIds.add(o.id);
    }
    dailyAgg.set(day, dEntry);

    const bEntry = branchAgg.get(o.branch_id) ?? {
      orderIds: new Set<string>(),
      grossPaidMinor: 0,
      refundedMinor: 0,
    };
    if (o.order_status !== 'cancelled' && o.order_status !== 'returned') {
      bEntry.orderIds.add(o.id);
    }
    branchAgg.set(o.branch_id, bEntry);
  }

  for (const tx of txRows) {
    const amount = Number(tx.amount_minor);
    const isOrderValid = tx.order_status !== 'cancelled' && tx.order_status !== 'returned';
    const day = toIsoDateDay(tx.created_at);
    const bEntry = branchAgg.get(tx.branch_id) ?? {
      orderIds: new Set<string>(),
      grossPaidMinor: 0,
      refundedMinor: 0,
    };
    const dEntry = dailyAgg.get(day) ?? {
      orderIds: new Set<string>(),
      grossPaidMinor: 0,
      refundedMinor: 0,
    };
    const mKey = tx.provider_code;
    const mEntry = methodAgg.get(mKey) ?? {
      methodCode: tx.provider_code,
      methodNameEn: tx.method_name_en ?? tx.provider_code,
      methodNameAr: tx.method_name_ar ?? tx.provider_code,
      txCount: 0,
      grossPaidMinor: 0,
      refundedMinor: 0,
    };

    // Pending manual verifications
    if (tx.status === 'under_verification' || tx.status === 'awaiting_transfer') {
      if (isOrderValid) {
        pendingVerificationCount += 1;
        pendingVerificationMinor += amount;
      }
    }

    // COD tracking
    if (tx.provider_code === 'cod' || tx.tx_type === 'cod_collection') {
      if (isOrderValid && (tx.status === 'cod_pending' || tx.status === 'cod_collected')) {
        if (tx.status === 'cod_collected') codCollectedMinor += amount;
        else codPendingMinor += amount;
      } else if (isOrderValid && tx.status === 'paid' && tx.tx_type === 'cod_collection') {
        codCollectedMinor += amount;
      }
    }

    // Exact SPEC 7.3 Net-Revenue calculation (supports paid and partially_refunded charges)
    if (
      (tx.tx_type === 'charge' || tx.tx_type === 'cod_collection') &&
      (tx.status === 'paid' || tx.status === 'partially_refunded') &&
      isOrderValid
    ) {
      grossPaidMinor += amount;
      paidOrderIds.add(tx.order_id);
      bEntry.grossPaidMinor += amount;
      dEntry.grossPaidMinor += amount;
      mEntry.txCount += 1;
      mEntry.grossPaidMinor += amount;
    } else if (
      tx.tx_type === 'refund' &&
      tx.status === 'paid' &&
      isOrderValid &&
      (tx.parent_status === null ||
        tx.parent_status === 'paid' ||
        tx.parent_status === 'partially_refunded')
    ) {
      refundedMinor += amount;
      bEntry.refundedMinor += amount;
      dEntry.refundedMinor += amount;
      mEntry.txCount += 1;
      mEntry.refundedMinor += amount;
    }

    branchAgg.set(tx.branch_id, bEntry);
    dailyAgg.set(day, dEntry);
    methodAgg.set(mKey, mEntry);
  }

  const netRevenueMinor = grossPaidMinor - refundedMinor;
  const averageOrderValueMinor =
    paidOrderIds.size > 0 ? Math.round(netRevenueMinor / paidOrderIds.size) : 0;

  // Branch metadata
  const branchRows = await db.query<{
    id: string;
    code: string;
    name_en: string;
    name_ar: string;
  }>(
    filters.branchId
      ? 'SELECT id, code, name_en, name_ar FROM branches WHERE id = ? ORDER BY code ASC'
      : 'SELECT id, code, name_en, name_ar FROM branches ORDER BY code ASC',
    filters.branchId ? [filters.branchId] : []
  );

  const revenueByBranch: BranchRevenueRowDTO[] = branchRows.map((b) => {
    const agg = branchAgg.get(b.id);
    const gross = agg?.grossPaidMinor ?? 0;
    const refunded = agg?.refundedMinor ?? 0;
    return {
      branchId: b.id,
      branchCode: b.code,
      branchNameEn: b.name_en,
      branchNameAr: b.name_ar,
      orderCount: agg?.orderIds.size ?? 0,
      grossPaidMinor: gross,
      refundedMinor: refunded,
      netRevenueMinor: gross - refunded,
    };
  });

  const revenueByPaymentMethod: PaymentMethodRevenueRowDTO[] = Array.from(methodAgg.values())
    .filter((m) => m.txCount > 0)
    .map((m) => ({
      methodCode: m.methodCode,
      methodNameEn: m.methodNameEn,
      methodNameAr: m.methodNameAr,
      txCount: m.txCount,
      grossPaidMinor: m.grossPaidMinor,
      refundedMinor: m.refundedMinor,
      netRevenueMinor: m.grossPaidMinor - m.refundedMinor,
    }))
    .sort((a, b) => b.netRevenueMinor - a.netRevenueMinor);

  const dailyRevenue: DailyRevenuePointDTO[] = Array.from(dailyAgg.entries())
    .map(([date, agg]) => ({
      date,
      ordersCount: agg.orderIds.size,
      grossPaidMinor: agg.grossPaidMinor,
      refundedMinor: agg.refundedMinor,
      netRevenueMinor: agg.grossPaidMinor - agg.refundedMinor,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // Top products (non-cancelled, non-returned orders)
  const prodWhere = ["o.order_status NOT IN ('cancelled', 'returned')"];
  const prodParams: unknown[] = [];
  if (filters.branchId) {
    prodWhere.push('o.branch_id = ?');
    prodParams.push(filters.branchId);
  }
  if (filters.from) {
    prodWhere.push('o.placed_at >= ?');
    prodParams.push(filters.from);
  }
  if (filters.to) {
    prodWhere.push('o.placed_at <= ?');
    prodParams.push(filters.to);
  }

  const topProdRows = await db.query<{
    product_id: string;
    title_en: string;
    title_ar: string;
    sku: string;
    units_sold: number;
    revenue_minor: number;
  }>(
    `SELECT oi.product_id,
            COALESCE(p.name_en, oi.title_en) AS title_en,
            COALESCE(p.name_ar, oi.title_ar) AS title_ar,
            oi.sku,
            SUM(oi.qty) AS units_sold,
            SUM(oi.line_total_minor) AS revenue_minor
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     LEFT JOIN products p ON p.id = oi.product_id
     WHERE ${prodWhere.join(' AND ')}
     GROUP BY oi.product_id, p.name_en, p.name_ar, oi.title_en, oi.title_ar, oi.sku
     ORDER BY units_sold DESC, revenue_minor DESC
     LIMIT 10`,
    prodParams
  );

  // Low stock count
  const lowStockRow = await db.get<{ cnt: number }>(
    filters.branchId
      ? 'SELECT COUNT(*) AS cnt FROM branch_inventory WHERE branch_id = ? AND stock_qty <= low_stock_threshold'
      : 'SELECT COUNT(*) AS cnt FROM branch_inventory WHERE stock_qty <= low_stock_threshold',
    filters.branchId ? [filters.branchId] : []
  );

  return {
    currency,
    filters: {
      branchId: filters.branchId ?? null,
      from: filters.from ?? null,
      to: filters.to ?? null,
    },
    kpis: {
      grossPaidMinor,
      refundedMinor,
      netRevenueMinor,
      totalOrders,
      activeOrders,
      completedOrders,
      cancelledOrders,
      returnedOrders,
      averageOrderValueMinor,
      pendingVerificationCount,
      pendingVerificationMinor,
      codCollectedMinor,
      codPendingMinor,
      lowStockCount: Number(lowStockRow?.cnt ?? 0),
    },
    revenueByBranch,
    revenueByPaymentMethod,
    dailyRevenue,
    topProducts: topProdRows.map((r) => ({
      productId: r.product_id,
      productNameEn: r.title_en,
      productNameAr: r.title_ar,
      sku: r.sku,
      unitsSold: Number(r.units_sold),
      revenueMinor: Number(r.revenue_minor),
    })),
  };
}
