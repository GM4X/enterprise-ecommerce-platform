import { AppError, ErrorCodes, type PaymentMode } from '@ecommerce/shared';
import { CodPaymentAdapter } from './cod-adapter.js';
import { ManualTransferPaymentAdapter } from './manual-transfer-adapter.js';
import type { PaymentProviderAdapter } from './types.js';
import { WebhookGatewayPaymentAdapter } from './webhook-adapter.js';

export class PaymentAdapterRegistry {
  private readonly adapters = new Map<string, PaymentProviderAdapter>();

  constructor() {
    const cod = new CodPaymentAdapter();
    const manual = new ManualTransferPaymentAdapter();
    const webhook = new WebhookGatewayPaymentAdapter();

    this.register(cod);
    this.register(manual);
    this.register(webhook);
    // Aliases for configurable external webhook stubs
    this.adapters.set('stripe_webhook_stub', webhook);
    this.adapters.set('external_api', webhook);
  }

  public register(adapter: PaymentProviderAdapter): void {
    this.adapters.set(adapter.code, adapter);
  }

  public getAdapter(providerAdapter: string, mode?: PaymentMode): PaymentProviderAdapter {
    const direct = this.adapters.get(providerAdapter);
    if (direct) return direct;

    if (mode === 'cod') return this.adapters.get('cod')!;
    if (mode === 'manual_transfer') return this.adapters.get('manual_transfer')!;
    if (mode === 'external_api') return this.adapters.get('webhook_gateway')!;

    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      `No payment provider adapter registered for '${providerAdapter}'`
    );
  }
}

export const defaultPaymentRegistry = new PaymentAdapterRegistry();
