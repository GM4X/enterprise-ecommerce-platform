import type { NotificationChannel } from '@ecommerce/shared';

export interface NotificationDispatchPayload {
  jobId: string;
  channel: NotificationChannel;
  recipient: string;
  templateKey: string;
  payload: Record<string, unknown>;
  locale?: 'ar' | 'en';
}

export interface NotificationDeliveryResult {
  delivered: boolean;
  provider: string;
  externalMessageId?: string;
  renderedSubject?: string;
  renderedBody?: string;
  meta?: Record<string, unknown>;
  error?: string;
}

export interface NotificationChannelAdapter {
  readonly channel: NotificationChannel;
  send(input: NotificationDispatchPayload): Promise<NotificationDeliveryResult>;
}
