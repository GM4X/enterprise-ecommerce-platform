import type {
  InitiatePaymentContext,
  InitiatePaymentResult,
  PaymentProviderAdapter,
} from './types.js';

export class CodPaymentAdapter implements PaymentProviderAdapter {
  public readonly code = 'cod';
  public readonly mode = 'cod' as const;

  public initiatePayment(ctx: InitiatePaymentContext): InitiatePaymentResult {
    return {
      txType: 'cod_collection',
      initialStatus: 'cod_pending',
      expiresAt: null,
      instructions: {
        mode: 'cod',
        providerCode: ctx.paymentMethod.code,
        accountNumber: null,
        accountHolderName: null,
        qrImageFileId: null,
        qrPayload: null,
        instructionsEn:
          ctx.paymentMethod.instructionsEn ??
          'Pay the courier in cash upon delivery of your order.',
        instructionsAr:
          ctx.paymentMethod.instructionsAr ??
          'ادفع المبلغ نقداً للمندوب عند استلام طلبك.',
        requiresReceiptUpload: false,
        expiresAt: null,
      },
      metadata: {
        settlementType: 'cash_on_delivery',
      },
    };
  }
}
