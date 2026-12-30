import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  ErrorCodes,
  PAYMENT_TRANSITIONS,
  addHoursIso,
  assertTransition,
  isExpired,
  nowIso,
  type PaymentMode,
  type PaymentStatus,
} from '@ecommerce/shared';
import type { AppConfig } from '../config/env.js';
import type { DbClient, DbExecutor } from '../db/client.js';
import {
  defaultPaymentRegistry,
  type PaymentInstructions,
  type PaymentMethodConfig,
} from '../integrations/payments/index.js';
import type { StorageAdapter } from '../integrations/storage/types.js';
import { writeAuditLog } from '../security/audit.js';
import { validateUploadBuffer } from '../security/upload-validator.js';
import type { AuditActorMeta } from './business.js';
import { commitReservation, releaseReservation } from './inventory.js';
import { enqueueNotification } from './notifications.js';

export interface RecordRefundInput {
  orderId: string;
  returnId?: string | null;
  amountMinor: number;
  reason: string;
  actorUserId: string;
}

export interface PaymentTransactionDTO {
  id: string;
  orderId: string;
  paymentMethodId: string;
  parentTransactionId: string | null;
  returnId: string | null;
  providerCode: string;
  txType: 'charge' | 'cod_collection' | 'refund';
  status: PaymentStatus;
  amountMinor: number;
  currency: string;
  transactionReference: string | null;
  payerAccount: string | null;
  payerName: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  expiresAt: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentReceiptDTO {
  id: string;
  paymentTransactionId: string;
  uploadedFileId: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hex: string;
  uploadedBy: string | null;
  createdAt: string;
}

interface PaymentMethodRow {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  mode: PaymentMode;
  provider_adapter: string;
  account_number: string | null;
  account_holder_name: string | null;
  qr_image_file_id: string | null;
  instructions_en: string | null;
  instructions_ar: string | null;
  config_json: string;
  is_active: number | boolean;
  sort_order: number;
}

interface PaymentTransactionRow {
  id: string;
  order_id: string;
  payment_method_id: string;
  parent_transaction_id: string | null;
  return_id: string | null;
  provider_code: string;
  tx_type: 'charge' | 'cod_collection' | 'refund';
  status: PaymentStatus;
  amount_minor: number;
  currency: string;
  transaction_reference: string | null;
  payer_account: string | null;
  payer_name: string | null;
  verified_by: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  expires_at: string | null;
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

interface PaymentReceiptRow {
  id: string;
  payment_transaction_id: string;
  uploaded_file_id: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_hex: string;
  uploaded_by: string | null;
  created_at: string;
}

function safeParseJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function safeTokenCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function mapPaymentMethod(row: PaymentMethodRow): PaymentMethodConfig {
  return {
    id: row.id,
    code: row.code,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    mode: row.mode,
    providerAdapter: row.provider_adapter,
    accountNumber: row.account_number,
    accountHolderName: row.account_holder_name,
    qrImageFileId: row.qr_image_file_id,
    instructionsEn: row.instructions_en,
    instructionsAr: row.instructions_ar,
    config: safeParseJson(row.config_json),
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order),
  };
}

export function mapPaymentTransaction(row: PaymentTransactionRow): PaymentTransactionDTO {
  return {
    id: row.id,
    orderId: row.order_id,
    paymentMethodId: row.payment_method_id,
    parentTransactionId: row.parent_transaction_id,
    returnId: row.return_id,
    providerCode: row.provider_code,
    txType: row.tx_type,
    status: row.status,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    transactionReference: row.transaction_reference,
    payerAccount: row.payer_account,
    payerName: row.payer_name,
    verifiedBy: row.verified_by,
    verifiedAt: row.verified_at,
    rejectionReason: row.rejection_reason,
    expiresAt: row.expires_at,
    metadata: safeParseJson(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPaymentReceipt(row: PaymentReceiptRow): PaymentReceiptDTO {
  return {
    id: row.id,
    paymentTransactionId: row.payment_transaction_id,
    uploadedFileId: row.uploaded_file_id,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256Hex: row.sha256_hex,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
  };
}

export async function listPaymentMethods(
  db: DbExecutor,
  options: { activeOnly?: boolean } = {}
): Promise<PaymentMethodConfig[]> {
  const rows = options.activeOnly
    ? await db.query<PaymentMethodRow>(
        'SELECT * FROM payment_methods WHERE is_active = ? ORDER BY sort_order ASC, code ASC',
        [true]
      )
    : await db.query<PaymentMethodRow>(
        'SELECT * FROM payment_methods ORDER BY sort_order ASC, code ASC'
      );
  return rows.map(mapPaymentMethod);
}

export async function getPaymentMethodByCodeOrId(
  db: DbExecutor,
  codeOrId: string
): Promise<PaymentMethodConfig> {
  const row = await db.get<PaymentMethodRow>(
    'SELECT * FROM payment_methods WHERE id = ? OR LOWER(code) = ?',
    [codeOrId, codeOrId.trim().toLowerCase()]
  );
  if (!row) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, `Payment method '${codeOrId}' not found`);
  }
  return mapPaymentMethod(row);
}

/**
 * Initiates a payment transaction for an order inside an existing DB transaction.
 */
export async function initiatePaymentForOrder(
  tx: DbExecutor,
  _config: AppConfig,
  params: {
    orderId: string;
    orderNumber: string;
    amountMinor: number;
    currency: string;
    paymentMethod: PaymentMethodConfig;
    expiresAt?: string | null;
  }
): Promise<{
  transaction: PaymentTransactionDTO;
  instructions: PaymentInstructions;
}> {
  const adapter = defaultPaymentRegistry.getAdapter(
    params.paymentMethod.providerAdapter,
    params.paymentMethod.mode
  );
  const init = adapter.initiatePayment({
    orderId: params.orderId,
    orderNumber: params.orderNumber,
    amountMinor: params.amountMinor,
    currency: params.currency,
    paymentMethod: params.paymentMethod,
    expiresAt: params.expiresAt ?? null,
  });

  const txId = crypto.randomUUID();
  const now = nowIso();
  await tx.run(
    `INSERT INTO payment_transactions (
      id, order_id, payment_method_id, parent_transaction_id, return_id,
      provider_code, tx_type, status, amount_minor, currency,
      transaction_reference, payer_account, payer_name,
      verified_by, verified_at, rejection_reason, expires_at,
      metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?, ?)`,
    [
      txId,
      params.orderId,
      params.paymentMethod.id,
      params.paymentMethod.code,
      init.txType,
      init.initialStatus,
      params.amountMinor,
      params.currency,
      init.expiresAt,
      JSON.stringify(init.metadata ?? {}),
      now,
      now,
    ]
  );

  const row = await tx.get<PaymentTransactionRow>(
    'SELECT * FROM payment_transactions WHERE id = ?',
    [txId]
  );

  return {
    transaction: mapPaymentTransaction(row!),
    instructions: init.instructions,
  };
}

/**
 * Customer or token-authorized guest uploads transfer receipt + transaction reference.
 * Invariant: NEVER transitions payment to 'paid'.
 */
export async function submitPaymentReceipt(
  db: DbClient,
  storage: StorageAdapter,
  params: {
    txId: string;
    fileBuffer: Buffer;
    declaredMimeType?: string;
    originalFilename: string;
    transactionReference: string;
    payerAccount: string;
    payerName: string;
    actorUserId: string | null;
    canVerifyStaff?: boolean;
    orderNumber?: string;
    trackingToken?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
): Promise<{
  transaction: PaymentTransactionDTO;
  receipt: PaymentReceiptDTO;
}> {
  const txRow = await db.get<PaymentTransactionRow>(
    'SELECT * FROM payment_transactions WHERE id = ?',
    [params.txId]
  );
  if (!txRow) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Payment transaction not found');
  }

  const order = await db.get<{
    id: string;
    order_number: string;
    tracking_token: string;
    user_id: string | null;
    branch_id: string;
    order_status: string;
    payment_status: PaymentStatus;
  }>(
    'SELECT id, order_number, tracking_token, user_id, branch_id, order_status, payment_status FROM orders WHERE id = ?',
    [txRow.order_id]
  );
  if (!order) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Associated order not found');
  }

  // Authorize customer OR guest OR staff
  let authorized = false;
  if (params.canVerifyStaff) {
    authorized = true;
  } else if (params.actorUserId && order.user_id && order.user_id === params.actorUserId) {
    authorized = true;
  } else if (params.orderNumber && params.trackingToken) {
    if (
      params.orderNumber.trim() === order.order_number &&
      safeTokenCompare(order.tracking_token, params.trackingToken.trim())
    ) {
      authorized = true;
    }
  }

  if (!authorized) {
    if (!params.actorUserId && !params.trackingToken) {
      throw new AppError(401, ErrorCodes.UNAUTHORIZED, 'Authentication or valid tracking token required');
    }
    throw new AppError(403, ErrorCodes.FORBIDDEN, 'Not authorized to upload receipt for this payment');
  }

  if (order.order_status === 'cancelled') {
    throw new AppError(
      409,
      ErrorCodes.INVALID_STATE_TRANSITION,
      'Cannot submit payment receipt for a cancelled order'
    );
  }

  if (txRow.status === 'expired' || isExpired(txRow.expires_at)) {
    if (txRow.status !== 'expired') {
      await db.transaction(async (tx) => {
        const now = nowIso();
        await tx.run(
          "UPDATE payment_transactions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'awaiting_transfer'",
          [now, txRow.id]
        );
        await tx.run(
          "UPDATE orders SET payment_status = 'expired', updated_at = ? WHERE id = ? AND payment_status = 'awaiting_transfer'",
          [now, order.id]
        );
        await releaseReservation(tx, order.id, 'expired');
      });
    }
    throw new AppError(410, ErrorCodes.PAYMENT_EXPIRED, 'Payment window has expired');
  }

  if (txRow.status !== 'awaiting_transfer') {
    throw new AppError(
      409,
      ErrorCodes.INVALID_STATE_TRANSITION,
      `Cannot upload receipt when payment transaction is in '${txRow.status}' status`
    );
  }

  // Ensure inventory reservation is still active and unexpired
  const activeRes = await db.get<{ id: string; expires_at: string }>(
    `SELECT id, expires_at FROM inventory_reservations
     WHERE order_id = ? AND status = 'active' LIMIT 1`,
    [order.id]
  );
  if (!activeRes || isExpired(activeRes.expires_at)) {
    await db.transaction(async (tx) => {
      const now = nowIso();
      await tx.run(
        "UPDATE payment_transactions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'awaiting_transfer'",
        [now, txRow.id]
      );
      await tx.run(
        "UPDATE orders SET payment_status = 'expired', updated_at = ? WHERE id = ? AND payment_status = 'awaiting_transfer'",
        [now, order.id]
      );
      await releaseReservation(tx, order.id, 'expired');
    });
    throw new AppError(
      410,
      ErrorCodes.PAYMENT_EXPIRED,
      'Inventory reservation has expired; please place a new order'
    );
  }

  const methodRow = await db.get<PaymentMethodRow>(
    'SELECT * FROM payment_methods WHERE id = ?',
    [txRow.payment_method_id]
  );
  if (!methodRow || methodRow.mode !== 'manual_transfer') {
    throw new AppError(
      422,
      ErrorCodes.VALIDATION_ERROR,
      'Receipts are only applicable to manual transfer payment methods'
    );
  }
  const method = mapPaymentMethod(methodRow);
  const adapter = defaultPaymentRegistry.getAdapter(method.providerAdapter, method.mode);

  const proofResult = adapter.submitCustomerProof!({
    paymentMethod: method,
    transactionReference: params.transactionReference,
    payerAccount: params.payerAccount,
    payerName: params.payerName,
  });

  // Check duplicate (provider_code, transaction_reference) across active transactions
  const duplicateRef = await db.get<{ id: string }>(
    `SELECT id FROM payment_transactions
     WHERE provider_code = ? AND transaction_reference = ?
       AND id != ? AND status NOT IN ('declined', 'expired', 'cancelled')`,
    [txRow.provider_code, proofResult.transactionReference, txRow.id]
  );
  if (duplicateRef) {
    throw new AppError(
      409,
      ErrorCodes.DUPLICATE_TX_REFERENCE,
      'This transaction reference has already been submitted for another active payment'
    );
  }

  // Validate magic bytes & size (5 MB max; JPEG/PNG/WEBP/PDF)
  const validated = validateUploadBuffer({
    buffer: params.fileBuffer,
    declaredMimeType: params.declaredMimeType,
    originalFilename: params.originalFilename,
    category: 'receipt',
  });

  const stored = await storage.putObject({
    category: 'receipt',
    extension: validated.extension,
    buffer: params.fileBuffer,
  });

  const uploadedFileId = crypto.randomUUID();
  const receiptId = crypto.randomUUID();
  const now = nowIso();

  try {
    return await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO uploaded_files (
          id, storage_key, category, original_filename, mime_type,
          size_bytes, sha256_hex, uploaded_by, is_public, created_at
        ) VALUES (?, ?, 'receipt', ?, ?, ?, ?, ?, ?, ?)`,
        [
          uploadedFileId,
          stored.storageKey,
          validated.sanitizedFilename,
          validated.mimeType,
          validated.sizeBytes,
          validated.sha256Hex,
          params.actorUserId,
          false,
          now,
        ]
      );

      await tx.run(
        `INSERT INTO payment_receipts (
          id, payment_transaction_id, uploaded_file_id, original_filename,
          mime_type, size_bytes, sha256_hex, uploaded_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          receiptId,
          txRow.id,
          uploadedFileId,
          validated.sanitizedFilename,
          validated.mimeType,
          validated.sizeBytes,
          validated.sha256Hex,
          params.actorUserId,
          now,
        ]
      );

      assertTransition('payment', PAYMENT_TRANSITIONS, txRow.status, proofResult.nextStatus);

      await tx.run(
        `UPDATE payment_transactions
         SET status = ?, transaction_reference = ?, payer_account = ?, payer_name = ?, updated_at = ?
         WHERE id = ?`,
        [
          proofResult.nextStatus,
          proofResult.transactionReference,
          proofResult.payerAccount,
          proofResult.payerName,
          now,
          txRow.id,
        ]
      );

      await tx.run(
        'UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?',
        [proofResult.nextStatus, now, order.id]
      );

      await tx.run(
        `INSERT INTO order_status_history (
          id, order_id, domain, from_status, to_status, actor_user_id, note, created_at
        ) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          order.id,
          txRow.status,
          proofResult.nextStatus,
          params.actorUserId,
          `Customer submitted receipt with ref ${proofResult.transactionReference}`,
          now,
        ]
      );

      await writeAuditLog(tx, {
        actorUserId: params.actorUserId,
        effectiveUserId: params.actorUserId,
        action: 'payment.receipt_submitted',
        resourceType: 'payment_transaction',
        resourceId: txRow.id,
        branchId: order.branch_id,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
        before: { status: txRow.status },
        after: {
          status: proofResult.nextStatus,
          transactionReference: proofResult.transactionReference,
          receiptId,
        },
      });

      const updatedTx = await tx.get<PaymentTransactionRow>(
        'SELECT * FROM payment_transactions WHERE id = ?',
        [txRow.id]
      );
      const createdReceipt = await tx.get<PaymentReceiptRow>(
        'SELECT * FROM payment_receipts WHERE id = ?',
        [receiptId]
      );

      return {
        transaction: mapPaymentTransaction(updatedTx!),
        receipt: mapPaymentReceipt(createdReceipt!),
      };
    });
  } catch (err) {
    await storage.deleteObject(stored.storageKey).catch(() => undefined);
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE') || msg.includes('unique')) {
      throw new AppError(
        409,
        ErrorCodes.DUPLICATE_TX_REFERENCE,
        'This transaction reference has already been submitted for another active payment'
      );
    }
    throw err;
  }
}

/**
 * Allows retrying a declined manual transfer while the order's inventory reservation is still active.
 */
export async function retryDeclinedPayment(
  db: DbClient,
  config: AppConfig,
  params: {
    txId: string;
    paymentMethodCode?: string;
    actorUserId: string | null;
    orderNumber?: string;
    trackingToken?: string;
  }
): Promise<{ transaction: PaymentTransactionDTO; instructions: PaymentInstructions }> {
  const prevTx = await db.get<PaymentTransactionRow>(
    'SELECT * FROM payment_transactions WHERE id = ?',
    [params.txId]
  );
  if (!prevTx) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Payment transaction not found');
  }
  const order = await db.get<{
    id: string;
    order_number: string;
    tracking_token: string;
    user_id: string | null;
    order_status: string;
    payment_status: PaymentStatus;
    total_minor: number;
    currency: string;
  }>(
    'SELECT id, order_number, tracking_token, user_id, order_status, payment_status, total_minor, currency FROM orders WHERE id = ?',
    [prevTx.order_id]
  );
  if (!order) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
  }

  let authorized = false;
  if (params.actorUserId && order.user_id && order.user_id === params.actorUserId) {
    authorized = true;
  } else if (
    params.orderNumber &&
    params.trackingToken &&
    params.orderNumber.trim() === order.order_number &&
    safeTokenCompare(order.tracking_token, params.trackingToken.trim())
  ) {
    authorized = true;
  }
  if (!authorized) {
    throw new AppError(403, ErrorCodes.FORBIDDEN, 'Not authorized to retry this payment');
  }

  if (prevTx.status !== 'declined') {
    throw new AppError(
      409,
      ErrorCodes.INVALID_STATE_TRANSITION,
      `Retry is only allowed on declined payments (current status: ${prevTx.status})`
    );
  }
  if (order.order_status === 'cancelled') {
    throw new AppError(409, ErrorCodes.INVALID_STATE_TRANSITION, 'Order is cancelled');
  }

  const activeRes = await db.get<{ id: string; expires_at: string }>(
    `SELECT id, expires_at FROM inventory_reservations
     WHERE order_id = ? AND status = 'active' LIMIT 1`,
    [order.id]
  );
  if (!activeRes || isExpired(activeRes.expires_at)) {
    throw new AppError(
      410,
      ErrorCodes.PAYMENT_EXPIRED,
      'Inventory reservation has expired; please place a new order'
    );
  }

  const method = await getPaymentMethodByCodeOrId(
    db,
    params.paymentMethodCode ?? prevTx.payment_method_id
  );
  if (!method.isActive) {
    throw new AppError(422, ErrorCodes.VALIDATION_ERROR, 'Selected payment method is inactive');
  }

  return db.transaction(async (tx) => {
    const initiated = await initiatePaymentForOrder(tx, config, {
      orderId: order.id,
      orderNumber: order.order_number,
      amountMinor: Number(order.total_minor),
      currency: order.currency,
      paymentMethod: method,
      expiresAt: addHoursIso(24),
    });

    const now = nowIso();
    await tx.run('UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?', [
      initiated.transaction.status,
      now,
      order.id,
    ]);
    await tx.run(
      `INSERT INTO order_status_history (
        id, order_id, domain, from_status, to_status, actor_user_id, note, created_at
      ) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        order.id,
        order.payment_status,
        initiated.transaction.status,
        params.actorUserId,
        'Customer initiated payment retry after decline',
        now,
      ]
    );

    return initiated;
  });
}

export const verifyPaymentSchema = z.object({
  decision: z.enum(['approve', 'decline']),
  expected_reference: z.string().trim().max(200).optional(),
  expectedReference: z.string().trim().max(200).optional(),
  note: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(500).optional(),
});

/**
 * Staff payment verification (`payments:verify`).
 * Supports both manual transfers ('under_verification') and collected COD ('cod_collected').
 * Approve -> 'paid' + commits inventory reservation.
 * Decline -> 'declined' + logs audit/history.
 */
export async function verifyManualPayment(
  db: DbClient,
  txId: string,
  input: z.infer<typeof verifyPaymentSchema>,
  audit: AuditActorMeta
): Promise<PaymentTransactionDTO> {
  const data = verifyPaymentSchema.parse(input);
  const expectedRef = data.expected_reference ?? data.expectedReference;

  const txOutcome = await db.transaction(async (tx): Promise<
    | { expired: true; message: string }
    | { expired: false; transaction: PaymentTransactionDTO }
  > => {
    const txRow = await tx.get<PaymentTransactionRow>(
      'SELECT * FROM payment_transactions WHERE id = ?',
      [txId]
    );
    if (!txRow) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Payment transaction not found');
    }

    const order = await tx.get<{
      id: string;
      order_number: string;
      branch_id: string;
      user_id: string | null;
      guest_email: string | null;
      order_status: string;
      payment_status: PaymentStatus;
    }>(
      'SELECT id, order_number, branch_id, user_id, guest_email, order_status, payment_status FROM orders WHERE id = ?',
      [txRow.order_id]
    );
    if (!order) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
    }

    if (order.order_status === 'cancelled') {
      throw new AppError(
        409,
        ErrorCodes.INVALID_STATE_TRANSITION,
        'Cannot verify payment for a cancelled order'
      );
    }

    if (txRow.status !== 'under_verification' && txRow.status !== 'cod_collected') {
      if (txRow.status === 'expired') {
        return { expired: true, message: 'Payment has expired' };
      }
      throw new AppError(
        409,
        ErrorCodes.INVALID_STATE_TRANSITION,
        `Payment transaction must be 'under_verification' or 'cod_collected' to verify (current: '${txRow.status}')`
      );
    }

    // For manual transfers ('under_verification'), enforce payment & reservation expiry
    if (txRow.status === 'under_verification') {
      const paymentTimedOut = isExpired(txRow.expires_at);
      const activeRes = await tx.get<{ id: string; expires_at: string }>(
        `SELECT id, expires_at FROM inventory_reservations
         WHERE order_id = ? AND status = 'active' LIMIT 1`,
        [order.id]
      );
      const reservationTimedOut = !activeRes || isExpired(activeRes.expires_at);

      if (paymentTimedOut || reservationTimedOut) {
        const expNow = nowIso();
        await tx.run(
          "UPDATE payment_transactions SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('awaiting_transfer', 'under_verification')",
          [expNow, txRow.id]
        );
        await tx.run(
          "UPDATE orders SET payment_status = 'expired', updated_at = ? WHERE id = ? AND payment_status IN ('awaiting_transfer', 'under_verification')",
          [expNow, order.id]
        );
        await releaseReservation(tx, order.id, 'expired');
        return {
          expired: true,
          message: paymentTimedOut
            ? 'Payment window has expired'
            : 'Inventory reservation has expired',
        };
      }
    }

    let nextStatus: PaymentStatus;
    let rejectionReason: string | null = null;

    if (txRow.status === 'cod_collected') {
      if (expectedRef !== undefined && expectedRef.trim().length > 0) {
        const actual = (txRow.transaction_reference ?? '').trim();
        if (actual !== expectedRef.trim()) {
          throw new AppError(
            422,
            'REFERENCE_MISMATCH',
            'Transaction reference does not match expected reference',
            { expectedReference: expectedRef.trim(), actualReference: actual || null }
          );
        }
      }
      nextStatus = data.decision === 'approve' ? 'paid' : 'declined';
      rejectionReason =
        data.decision === 'decline'
          ? data.reason?.trim() || data.note?.trim() || 'COD verification declined'
          : null;
    } else {
      const methodRow = await tx.get<PaymentMethodRow>(
        'SELECT * FROM payment_methods WHERE id = ?',
        [txRow.payment_method_id]
      );
      const adapter = defaultPaymentRegistry.getAdapter(
        methodRow?.provider_adapter ?? 'manual_transfer',
        'manual_transfer'
      );
      const verification = adapter.verifyManualPayment!({
        decision: data.decision,
        expectedReference: expectedRef,
        actualReference: txRow.transaction_reference,
        note: data.note,
        reason: data.reason,
      });
      nextStatus = verification.nextStatus;
      rejectionReason = verification.rejectionReason;
    }

    assertTransition('payment', PAYMENT_TRANSITIONS, txRow.status, nextStatus);

    const now = nowIso();
    await tx.run(
      `UPDATE payment_transactions
       SET status = ?, verified_by = ?, verified_at = ?, rejection_reason = ?, updated_at = ?
       WHERE id = ?`,
      [nextStatus, audit.actorUserId, now, rejectionReason, now, txRow.id]
    );

    await tx.run(
      'UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?',
      [nextStatus, now, order.id]
    );

    if (nextStatus === 'paid') {
      await commitReservation(tx, order.id);
    } else if (nextStatus === 'declined' && isExpired(txRow.expires_at)) {
      await releaseReservation(tx, order.id, 'expired');
    }

    await tx.run(
      `INSERT INTO order_status_history (
        id, order_id, domain, from_status, to_status, actor_user_id, note, created_at
      ) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        order.id,
        txRow.status,
        nextStatus,
        audit.actorUserId,
        data.note ?? rejectionReason ?? `Payment ${data.decision}d`,
        now,
      ]
    );

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: nextStatus === 'paid' ? 'payment.verify_approved' : 'payment.verify_declined',
      resourceType: 'payment_transaction',
      resourceId: txRow.id,
      branchId: order.branch_id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: { status: txRow.status },
      after: {
        status: nextStatus,
        transactionReference: txRow.transaction_reference,
        rejectionReason,
      },
    });

    const recipient = order.user_id ?? order.guest_email ?? order.order_number;
    const templateKey = nextStatus === 'paid' ? 'payment_verified' : 'payment_declined';
    await enqueueNotification(tx, {
      dedupKey: `${templateKey}:${txRow.id}:${nextStatus}`,
      channel: 'in_app',
      recipient,
      templateKey,
      userId: order.user_id,
      orderId: order.id,
      titleEn:
        nextStatus === 'paid'
          ? `Payment Verified: ${order.order_number}`
          : `Payment Declined: ${order.order_number}`,
      titleAr:
        nextStatus === 'paid'
          ? `تم تأكيد الدفع: ${order.order_number}`
          : `تم رفض الدفع: ${order.order_number}`,
      bodyEn:
        nextStatus === 'paid'
          ? `Your payment for order ${order.order_number} has been verified.`
          : `Your payment for order ${order.order_number} was declined: ${rejectionReason ?? ''}`,
      bodyAr:
        nextStatus === 'paid'
          ? `تم تأكيد دفعتك للطلب رقم ${order.order_number}.`
          : `تم رفض دفعتك للطلب رقم ${order.order_number}: ${rejectionReason ?? ''}`,
      createInApp: Boolean(order.user_id),
      payload: {
        orderId: order.id,
        orderNumber: order.order_number,
        userId: order.user_id,
        paymentTransactionId: txRow.id,
        status: nextStatus,
        reason: rejectionReason,
      },
    });

    const updated = await tx.get<PaymentTransactionRow>(
      'SELECT * FROM payment_transactions WHERE id = ?',
      [txRow.id]
    );
    return { expired: false, transaction: mapPaymentTransaction(updated!) };
  });

  if (txOutcome.expired) {
    throw new AppError(410, ErrorCodes.PAYMENT_EXPIRED, txOutcome.message);
  }
  return txOutcome.transaction;
}

/**
 * Signed, idempotent Webhook Handler for external payment gateways.
 */
export async function processPaymentWebhook(
  db: DbClient,
  config: AppConfig,
  params: {
    providerCode: string;
    rawBody: Buffer | string;
    parsedBody: unknown;
    signatureHeader: string | undefined;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
): Promise<{ ok: true; duplicate: boolean; eventId: string; status: string }> {
  const methodRow = await db.get<PaymentMethodRow>(
    'SELECT * FROM payment_methods WHERE LOWER(code) = ?',
    [params.providerCode.trim().toLowerCase()]
  );
  if (!methodRow || methodRow.mode !== 'external_api') {
    throw new AppError(
      404,
      ErrorCodes.NOT_FOUND,
      `External webhook payment provider '${params.providerCode}' not found`
    );
  }
  const method = mapPaymentMethod(methodRow);
  const adapter = defaultPaymentRegistry.getAdapter(method.providerAdapter, method.mode);

  const signatureValid = adapter.verifyWebhookSignature!(
    {
      rawBody: params.rawBody,
      signatureHeader: params.signatureHeader,
      providerCode: method.code,
      methodConfig: method,
      nodeEnv: config.nodeEnv,
    }
  );

  if (!signatureValid) {
    const fallbackEventId = `invalid-sig-${crypto.randomUUID()}`;
    await db.run(
      `INSERT INTO payment_webhook_events (
        id, provider_code, provider_event_id, idempotency_key,
        signature_valid, payload_json, status, error_code, received_at
      ) VALUES (?, ?, ?, NULL, ?, ?, 'rejected', ?, ?)`,
      [
        crypto.randomUUID(),
        method.code,
        fallbackEventId,
        false,
        typeof params.rawBody === 'string' ? params.rawBody : params.rawBody.toString('utf8'),
        ErrorCodes.WEBHOOK_SIGNATURE_INVALID,
        nowIso(),
      ]
    );
    throw new AppError(
      401,
      ErrorCodes.WEBHOOK_SIGNATURE_INVALID,
      'Invalid webhook HMAC signature'
    );
  }

  const payload = adapter.parseWebhookPayload!(params.parsedBody);
  const rawPayloadStr =
    typeof params.rawBody === 'string' ? params.rawBody : params.rawBody.toString('utf8');

  const outcome = await db.transaction(async (tx): Promise<
    | { rejectedError: AppError }
    | { result: { ok: true; duplicate: boolean; eventId: string; status: string } }
  > => {
    const existingEvent = await tx.get<{ id: string; status: string }>(
      'SELECT id, status FROM payment_webhook_events WHERE provider_code = ? AND provider_event_id = ?',
      [method.code, payload.eventId]
    );
    if (existingEvent) {
      return {
        result: {
          ok: true as const,
          duplicate: true,
          eventId: payload.eventId,
          status: existingEvent.status,
        },
      };
    }

    let txRow: PaymentTransactionRow | undefined;
    if (payload.txId) {
      txRow = await tx.get<PaymentTransactionRow>(
        'SELECT * FROM payment_transactions WHERE id = ?',
        [payload.txId]
      );
    } else if (payload.orderId) {
      txRow = await tx.get<PaymentTransactionRow>(
        `SELECT * FROM payment_transactions
         WHERE order_id = ? AND provider_code = ? AND tx_type = 'charge'
         ORDER BY created_at DESC LIMIT 1`,
        [payload.orderId, method.code]
      );
    } else if (payload.orderNumber) {
      txRow = await tx.get<PaymentTransactionRow>(
        `SELECT pt.* FROM payment_transactions pt
         JOIN orders o ON o.id = pt.order_id
         WHERE o.order_number = ? AND pt.provider_code = ? AND pt.tx_type = 'charge'
         ORDER BY pt.created_at DESC LIMIT 1`,
        [payload.orderNumber, method.code]
      );
    }

    if (!txRow) {
      await tx.run(
        `INSERT INTO payment_webhook_events (
          id, provider_code, provider_event_id, idempotency_key,
          signature_valid, payload_json, status, error_code, received_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'rejected', ?, ?)`,
        [
          crypto.randomUUID(),
          method.code,
          payload.eventId,
          payload.idempotencyKey,
          true,
          rawPayloadStr,
          ErrorCodes.NOT_FOUND,
          nowIso(),
        ]
      );
      return {
        rejectedError: new AppError(404, ErrorCodes.NOT_FOUND, 'Target payment transaction not found'),
      };
    }

    if (txRow.status === 'expired' || isExpired(txRow.expires_at)) {
      await tx.run(
        `INSERT INTO payment_webhook_events (
          id, provider_code, provider_event_id, idempotency_key,
          signature_valid, payload_json, status, error_code, received_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'rejected', ?, ?)`,
        [
          crypto.randomUUID(),
          method.code,
          payload.eventId,
          payload.idempotencyKey,
          true,
          rawPayloadStr,
          ErrorCodes.PAYMENT_EXPIRED,
          nowIso(),
        ]
      );
      if (txRow.status !== 'expired') {
        const expNow = nowIso();
        await tx.run(
          "UPDATE payment_transactions SET status = 'expired', updated_at = ? WHERE id = ?",
          [expNow, txRow.id]
        );
        await tx.run(
          "UPDATE orders SET payment_status = 'expired', updated_at = ? WHERE id = ? AND payment_status = 'pending_gateway'",
          [expNow, txRow.order_id]
        );
        await releaseReservation(tx, txRow.order_id, 'expired');
      }
      return {
        rejectedError: new AppError(410, ErrorCodes.PAYMENT_EXPIRED, 'Payment transaction has expired'),
      };
    }

    if (payload.amountMinor !== Number(txRow.amount_minor)) {
      await tx.run(
        `INSERT INTO payment_webhook_events (
          id, provider_code, provider_event_id, idempotency_key,
          signature_valid, payload_json, status, error_code, received_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'rejected', ?, ?)`,
        [
          crypto.randomUUID(),
          method.code,
          payload.eventId,
          payload.idempotencyKey,
          true,
          rawPayloadStr,
          ErrorCodes.AMOUNT_MISMATCH,
          nowIso(),
        ]
      );
      return {
        rejectedError: new AppError(
          422,
          ErrorCodes.AMOUNT_MISMATCH,
          `Webhook amount (${payload.amountMinor}) does not match expected (${txRow.amount_minor})`
        ),
      };
    }

    if (payload.currency.toUpperCase() !== txRow.currency.toUpperCase()) {
      await tx.run(
        `INSERT INTO payment_webhook_events (
          id, provider_code, provider_event_id, idempotency_key,
          signature_valid, payload_json, status, error_code, received_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'rejected', ?, ?)`,
        [
          crypto.randomUUID(),
          method.code,
          payload.eventId,
          payload.idempotencyKey,
          true,
          rawPayloadStr,
          ErrorCodes.CURRENCY_MISMATCH,
          nowIso(),
        ]
      );
      return {
        rejectedError: new AppError(
          422,
          ErrorCodes.CURRENCY_MISMATCH,
          `Webhook currency (${payload.currency}) does not match expected (${txRow.currency})`
        ),
      };
    }

    const nextStatus: PaymentStatus =
      payload.status === 'failed' ? 'declined' : payload.status;

    assertTransition('payment', PAYMENT_TRANSITIONS, txRow.status, nextStatus);

    const now = nowIso();
    await tx.run(
      `UPDATE payment_transactions
       SET status = ?, transaction_reference = COALESCE(?, transaction_reference), updated_at = ?
       WHERE id = ?`,
      [nextStatus, payload.transactionReference, now, txRow.id]
    );
    await tx.run('UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?', [
      nextStatus,
      now,
      txRow.order_id,
    ]);

    if (nextStatus === 'paid') {
      await commitReservation(tx, txRow.order_id);
    }

    await tx.run(
      `INSERT INTO payment_webhook_events (
        id, provider_code, provider_event_id, idempotency_key,
        signature_valid, payload_json, status, error_code, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'processed', NULL, ?)`,
      [
        crypto.randomUUID(),
        method.code,
        payload.eventId,
        payload.idempotencyKey,
        true,
        rawPayloadStr,
        now,
      ]
    );

    await tx.run(
      `INSERT INTO order_status_history (
        id, order_id, domain, from_status, to_status, actor_user_id, note, created_at
      ) VALUES (?, ?, 'payment', ?, ?, NULL, ?, ?)`,
      [
        crypto.randomUUID(),
        txRow.order_id,
        txRow.status,
        nextStatus,
        `Webhook event ${payload.eventId} (${method.code})`,
        now,
      ]
    );

    await writeAuditLog(tx, {
      actorUserId: null,
      effectiveUserId: null,
      action: 'payment.webhook_processed',
      resourceType: 'payment_transaction',
      resourceId: txRow.id,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      before: { status: txRow.status },
      after: { status: nextStatus, eventId: payload.eventId, providerCode: method.code },
    });

    return {
      result: {
        ok: true as const,
        duplicate: false,
        eventId: payload.eventId,
        status: nextStatus,
      },
    };
  });

  if ('rejectedError' in outcome) {
    throw outcome.rejectedError;
  }
  return outcome.result;
}

/**
 * Exported Refund Contract for M4 Returns & Admin Refunds.
 * Enforces positive amountMinor, cumulative refund <= paid amount, writes refund tx + updates order.payment_status.
 */
export async function recordRefundForOrder(
  executor: DbExecutor,
  input: RecordRefundInput,
  audit?: AuditActorMeta
): Promise<{ refundTxId: string; newPaymentStatus: 'partially_refunded' | 'refunded' }> {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'Refund amountMinor must be a positive integer'
    );
  }
  if (!input.reason || !input.reason.trim()) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Refund reason is required');
  }

  return executor.transaction(async (tx) => {
    const order = await tx.get<{
      id: string;
      branch_id: string;
      payment_status: PaymentStatus;
      currency: string;
    }>('SELECT id, branch_id, payment_status, currency FROM orders WHERE id = ?', [
      input.orderId,
    ]);
    if (!order) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Order not found');
    }

    const parentTx = await tx.get<PaymentTransactionRow>(
      `SELECT * FROM payment_transactions
       WHERE order_id = ? AND tx_type IN ('charge', 'cod_collection') AND status = 'paid'
       ORDER BY created_at DESC LIMIT 1`,
      [input.orderId]
    );
    if (!parentTx) {
      throw new AppError(
        409,
        ErrorCodes.INVALID_STATE_TRANSITION,
        'No settled paid transaction found to refund for this order'
      );
    }

    const refundedSumRow = await tx.get<{ total_refunded: number | null }>(
      `SELECT COALESCE(SUM(amount_minor), 0) AS total_refunded
       FROM payment_transactions
       WHERE parent_transaction_id = ? AND tx_type = 'refund' AND status = 'paid'`,
      [parentTx.id]
    );
    const alreadyRefunded = Number(refundedSumRow?.total_refunded ?? 0);
    const parentAmount = Number(parentTx.amount_minor);

    if (alreadyRefunded + input.amountMinor > parentAmount) {
      throw new AppError(
        422,
        'OVER_REFUND',
        `Refund of ${input.amountMinor} exceeds remaining refundable balance (${parentAmount - alreadyRefunded})`,
        {
          parentAmountMinor: parentAmount,
          alreadyRefundedMinor: alreadyRefunded,
          requestedRefundMinor: input.amountMinor,
        }
      );
    }

    const totalAfterRefund = alreadyRefunded + input.amountMinor;
    const newPaymentStatus: 'partially_refunded' | 'refunded' =
      totalAfterRefund === parentAmount ? 'refunded' : 'partially_refunded';

    const refundTxId = crypto.randomUUID();
    const now = nowIso();

    await tx.run(
      `INSERT INTO payment_transactions (
        id, order_id, payment_method_id, parent_transaction_id, return_id,
        provider_code, tx_type, status, amount_minor, currency,
        transaction_reference, payer_account, payer_name,
        verified_by, verified_at, rejection_reason, expires_at,
        metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'refund', 'paid', ?, ?, NULL, NULL, NULL, ?, ?, NULL, NULL, ?, ?, ?)`,
      [
        refundTxId,
        order.id,
        parentTx.payment_method_id,
        parentTx.id,
        input.returnId ?? null,
        parentTx.provider_code,
        input.amountMinor,
        parentTx.currency,
        input.actorUserId,
        now,
        JSON.stringify({ reason: input.reason.trim() }),
        now,
        now,
      ]
    );

    await tx.run('UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?', [
      newPaymentStatus,
      now,
      order.id,
    ]);

    await tx.run(
      `INSERT INTO order_status_history (
        id, order_id, domain, from_status, to_status, actor_user_id, note, created_at
      ) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        order.id,
        order.payment_status,
        newPaymentStatus,
        input.actorUserId,
        `Refund ${input.amountMinor} ${parentTx.currency}: ${input.reason.trim()}`,
        now,
      ]
    );

    await writeAuditLog(tx, {
      actorUserId: audit?.actorUserId ?? input.actorUserId,
      effectiveUserId: audit?.effectiveUserId ?? input.actorUserId,
      impersonationId: audit?.impersonationId ?? null,
      action: 'payment.refund_recorded',
      resourceType: 'payment_transaction',
      resourceId: refundTxId,
      branchId: order.branch_id,
      ipAddress: audit?.ipAddress ?? null,
      userAgent: audit?.userAgent ?? null,
      before: { paymentStatus: order.payment_status, alreadyRefundedMinor: alreadyRefunded },
      after: {
        paymentStatus: newPaymentStatus,
        refundTxId,
        refundAmountMinor: input.amountMinor,
        returnId: input.returnId ?? null,
      },
    });

    return { refundTxId, newPaymentStatus };
  });
}

// ---------------- Admin Payments & Methods CRUD ----------------

export const paymentMethodCreateSchema = z.object({
  code: z.string().trim().min(2).max(48).regex(/^[a-z0-9_-]+$/i),
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  mode: z.enum(['cod', 'manual_transfer', 'external_api']),
  providerAdapter: z.string().trim().min(1).max(64),
  accountNumber: z.string().trim().max(160).nullable().optional(),
  accountHolderName: z.string().trim().max(160).nullable().optional(),
  qrImageFileId: z.string().trim().nullable().optional(),
  instructionsEn: z.string().trim().max(1000).nullable().optional(),
  instructionsAr: z.string().trim().max(1000).nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional().default({}),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).optional().default(10),
});

export const paymentMethodUpdateSchema = paymentMethodCreateSchema.partial();

export async function createPaymentMethod(
  db: DbClient,
  input: z.infer<typeof paymentMethodCreateSchema>,
  audit: AuditActorMeta
): Promise<PaymentMethodConfig> {
  const data = paymentMethodCreateSchema.parse(input);
  const code = data.code.toLowerCase();
  const dup = await db.get<{ id: string }>(
    'SELECT id FROM payment_methods WHERE LOWER(code) = ?',
    [code]
  );
  if (dup) {
    throw new AppError(409, ErrorCodes.CONFLICT, `Payment method code '${code}' already exists`);
  }

  const id = crypto.randomUUID();
  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO payment_methods (
        id, code, name_en, name_ar, mode, provider_adapter,
        account_number, account_holder_name, qr_image_file_id,
        instructions_en, instructions_ar, config_json, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        code,
        data.nameEn,
        data.nameAr,
        data.mode,
        data.providerAdapter,
        data.accountNumber ?? null,
        data.accountHolderName ?? null,
        data.qrImageFileId ?? null,
        data.instructionsEn ?? null,
        data.instructionsAr ?? null,
        JSON.stringify(data.config ?? {}),
        data.isActive,
        data.sortOrder,
      ]
    );
    const row = await tx.get<PaymentMethodRow>('SELECT * FROM payment_methods WHERE id = ?', [id]);
    const dto = mapPaymentMethod(row!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'payment_method.create',
      resourceType: 'payment_method',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updatePaymentMethod(
  db: DbClient,
  id: string,
  input: z.infer<typeof paymentMethodUpdateSchema>,
  audit: AuditActorMeta
): Promise<PaymentMethodConfig> {
  const data = paymentMethodUpdateSchema.parse(input);
  const existing = await db.get<PaymentMethodRow>(
    'SELECT * FROM payment_methods WHERE id = ?',
    [id]
  );
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Payment method not found');
  }
  const beforeDto = mapPaymentMethod(existing);

  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE payment_methods SET
        code = ?, name_en = ?, name_ar = ?, mode = ?, provider_adapter = ?,
        account_number = ?, account_holder_name = ?, qr_image_file_id = ?,
        instructions_en = ?, instructions_ar = ?, config_json = ?,
        is_active = ?, sort_order = ?
       WHERE id = ?`,
      [
        data.code ? data.code.toLowerCase() : existing.code,
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.mode ?? existing.mode,
        data.providerAdapter ?? existing.provider_adapter,
        data.accountNumber !== undefined ? data.accountNumber : existing.account_number,
        data.accountHolderName !== undefined
          ? data.accountHolderName
          : existing.account_holder_name,
        data.qrImageFileId !== undefined ? data.qrImageFileId : existing.qr_image_file_id,
        data.instructionsEn !== undefined ? data.instructionsEn : existing.instructions_en,
        data.instructionsAr !== undefined ? data.instructionsAr : existing.instructions_ar,
        data.config ? JSON.stringify(data.config) : existing.config_json,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        data.sortOrder ?? existing.sort_order,
        id,
      ]
    );
    const updated = await tx.get<PaymentMethodRow>('SELECT * FROM payment_methods WHERE id = ?', [id]);
    const afterDto = mapPaymentMethod(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'payment_method.update',
      resourceType: 'payment_method',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function listPendingPayments(
  db: DbExecutor,
  filters: { status?: string; branchId?: string; branchIds?: string[] | null } = {}
): Promise<
  Array<{
    transaction: PaymentTransactionDTO;
    orderNumber: string;
    branchId: string;
    customerName: string | null;
    paymentMethodNameEn: string;
    paymentMethodNameAr: string;
    receipts: PaymentReceiptDTO[];
  }>
> {
  const where: string[] = ["pt.tx_type != 'refund'"];
  const params: unknown[] = [];

  if (filters.status) {
    where.push('pt.status = ?');
    params.push(filters.status);
  } else {
    where.push("pt.status IN ('under_verification', 'awaiting_transfer', 'cod_collected')");
  }

  if (filters.branchId) {
    where.push('o.branch_id = ?');
    params.push(filters.branchId);
  } else if (filters.branchIds !== undefined && filters.branchIds !== null) {
    if (filters.branchIds.length === 0) return [];
    const ph = filters.branchIds.map(() => '?').join(', ');
    where.push(`o.branch_id IN (${ph})`);
    params.push(...filters.branchIds);
  }

  const rows = await db.query<
    PaymentTransactionRow & {
      order_number: string;
      branch_id: string;
      guest_name: string | null;
      user_full_name: string | null;
      pm_name_en: string;
      pm_name_ar: string;
    }
  >(
    `SELECT pt.*, o.order_number, o.branch_id, o.guest_name,
            u.full_name AS user_full_name,
            pm.name_en AS pm_name_en, pm.name_ar AS pm_name_ar
     FROM payment_transactions pt
     JOIN orders o ON o.id = pt.order_id
     JOIN payment_methods pm ON pm.id = pt.payment_method_id
     LEFT JOIN users u ON u.id = o.user_id
     WHERE ${where.join(' AND ')}
     ORDER BY pt.updated_at DESC`,
    params
  );

  const txIds = rows.map((r) => r.id);
  const receiptsByTx = new Map<string, PaymentReceiptDTO[]>();
  if (txIds.length > 0) {
    const placeholders = txIds.map(() => '?').join(', ');
    const receiptRows = await db.query<PaymentReceiptRow>(
      `SELECT * FROM payment_receipts WHERE payment_transaction_id IN (${placeholders}) ORDER BY created_at DESC`,
      txIds
    );
    for (const rr of receiptRows) {
      const list = receiptsByTx.get(rr.payment_transaction_id) ?? [];
      list.push(mapPaymentReceipt(rr));
      receiptsByTx.set(rr.payment_transaction_id, list);
    }
  }

  return rows.map((r) => ({
    transaction: mapPaymentTransaction(r),
    orderNumber: r.order_number,
    branchId: r.branch_id,
    customerName: r.user_full_name ?? r.guest_name ?? null,
    paymentMethodNameEn: r.pm_name_en,
    paymentMethodNameAr: r.pm_name_ar,
    receipts: receiptsByTx.get(r.id) ?? [],
  }));
}
