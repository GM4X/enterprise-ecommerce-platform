import crypto from 'node:crypto';
import type {
  NotificationChannelAdapter,
  NotificationDeliveryResult,
  NotificationDispatchPayload,
} from './types.js';
import { renderNotificationText } from './local-outbox-adapter.js';

export interface WhatsAppAdapterConfig {
  apiUrl?: string;
  apiToken?: string;
  defaultLanguageCode?: string;
}

export interface WhatsAppCloudApiPayload {
  messaging_product: 'whatsapp';
  recipient_type: 'individual';
  to: string;
  type: 'template' | 'text';
  template?: {
    name: string;
    language: { code: string };
    components: Array<{
      type: 'body';
      parameters: Array<{ type: 'text'; text: string }>;
    }>;
  };
  text?: {
    preview_url: boolean;
    body: string;
  };
}

export function buildWhatsAppCloudPayload(
  input: NotificationDispatchPayload,
  defaultLang = 'ar'
): WhatsAppCloudApiPayload {
  const to = input.recipient.replace(/[^\d+]/g, '');
  const templateName =
    typeof input.payload.whatsappTemplateName === 'string' &&
    input.payload.whatsappTemplateName.trim().length > 0
      ? input.payload.whatsappTemplateName.trim()
      : null;

  const { body } = renderNotificationText(input);
  const langCode =
    typeof input.payload.languageCode === 'string'
      ? input.payload.languageCode
      : input.locale ?? defaultLang;

  if (templateName) {
    const rawParams = Array.isArray(input.payload.whatsappParams)
      ? input.payload.whatsappParams
      : [
          typeof input.payload.orderNumber === 'string' ? input.payload.orderNumber : '',
          body,
        ].filter(Boolean);

    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: langCode },
        components:
          rawParams.length > 0
            ? [
                {
                  type: 'body',
                  parameters: rawParams.map((p) => ({
                    type: 'text',
                    text: String(p).slice(0, 1024),
                  })),
                },
              ]
            : [],
      },
    };
  }

  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'text',
    text: {
      preview_url: false,
      body: body.slice(0, 4096),
    },
  };
}

export class WhatsAppBusinessAdapter implements NotificationChannelAdapter {
  public readonly channel = 'whatsapp' as const;

  constructor(private readonly config: WhatsAppAdapterConfig = {}) {}

  public async send(input: NotificationDispatchPayload): Promise<NotificationDeliveryResult> {
    if (!input.recipient || !input.recipient.trim()) {
      return {
        delivered: false,
        provider: 'whatsapp_business',
        error: 'Missing WhatsApp recipient phone number',
      };
    }

    const { subject, body } = renderNotificationText(input);
    const cloudPayload = buildWhatsAppCloudPayload(
      input,
      this.config.defaultLanguageCode ?? 'ar'
    );

    if (this.config.apiUrl && this.config.apiToken) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(this.config.apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiToken}`,
          },
          body: JSON.stringify(cloudPayload),
          signal: controller.signal,
        });

        const resText = await res.text();
        if (!res.ok) {
          return {
            delivered: false,
            provider: 'whatsapp_cloud_api',
            error: `WhatsApp API HTTP ${res.status}: ${resText.slice(0, 300)}`,
            meta: { status: res.status, cloudPayload },
          };
        }

        let parsed: { messages?: Array<{ id?: string }> } = {};
        try {
          parsed = JSON.parse(resText) as { messages?: Array<{ id?: string }> };
        } catch {
          // ignore non-json
        }

        return {
          delivered: true,
          provider: 'whatsapp_cloud_api',
          externalMessageId: parsed.messages?.[0]?.id ?? `wa-${crypto.randomUUID()}`,
          renderedSubject: subject,
          renderedBody: body,
          meta: { cloudPayload, response: parsed },
        };
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      delivered: true,
      provider: 'whatsapp_local_outbox',
      externalMessageId: `wa-outbox-${crypto.randomUUID()}`,
      renderedSubject: subject,
      renderedBody: body,
      meta: {
        mode: 'local_outbox',
        cloudPayload,
        recordedAt: new Date().toISOString(),
      },
    };
  }
}
