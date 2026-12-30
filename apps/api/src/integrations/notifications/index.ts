import type { NotificationChannel } from '@ecommerce/shared';
import type { AppConfig } from '../../config/env.js';
import { EmailWebhookAdapter } from './email-webhook-adapter.js';
import { LocalOutboxAdapter } from './local-outbox-adapter.js';
import type { NotificationChannelAdapter } from './types.js';
import { WhatsAppBusinessAdapter } from './whatsapp-adapter.js';

export * from './types.js';
export * from './local-outbox-adapter.js';
export * from './whatsapp-adapter.js';
export * from './email-webhook-adapter.js';

export function createNotificationAdapters(
  config?: Partial<AppConfig>
): Record<NotificationChannel, NotificationChannelAdapter> {
  return {
    in_app: new LocalOutboxAdapter('in_app'),
    web_push: new LocalOutboxAdapter('web_push'),
    sms: new LocalOutboxAdapter('sms'),
    email: new EmailWebhookAdapter({
      webhookUrl: process.env.EMAIL_WEBHOOK_URL ?? '',
      webhookSecret: process.env.EMAIL_WEBHOOK_SECRET ?? '',
      fromAddress: process.env.EMAIL_FROM ?? 'no-reply@enterprise-store.local',
    }),
    whatsapp: new WhatsAppBusinessAdapter({
      apiUrl: config?.whatsappApiUrl ?? process.env.WHATSAPP_API_URL ?? '',
      apiToken: config?.whatsappApiToken ?? process.env.WHATSAPP_API_TOKEN ?? '',
    }),
  };
}
