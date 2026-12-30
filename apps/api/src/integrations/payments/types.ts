import type { PaymentMode, PaymentStatus } from '@ecommerce/shared';

export interface PaymentMethodConfig {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  mode: PaymentMode;
  providerAdapter: string;
  accountNumber: string | null;
  accountHolderName: string | null;
  qrImageFileId: string | null;
  instructionsEn: string | null;
  instructionsAr: string | null;
  config: Record<string, unknown>;
  isActive: boolean;
  sortOrder: number;
}

export interface PaymentInstructions {
  mode: PaymentMode;
  providerCode: string;
  accountNumber: string | null;
  accountHolderName: string | null;
  qrImageFileId: string | null;
  qrPayload: string | null;
  instructionsEn: string | null;
  instructionsAr: string | null;
  requiresReceiptUpload: boolean;
  expiresAt: string | null;
}

export interface InitiatePaymentContext {
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  paymentMethod: PaymentMethodConfig;
  expiresAt: string | null;
}

export interface InitiatePaymentResult {
  txType: 'charge' | 'cod_collection';
  initialStatus: PaymentStatus;
  expiresAt: string | null;
  instructions: PaymentInstructions;
  metadata?: Record<string, unknown>;
}

export interface SubmitProofContext {
  paymentMethod: PaymentMethodConfig;
  transactionReference: string;
  payerAccount: string;
  payerName: string;
}

export interface SubmitProofResult {
  nextStatus: PaymentStatus;
  transactionReference: string;
  payerAccount: string;
  payerName: string;
}

export interface VerifyManualContext {
  decision: 'approve' | 'decline';
  expectedReference?: string;
  actualReference: string | null;
  note?: string;
  reason?: string;
}

export interface VerifyManualResult {
  nextStatus: PaymentStatus;
  rejectionReason: string | null;
}

export interface WebhookPayloadNormalized {
  eventId: string;
  idempotencyKey: string | null;
  txId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  status: 'paid' | 'authorized' | 'declined' | 'failed';
  amountMinor: number;
  currency: string;
  transactionReference: string | null;
}

export interface PaymentProviderAdapter {
  readonly code: string;
  readonly mode: PaymentMode;
  initiatePayment(ctx: InitiatePaymentContext): InitiatePaymentResult;
  submitCustomerProof?(ctx: SubmitProofContext): SubmitProofResult;
  verifyManualPayment?(ctx: VerifyManualContext): VerifyManualResult;
  verifyWebhookSignature?(params: {
    rawBody: Buffer | string;
    signatureHeader: string | undefined;
    providerCode: string;
    methodConfig: PaymentMethodConfig;
    nodeEnv: 'development' | 'test' | 'production';
  }): boolean;
  parseWebhookPayload?(rawPayload: unknown): WebhookPayloadNormalized;
}
