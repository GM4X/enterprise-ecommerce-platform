import crypto from 'node:crypto';
import type { NotificationChannel } from '@ecommerce/shared';
import type {
  NotificationChannelAdapter,
  NotificationDeliveryResult,
  NotificationDispatchPayload,
} from './types.js';

export function renderNotificationText(input: NotificationDispatchPayload): {
  subject: string;
  body: string;
} {
  const p = input.payload;
  const locale = input.locale ?? (p.locale === 'ar' ? 'ar' : 'en');
  const titleEn = typeof p.titleEn === 'string' ? p.titleEn : input.templateKey;
  const titleAr = typeof p.titleAr === 'string' ? p.titleAr : titleEn;
  const bodyEn =
    typeof p.bodyEn === 'string'
      ? p.bodyEn
      : typeof p.body === 'string'
        ? p.body
        : JSON.stringify(p);
  const bodyAr = typeof p.bodyAr === 'string' ? p.bodyAr : bodyEn;

  return {
    subject: locale === 'ar' ? titleAr : titleEn,
    body: locale === 'ar' ? bodyAr : bodyEn,
  };
}

export class LocalOutboxAdapter implements NotificationChannelAdapter {
  public readonly channel: NotificationChannel;

  constructor(channel: NotificationChannel = 'in_app') {
    this.channel = channel;
  }

  public async send(input: NotificationDispatchPayload): Promise<NotificationDeliveryResult> {
    if (!input.recipient || !input.recipient.trim()) {
      return {
        delivered: false,
        provider: 'local_outbox',
        error: 'Missing notification recipient',
      };
    }

    const { subject, body } = renderNotificationText(input);
    const externalMessageId = `outbox-${crypto.randomUUID()}`;

    return {
      delivered: true,
      provider: 'local_outbox',
      externalMessageId,
      renderedSubject: subject,
      renderedBody: body,
      meta: {
        mode: 'local_outbox',
        channel: input.channel,
        recipient: input.recipient,
        templateKey: input.templateKey,
        recordedAt: new Date().toISOString(),
        payload: input.payload,
      },
    };
  }
}
