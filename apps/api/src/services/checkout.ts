import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  ErrorCodes,
  addHoursIso,
  addMinutesIso,
  nowIso,
  type FulfillmentType,
  type OrderStatus,
  type PaymentStatus,
} from '@ecommerce/shared';
import type { AppConfig } from '../config/env.js';
import type { DbClient, DbExecutor } from '../db/client.js';
import type { PaymentInstructions } from '../integrations/payments/types.js';
import { writeAuditLog } from '../security/audit.js';
import {
  clearCart,
  findCartRow,
  getCart,
  type CartIdentity,
} from './cart.js';
import {
  calculateOrderPricingQuote,
  type PricingQuoteResult,
} from './delivery-pricing.js';
import { reserveInventory } from './inventory.js';
import { enqueueNotification } from './notifications.js';
import {
  getPaymentMethodByCodeOrId,
  initiatePaymentForOrder,
  mapPaymentTransaction,
  type PaymentTransactionDTO,
} from './payment.js';

export const shippingAddressSchema = z.object({
  governorate: z.string().trim().max(100).optional().default(''),
  district: z.string().trim().max(100).optional().default(''),
  area: z.string().trim().max(120).optional().default(''),
  street: z.string().trim().max(200).optional().default(''),
  building: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  pinSource: z.enum(['gps', 'manual', 'none']).optional().default('none'),
});

export const checkoutQuoteSchema = z.object({
  branchId: z.string().trim().min(1).optional(),
  fulfillmentType: z.enum(['delivery', 'branch_pickup']).optional().default('delivery'),
  address: shippingAddressSchema.optional().default({
    governorate: '',
    district: '',
    area: '',
    street: '',
    pinSource: 'none',
  }),
  couponCode: z.string().trim().max(64).nullable().optional(),
  redeemLoyaltyPoints: z.number().int().min(0).optional().default(0),
  isUrgent: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        variantId: z.string().trim().min(1),
        qty: z.number().int().min(1).max(999),
      })
    )
    .optional(),
});

export const placeOrderSchema = checkoutQuoteSchema.extend({
  paymentMethodCode: z.string().trim().min(1),
  guestName: z.string().trim().max(120).optional().nullable(),
  guestEmail: z.string().trim().email().max(255).optional().nullable(),
  guestPhone: z.string().trim().min(6).max(32).optional().nullable(),
  idempotencyKey: z.string().trim().max(160).optional(),
});

export interface OrderDTO {
  id: string;
  orderNumber: string;
  trackingToken: string;
  userId: string | null;
  guestEmail: string | null;
  guestPhone: string | null;
  guestName: string | null;
  branchId: string;
  fulfillmentType: FulfillmentType;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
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

export interface PlaceOrderResult {
  order: OrderDTO;
  items: Array<{
    id: string;
    productId: string;
    variantId: string;
    sku: string;
    titleEn: string;
    titleAr: string;
    qty: number;
    unitPriceMinor: number;
    discountMinor: number;
    lineTotalMinor: number;
    weightGrams: number;
  }>;
  paymentTransaction: PaymentTransactionDTO;
  paymentInstructions: PaymentInstructions;
  idempotentReplay: boolean;
}

interface OrderRow {
  id: string;
  order_number: string;
  tracking_token: string;
  user_id: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  guest_name: string | null;
  branch_id: string;
  fulfillment_type: FulfillmentType;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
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

function mapOrderRow(row: OrderRow): OrderDTO {
  let shippingAddress: Record<string, unknown> = {};
  try {
    shippingAddress = JSON.parse(row.shipping_address_json || '{}') as Record<string, unknown>;
  } catch {
    shippingAddress = {};
  }
  return {
    id: row.id,
    orderNumber: row.order_number,
    trackingToken: row.tracking_token,
    userId: row.user_id,
    guestEmail: row.guest_email,
    guestPhone: row.guest_phone,
    guestName: row.guest_name,
    branchId: row.branch_id,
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
    shippingAddress,
    isUrgent: Boolean(row.is_urgent),
    placedAt: row.placed_at,
    updatedAt: row.updated_at,
  };
}

function generateOrderNumber(): string {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomInt(100000, 999999);
  const tail = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ORD-${year}-${suffix}${tail}`;
}

async function resolveItemsAndBranch(
  db: DbExecutor,
  identity: CartIdentity,
  input: z.infer<typeof checkoutQuoteSchema>
): Promise<{
  branchId: string;
  items: Array<{ variantId: string; qty: number }>;
  couponCode: string | null;
  cartId: string | null;
}> {
  const cartRow = await findCartRow(db, identity);

  if (input.items && input.items.length > 0) {
    let branchId = input.branchId ?? cartRow?.branch_id ?? null;
    if (!branchId) {
      const defBranch = await db.get<{ id: string }>(
        "SELECT id FROM branches WHERE is_active = ? ORDER BY CASE WHEN code = 'MAIN' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
        [true]
      );
      branchId = defBranch?.id ?? null;
    }
    if (!branchId) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'branchId is required');
    }
    const couponCode =
      input.couponCode !== undefined ? input.couponCode : cartRow?.coupon_code ?? null;
    return {
      branchId,
      items: input.items,
      couponCode,
      cartId: cartRow?.id ?? null,
    };
  }

  if (!identity.userId && !identity.guestToken) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Cart items or explicit items required');
  }

  const cart = await getCart(db, identity, input.branchId);
  if (cart.items.length === 0) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Cart is empty');
  }
  if (!cart.branchId) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Branch selection is required');
  }

  return {
    branchId: cart.branchId,
    items: cart.items.map((i) => ({ variantId: i.variantId, qty: i.qty })),
    couponCode: input.couponCode !== undefined ? input.couponCode : cart.couponCode,
    cartId: cart.id,
  };
}

export async function getCheckoutQuote(
  db: DbExecutor,
  identity: CartIdentity,
  rawInput: z.infer<typeof checkoutQuoteSchema>
): Promise<PricingQuoteResult> {
  const input = checkoutQuoteSchema.parse(rawInput);
  const resolved = await resolveItemsAndBranch(db, identity, input);

  return calculateOrderPricingQuote(db, {
    branchId: resolved.branchId,
    items: resolved.items,
    fulfillmentType: input.fulfillmentType,
    address: input.address,
    couponCode: resolved.couponCode,
    userId: identity.userId,
    redeemLoyaltyPoints: input.redeemLoyaltyPoints,
    isUrgent: input.isUrgent,
  });
}

export async function placeOrder(
  db: DbClient,
  config: AppConfig,
  params: {
    identity: CartIdentity;
    input: z.infer<typeof placeOrderSchema>;
    headerIdempotencyKey?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
): Promise<PlaceOrderResult> {
  const input = placeOrderSchema.parse(params.input);
  const idempotencyKey =
    (params.headerIdempotencyKey ?? input.idempotencyKey)?.trim() || null;

  if (input.fulfillmentType === 'delivery') {
    const hasAddressText = Boolean(
      input.address.governorate?.trim() &&
        input.address.district?.trim() &&
        input.address.street?.trim()
    );
    const hasPin =
      input.address.pinSource !== 'none' &&
      input.address.latitude != null &&
      input.address.longitude != null;
    if (!hasAddressText && !hasPin) {
      throw new AppError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'Delivery address details (governorate, district, street) or map pin coordinates are required'
      );
    }
  }

  if (!params.identity.userId) {
    if (!input.guestName?.trim() || (!input.guestPhone?.trim() && !input.guestEmail?.trim())) {
      throw new AppError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'Guest checkout requires guestName and either guestPhone or guestEmail'
      );
    }
  }

  return db.transaction(async (tx) => {
    // Idempotency replay check inside serialized transaction
    if (idempotencyKey) {
      const existingOrder = await tx.get<OrderRow>(
        'SELECT * FROM orders WHERE idempotency_key = ?',
        [idempotencyKey]
      );
      if (existingOrder) {
        if (
          params.identity.userId &&
          existingOrder.user_id &&
          existingOrder.user_id !== params.identity.userId
        ) {
          throw new AppError(
            409,
            ErrorCodes.CONFLICT,
            'Idempotency key already used by another account'
          );
        }

        const existingItems = await tx.query<{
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
        }>('SELECT * FROM order_items WHERE order_id = ?', [existingOrder.id]);

        const existingTx = await tx.get<Record<string, unknown>>(
          `SELECT * FROM payment_transactions
           WHERE order_id = ? AND tx_type != 'refund'
           ORDER BY created_at DESC LIMIT 1`,
          [existingOrder.id]
        );
        const pm = await getPaymentMethodByCodeOrId(
          tx,
          (existingTx?.payment_method_id as string) ?? input.paymentMethodCode
        );
        const mappedTx = mapPaymentTransaction(existingTx as never);
        return {
          order: mapOrderRow(existingOrder),
          items: existingItems.map((it) => ({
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
          paymentTransaction: mappedTx,
          paymentInstructions: {
            mode: pm.mode,
            providerCode: pm.code,
            accountNumber: pm.accountNumber,
            accountHolderName: pm.accountHolderName,
            qrImageFileId: pm.qrImageFileId,
            qrPayload:
              typeof pm.config?.qrPayload === 'string' ? pm.config.qrPayload : null,
            instructionsEn: pm.instructionsEn,
            instructionsAr: pm.instructionsAr,
            requiresReceiptUpload: pm.mode === 'manual_transfer',
            expiresAt: mappedTx.expiresAt,
          },
          idempotentReplay: true,
        };
      }
    }

    const paymentMethod = await getPaymentMethodByCodeOrId(tx, input.paymentMethodCode);
    if (!paymentMethod.isActive) {
      throw new AppError(422, ErrorCodes.VALIDATION_ERROR, 'Selected payment method is not active');
    }

    const resolved = await resolveItemsAndBranch(tx, params.identity, input);
    const quote = await calculateOrderPricingQuote(tx, {
      branchId: resolved.branchId,
      items: resolved.items,
      fulfillmentType: input.fulfillmentType,
      address: input.address,
      couponCode: resolved.couponCode,
      userId: params.identity.userId,
      redeemLoyaltyPoints: input.redeemLoyaltyPoints,
      isUrgent: input.isUrgent,
    });

    const orderId = crypto.randomUUID();
    const orderNumber = generateOrderNumber();
    const trackingToken = crypto.randomBytes(24).toString('base64url');
    const now = nowIso();
    const reservationExpiresAt = addMinutesIso(30);

    const initialOrderStatus: OrderStatus = 'pending_confirmation';
    const initialPaymentStatus: PaymentStatus =
      paymentMethod.mode === 'cod'
        ? 'cod_pending'
        : paymentMethod.mode === 'manual_transfer'
          ? 'awaiting_transfer'
          : 'pending_gateway';
    const initialDeliveryStatus = 'unassigned';

    let guestEmail = input.guestEmail?.toLowerCase() ?? null;
    let guestPhone = input.guestPhone ?? null;
    let guestName = input.guestName ?? null;
    if (params.identity.userId) {
      const userRow = await tx.get<{
        full_name: string;
        email: string | null;
        phone: string | null;
      }>('SELECT full_name, email, phone FROM users WHERE id = ?', [params.identity.userId]);
      if (userRow) {
        guestName = guestName ?? userRow.full_name;
        guestEmail = guestEmail ?? userRow.email;
        guestPhone = guestPhone ?? userRow.phone;
      }
    }

    // 1. Insert order first (FK target for order_items & inventory_reservations)
    await tx.run(
      `INSERT INTO orders (
        id, order_number, tracking_token, user_id, guest_email, guest_phone, guest_name,
        branch_id, fulfillment_type, order_status, payment_status, delivery_status,
        currency, subtotal_minor, discount_minor, delivery_fee_minor, tax_minor,
        loyalty_discount_minor, total_minor, coupon_code, shipping_address_json,
        is_urgent, idempotency_key, placed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        orderNumber,
        trackingToken,
        params.identity.userId,
        guestEmail,
        guestPhone,
        guestName,
        quote.branchId,
        quote.fulfillmentType,
        initialOrderStatus,
        initialPaymentStatus,
        initialDeliveryStatus,
        quote.currency,
        quote.subtotalMinor,
        quote.discountMinor,
        quote.deliveryFeeMinor,
        quote.taxMinor,
        quote.loyaltyDiscountMinor,
        quote.totalMinor,
        quote.appliedCouponCode,
        JSON.stringify(input.address ?? {}),
        quote.isUrgent,
        idempotencyKey,
        now,
        now,
      ]
    );

    // 2. Insert order_items
    const insertedItems: PlaceOrderResult['items'] = [];
    for (const item of quote.items) {
      const orderItemId = crypto.randomUUID();
      await tx.run(
        `INSERT INTO order_items (
          id, order_id, product_id, variant_id, sku,
          title_en, title_ar, qty, unit_price_minor, discount_minor, line_total_minor, weight_grams
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderItemId,
          orderId,
          item.productId,
          item.variantId,
          item.sku,
          `${item.productNameEn} - ${item.titleEn}`,
          `${item.productNameAr} - ${item.titleAr}`,
          item.qty,
          item.effectiveUnitPriceMinor,
          item.lineDiscountMinor,
          item.lineTotalMinor,
          item.weightGrams,
        ]
      );

      insertedItems.push({
        id: orderItemId,
        productId: item.productId,
        variantId: item.variantId,
        sku: item.sku,
        titleEn: `${item.productNameEn} - ${item.titleEn}`,
        titleAr: `${item.productNameAr} - ${item.titleAr}`,
        qty: item.qty,
        unitPriceMinor: item.effectiveUnitPriceMinor,
        discountMinor: item.lineDiscountMinor,
        lineTotalMinor: item.lineTotalMinor,
        weightGrams: item.weightGrams,
      });

      // Atomic flash sale usage increment
      if (item.flashSaleId && item.flashSaleQtyUsed > 0) {
        const fsRes = await tx.run(
          `UPDATE flash_sales
           SET sold_qty = sold_qty + ?
           WHERE id = ? AND sold_qty + ? <= max_qty`,
          [item.flashSaleQtyUsed, item.flashSaleId, item.flashSaleQtyUsed]
        );
        if (fsRes.changes !== 1) {
          throw new AppError(
            409,
            ErrorCodes.CONFLICT,
            'Flash sale quota exhausted during checkout'
          );
        }
      }
    }

    // 3. Atomic transactional inventory reservation (throws 409 INSUFFICIENT_STOCK on race loss)
    await reserveInventory(tx, {
      orderId,
      expiresAt: reservationExpiresAt,
      items: quote.items.map((i) => ({
        branchId: quote.branchId,
        variantId: i.variantId,
        qty: i.qty,
      })),
    });

    // 4. Atomic coupon usage increment
    if (quote.appliedCouponId) {
      const cRes = await tx.run(
        `UPDATE coupons
         SET used_count = used_count + 1
         WHERE id = ? AND is_active = ? AND (usage_limit IS NULL OR used_count < usage_limit)`,
        [quote.appliedCouponId, true]
      );
      if (cRes.changes !== 1) {
        throw new AppError(409, ErrorCodes.CONFLICT, 'Coupon usage limit exceeded during checkout');
      }
    }

    // 5. Atomic loyalty points deduction
    if (quote.loyaltyPointsRedeemed > 0 && params.identity.userId) {
      const lRes = await tx.run(
        `UPDATE loyalty_accounts
         SET points_balance = points_balance - ?,
             lifetime_redeemed = lifetime_redeemed + ?,
             updated_at = ?
         WHERE user_id = ? AND points_balance >= ?`,
        [
          quote.loyaltyPointsRedeemed,
          quote.loyaltyPointsRedeemed,
          now,
          params.identity.userId,
          quote.loyaltyPointsRedeemed,
        ]
      );
      if (lRes.changes !== 1) {
        throw new AppError(409, ErrorCodes.CONFLICT, 'Insufficient loyalty points balance');
      }
      const acc = await tx.get<{ id: string }>(
        'SELECT id FROM loyalty_accounts WHERE user_id = ?',
        [params.identity.userId]
      );
      if (acc) {
        await tx.run(
          `INSERT INTO loyalty_ledger (id, account_id, order_id, delta_points, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            acc.id,
            orderId,
            -quote.loyaltyPointsRedeemed,
            `Redeemed on order ${orderNumber}`,
            now,
          ]
        );
      }
    }

    // 6. Initial status history across domains
    await tx.run(
      `INSERT INTO order_status_history (id, order_id, domain, from_status, to_status, actor_user_id, note, created_at)
       VALUES (?, ?, 'order', NULL, ?, ?, 'Order placed', ?)`,
      [crypto.randomUUID(), orderId, initialOrderStatus, params.identity.userId, now]
    );
    await tx.run(
      `INSERT INTO order_status_history (id, order_id, domain, from_status, to_status, actor_user_id, note, created_at)
       VALUES (?, ?, 'payment', NULL, ?, ?, 'Payment initiated', ?)`,
      [crypto.randomUUID(), orderId, initialPaymentStatus, params.identity.userId, now]
    );
    await tx.run(
      `INSERT INTO order_status_history (id, order_id, domain, from_status, to_status, actor_user_id, note, created_at)
       VALUES (?, ?, 'delivery', NULL, ?, ?, 'Awaiting fulfillment & dispatch', ?)`,
      [crypto.randomUUID(), orderId, initialDeliveryStatus, params.identity.userId, now]
    );

    // 7. Initiate decoupled payment transaction
    const paymentExpiresAt =
      paymentMethod.mode === 'manual_transfer'
        ? addHoursIso(24)
        : paymentMethod.mode === 'external_api'
          ? reservationExpiresAt
          : null;

    const paymentInit = await initiatePaymentForOrder(tx, config, {
      orderId,
      orderNumber,
      amountMinor: quote.totalMinor,
      currency: quote.currency,
      paymentMethod,
      expiresAt: paymentExpiresAt,
    });

    // 8. Enqueue order confirmation notification (+ in-app notification if userId present)
    const recipient = guestEmail ?? guestPhone ?? params.identity.userId ?? orderNumber;
    await enqueueNotification(tx, {
      dedupKey: `order_confirm:${orderId}`,
      channel: 'in_app',
      recipient,
      templateKey: 'order_confirmation',
      userId: params.identity.userId,
      orderId,
      titleEn: `Order Placed: ${orderNumber}`,
      titleAr: `تم استلام الطلب: ${orderNumber}`,
      bodyEn: `Your order ${orderNumber} has been placed successfully.`,
      bodyAr: `تم استلام طلبك رقم ${orderNumber} بنجاح.`,
      createInApp: Boolean(params.identity.userId),
      payload: {
        orderId,
        orderNumber,
        trackingToken,
        userId: params.identity.userId,
        totalMinor: quote.totalMinor,
        currency: quote.currency,
        paymentMethodCode: paymentMethod.code,
      },
    });

    // 9. Clear cart if order used cart items (or clear cart if it exists and not direct isolated test)
    if (resolved.cartId && (!input.items || input.items.length === 0)) {
      await clearCart(tx, resolved.cartId);
    }

    // 10. Immutable Audit Log
    await writeAuditLog(tx, {
      actorUserId: params.identity.userId,
      effectiveUserId: params.identity.userId,
      action: 'order.placed',
      resourceType: 'order',
      resourceId: orderId,
      branchId: quote.branchId,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      after: {
        orderNumber,
        fulfillmentType: quote.fulfillmentType,
        totalMinor: quote.totalMinor,
        paymentMethodCode: paymentMethod.code,
        paymentStatus: initialPaymentStatus,
      },
    });

    const createdOrder = await tx.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [orderId]);

    return {
      order: mapOrderRow(createdOrder!),
      items: insertedItems,
      paymentTransaction: paymentInit.transaction,
      paymentInstructions: paymentInit.instructions,
      idempotentReplay: false,
    };
  });
}
