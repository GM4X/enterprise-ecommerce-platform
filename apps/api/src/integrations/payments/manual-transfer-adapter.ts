import { AppError, ErrorCodes, addHoursIso } from '@ecommerce/shared';
import type {
  InitiatePaymentContext,
  InitiatePaymentResult,
  PaymentProviderAdapter,
  SubmitProofContext,
  SubmitProofResult,
  VerifyManualContext,
  VerifyManualResult,
} from './types.js';

export class ManualTransferPaymentAdapter implements PaymentProviderAdapter {
  public readonly code = 'manual_transfer';
  public readonly mode = 'manual_transfer' as const;

  public initiatePayment(ctx: InitiatePaymentContext): InitiatePaymentResult {
    const expiresAt = ctx.expiresAt ?? addHoursIso(24);
    const qrPayload =
      typeof ctx.paymentMethod.config?.qrPayload === 'string'
        ? ctx.paymentMethod.config.qrPayload
        : ctx.paymentMethod.accountNumber
          ? `${ctx.paymentMethod.code.toUpperCase()}|ACC:${ctx.paymentMethod.accountNumber}|NAME:${ctx.paymentMethod.accountHolderName ?? ''}`
          : null;

    return {
      txType: 'charge',
      initialStatus: 'awaiting_transfer',
      expiresAt,
      instructions: {
        mode: 'manual_transfer',
        providerCode: ctx.paymentMethod.code,
        accountNumber: ctx.paymentMethod.accountNumber,
        accountHolderName: ctx.paymentMethod.accountHolderName,
        qrImageFileId: ctx.paymentMethod.qrImageFileId,
        qrPayload,
        instructionsEn: ctx.paymentMethod.instructionsEn,
        instructionsAr: ctx.paymentMethod.instructionsAr,
        requiresReceiptUpload: true,
        expiresAt,
      },
      metadata: {
        platformCode: ctx.paymentMethod.code,
        accountNumber: ctx.paymentMethod.accountNumber,
        accountHolderName: ctx.paymentMethod.accountHolderName,
      },
    };
  }

  public submitCustomerProof(ctx: SubmitProofContext): SubmitProofResult {
    const ref = ctx.transactionReference.trim();
    const payerAccount = ctx.payerAccount.trim();
    const payerName = ctx.payerName.trim();

    if (!ref) {
      throw new AppError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'Transaction reference is required for manual payment proof'
      );
    }
    if (!payerAccount || !payerName) {
      throw new AppError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'Payer account and payer name are required'
      );
    }

    // Invariant: Customer receipt upload NEVER settles payment as 'paid'
    return {
      nextStatus: 'under_verification',
      transactionReference: ref,
      payerAccount,
      payerName,
    };
  }

  public verifyManualPayment(ctx: VerifyManualContext): VerifyManualResult {
    if (ctx.expectedReference !== undefined && ctx.expectedReference.trim().length > 0) {
      const actual = (ctx.actualReference ?? '').trim();
      if (actual !== ctx.expectedReference.trim()) {
        throw new AppError(
          422,
          'REFERENCE_MISMATCH',
          'Transaction reference does not match expected reference',
          {
            expectedReference: ctx.expectedReference.trim(),
            actualReference: actual || null,
          }
        );
      }
    }

    if (ctx.decision === 'approve') {
      return {
        nextStatus: 'paid',
        rejectionReason: null,
      };
    }

    return {
      nextStatus: 'declined',
      rejectionReason: ctx.reason?.trim() || ctx.note?.trim() || 'Transfer verification declined by staff',
    };
  }
}
