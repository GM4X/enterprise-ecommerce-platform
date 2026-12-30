import crypto from 'node:crypto';
import type {
  NotificationChannelAdapter,
  NotificationDeliveryResult,
  NotificationDispatchPayload,
} from './types.js';
import { renderNotificationText } from './local-outbox-adapter.js';

export interface EmailWebhookConfig {
  webhookUrl?: string;
  webhookSecret?: string;
  fromAddress?: string;
}

export class EmailWebhookAdapter implements NotificationChannelAdapter {
  public readonly channel = 'email' as const;

  constructor(private readonly config: EmailWebhookConfig = {}) {}

  public async send(input: NotificationDispatchPayload): Promise<NotificationDeliveryResult> {
    if (!input.recipient || !input.recipient.includes('@')) {
      return {
        delivered: false,
        provider: 'email_webhook',
        error: 'Invalid or missing email recipient address',
      };
    }

    const { subject, body } = renderNotificationText(input);
    const emailPayload = {
      from: this.config.fromAddress ?? 'no-reply@enterprise-store.local',
      to: input.recipient.trim(),
      subject,
      text: body,
      templateKey: input.templateKey,
      data: input.payload,
    };

    if (this.config.webhookUrl) {
      const rawBody = JSON.stringify(emailPayload);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (this.config.webhookSecret) {
        headers['X-Webhook-Signature'] = crypto
          .createHmac('sha256', this.config.webhookSecret)
          .update(rawBody)
          .digest('hex');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(this.config.webhookUrl, {
          method: 'POST',
          headers,
          body: rawBody,
          signal: controller.signal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          return {
            delivered: false,
            provider: 'email_webhook',
            error: `Email webhook HTTP ${res.status}: ${text.slice(0, 300)}`,
          };
        }
        return {
          delivered: true,
          provider: 'email_webhook',
          externalMessageId: `email-${crypto.randomUUID()}`,
          renderedSubject: subject,
          renderedBody: body,
          meta: { emailPayload },
        };
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      delivered: true,
      provider: 'email_local_outbox',
      externalMessageId: `email-outbox-${crypto.randomUUID()}`,
      renderedSubject: subject,
      renderedBody: body,
      meta: {
        mode: 'local_outbox',
        emailPayload,
        recordedAt: new Date().toISOString(),
      },
    };
  }
}
