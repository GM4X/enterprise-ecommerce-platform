import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare, RefreshCw, Send } from 'lucide-react';
import { useI18n } from '../../i18n';
import { ApiClientError, apiFetch } from '../../lib/api';

export interface OrderMessageDTO {
  id: string;
  orderId: string;
  senderType: 'customer' | 'guest' | 'courier' | 'staff' | 'system';
  senderUserId: string | null;
  senderName: string | null;
  channel: 'in_app' | 'whatsapp';
  body: string;
  whatsappTemplateName: string | null;
  createdAt: string;
}

interface OrderMessagingPanelProps {
  orderNumber: string;
  trackingToken?: string;
  allowWhatsappTemplate?: boolean;
}

const WHATSAPP_TEMPLATES = [
  { value: '', labelEn: 'In-App Message Only', labelAr: 'رسالة داخل التطبيق فقط' },
  { value: 'order_update', labelEn: 'WhatsApp: Order Update', labelAr: 'واتساب: تحديث الطلب' },
  {
    value: 'courier_arriving',
    labelEn: 'WhatsApp: Courier Arriving',
    labelAr: 'واتساب: المندوب في الطريق',
  },
  {
    value: 'payment_reminder',
    labelEn: 'WhatsApp: Payment Reminder',
    labelAr: 'واتساب: تذكير بالدفع',
  },
];

export function OrderMessagingPanel({
  orderNumber,
  trackingToken,
  allowWhatsappTemplate = true,
}: OrderMessagingPanelProps) {
  const { localize } = useI18n();
  const [messages, setMessages] = useState<OrderMessageDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [templateName, setTemplateName] = useState('');

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : '';
      const res = await apiFetch<{ messages: OrderMessageDTO[] }>(
        `/api/v1/orders/${encodeURIComponent(orderNumber)}/messages${qs}`,
        { trackingToken }
      );
      setMessages(res.messages);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Unable to load order messages', 'تعذر تحميل رسائل الطلب')
      );
    } finally {
      setLoading(false);
    }
  }, [orderNumber, trackingToken, localize]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    setError(null);
    try {
      const qs = trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : '';
      const payload: Record<string, unknown> = {
        body: body.trim(),
        channel: templateName ? 'whatsapp' : 'in_app',
      };
      if (templateName) {
        payload.whatsapp_template_name = templateName;
      }

      const res = await apiFetch<{ message: OrderMessageDTO }>(
        `/api/v1/orders/${encodeURIComponent(orderNumber)}/messages${qs}`,
        {
          method: 'POST',
          trackingToken,
          body: payload,
        }
      );
      setMessages((prev) => [...prev, res.message]);
      setBody('');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Failed to send message', 'فشل إرسال الرسالة')
      );
    } finally {
      setSending(false);
    }
  };

  const senderLabel = (type: OrderMessageDTO['senderType']) => {
    switch (type) {
      case 'courier':
        return localize('Courier', 'المندوب');
      case 'staff':
        return localize('Support / Staff', 'فريق الدعم');
      case 'guest':
        return localize('Guest Customer', 'عميل زائر');
      case 'system':
        return localize('System', 'النظام');
      default:
        return localize('Customer', 'العميل');
    }
  };

  return (
    <div
      className="theme-card rounded-xl border p-4 space-y-3"
      style={{ borderColor: 'var(--color-border)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <MessageSquare className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
          {localize('Order Messaging', 'مراسلات الطلب')} ({orderNumber})
        </h3>
        <button
          type="button"
          onClick={() => void loadMessages()}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border px-2.5 text-xs font-medium hover:opacity-80"
          style={{ borderColor: 'var(--color-border)' }}
          aria-label={localize('Refresh messages', 'تحديث الرسائل')}
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      <div
        className="max-h-72 overflow-y-auto space-y-2.5 rounded-lg border p-3"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
      >
        {loading ? (
          <p className="text-xs text-center py-4" style={{ color: 'var(--color-muted)' }}>
            {localize('Loading messages...', 'جاري تحميل الرسائل...')}
          </p>
        ) : messages.length === 0 ? (
          <p className="text-xs text-center py-4" style={{ color: 'var(--color-muted)' }}>
            {localize('No messages yet. Start the conversation below.', 'لا توجد رسائل بعد. ابدأ المحادثة أدناه.')}
          </p>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-lg border p-2.5 text-sm space-y-1"
              style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-surface)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  {m.senderName ? `${m.senderName} (${senderLabel(m.senderType)})` : senderLabel(m.senderType)}
                </span>
                <div className="flex items-center gap-1.5">
                  {m.channel === 'whatsapp' && (
                    <span className="rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-[11px] font-medium">
                      WhatsApp{m.whatsappTemplateName ? `: ${m.whatsappTemplateName}` : ''}
                    </span>
                  )}
                  <span style={{ color: 'var(--color-muted)' }}>
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
              <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSend} className="space-y-2">
        {allowWhatsappTemplate && (
          <select
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            className="w-full min-h-[44px] rounded-lg border px-3 text-sm"
            style={{
              borderColor: 'var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text)',
            }}
          >
            {WHATSAPP_TEMPLATES.map((tpl) => (
              <option key={tpl.value} value={tpl.value}>
                {localize(tpl.labelEn, tpl.labelAr)}
              </option>
            ))}
          </select>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={localize('Type a message...', 'اكتب رسالة...')}
            className="flex-1 min-h-[44px] rounded-lg border px-3 text-sm"
            style={{
              borderColor: 'var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text)',
            }}
          />
          <button
            type="submit"
            disabled={sending || !body.trim()}
            className="theme-btn min-h-[44px] min-w-[44px] px-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <Send className="h-4 w-4" />
            <span>{localize('Send', 'إرسال')}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
