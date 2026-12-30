import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, addMinutesIso } from '@ecommerce/shared';
import type {
  InitiatePaymentContext,
  InitiatePaymentResult,
  PaymentMethodConfig,
  PaymentProviderAdapter,
  WebhookPayloadNormalized,
} from './types.js';

const webhookBodySchema = z.object({
  eventId: z.string().trim().min(1).max(200).optional(),
  event_id: z.string().trim().min(1).max(200).optional(),
  idempotencyKey: z.string().trim().max(200).optional(),
  idempotency_key: z.string().trim().max(200).optional(),
  txId: z.string().trim().optional(),
  tx_id: z.string().trim().optional(),
  transactionId: z.string().trim().optional(),
  orderId: z.string().trim().optional(),
  order_id: z.string().trim().optional(),
  orderNumber: z.string().trim().optional(),
  order_number: z.string().trim().optional(),
  status: z.enum(['paid', 'succeeded', 'authorized', 'declined', 'failed']),
  amountMinor: z.number().int().nonnegative().optional(),
  amount_minor: z.number().int().nonnegative().optional(),
  currency: z.string().trim().min(3).max(8),
  transactionReference: z.string().trim().max(200).optional(),
  transaction_reference: z.string().trim().max(200).optional(),
});

export function resolveWebhookSecret(
  providerCode: string,
  methodConfig: PaymentMethodConfig,
  nodeEnv: 'development' | 'test' | 'production'
): string | null {
  const envSpecific = process.env[`PAYMENT_WEBHOOK_SECRET_${providerCode.toUpperCase()}`];
  if (envSpecific && envSpecific.length > 0) return envSpecific;

  const envGlobal = process.env.PAYMENT_WEBHOOK_SECRET;
  if (envGlobal && envGlobal.length > 0) return envGlobal;

  if (typeof methodConfig.config?.webhookSecret === 'string' && methodConfig.config.webhookSecret.length > 0) {
    return methodConfig.config.webhookSecret;
  }

  if (nodeEnv !== 'production') {
    return 'dev-payment-webhook-secret';
  }
  return null;
}

export function computeHmacSha256Hex(rawBody: Buffer | string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export class WebhookGatewayPaymentAdapter implements PaymentProviderAdapter {
  public readonly code = 'webhook_gateway';
  public readonly mode = 'external_api' as const;

  public initiatePayment(ctx: InitiatePaymentContext): InitiatePaymentResult {
    const expiresAt = ctx.expiresAt ?? addMinutesIso(30);
    return {
      txType: 'charge',
      initialStatus: 'pending_gateway',
      expiresAt,
      instructions: {
        mode: 'external_api',
        providerCode: ctx.paymentMethod.code,
        accountNumber: null,
        accountHolderName: null,
        qrImageFileId: null,
        qrPayload: null,
        instructionsEn:
          ctx.paymentMethod.instructionsEn ??
          'Complete payment via the online gateway; confirmation is processed via signed webhook.',
        instructionsAr:
          ctx.paymentMethod.instructionsAr ??
          'أكمل الدفع عبر البوابة الإلكترونية؛ يتم تأكيد الدفع تلقائياً عبر إشعار موثق.',
        requiresReceiptUpload: false,
        expiresAt,
      },
      metadata: {
        gatewayAdapter: ctx.paymentMethod.providerAdapter,
      },
    };
  }

  public verifyWebhookSignature(params: {
    rawBody: Buffer | string;
    signatureHeader: string | undefined;
    providerCode: string;
    methodConfig: PaymentMethodConfig;
    nodeEnv: 'development' | 'test' | 'production';
  }): boolean {
    if (!params.signatureHeader) return false;
    const secret = resolveWebhookSecret(params.providerCode, params.methodConfig, params.nodeEnv);
    if (!secret) return false;

    const cleaned = params.signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(cleaned)) return false;

    const expectedHex = computeHmacSha256Hex(params.rawBody, secret);
    const providedBuf = Buffer.from(cleaned, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (providedBuf.length !== expectedBuf.length) return false;

    return crypto.timingSafeEqual(providedBuf, expectedBuf);
  }

  public parseWebhookPayload(rawPayload: unknown): WebhookPayloadNormalized {
    const parsed = webhookBodySchema.parse(rawPayload);
    const eventId = parsed.eventId ?? parsed.event_id;
    const amountMinor = parsed.amountMinor ?? parsed.amount_minor;
    if (!eventId) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Webhook eventId / event_id is required');
    }
    if (amountMinor === undefined) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Webhook amountMinor / amount_minor is required');
    }

    const normalizedStatus =
      parsed.status === 'succeeded' ? 'paid' : parsed.status;

    return {
      eventId,
      idempotencyKey: parsed.idempotencyKey ?? parsed.idempotency_key ?? eventId,
      txId: parsed.txId ?? parsed.tx_id ?? parsed.transactionId ?? null,
      orderId: parsed.orderId ?? parsed.order_id ?? null,
      orderNumber: parsed.orderNumber ?? parsed.order_number ?? null,
      status: normalizedStatus,
      amountMinor,
      currency: parsed.currency.toUpperCase(),
      transactionReference: parsed.transactionReference ?? parsed.transaction_reference ?? null,
    };
  }
}
