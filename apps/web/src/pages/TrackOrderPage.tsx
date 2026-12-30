import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CreditCard,
  FileText,
  MessageSquare,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Truck,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiFetch, ApiClientError } from '../lib/api';
import { ReceiptUploader } from '../components/checkout/ReceiptUploader';
import { OrderTimeline } from '../components/orders/OrderTimeline';
import { ReturnRequestModal } from '../components/orders/ReturnRequestModal';

interface TrackedPaymentItem {
  id: string;
  paymentMethodId: string;
  providerCode: string;
  methodNameEn: string;
  methodNameAr: string;
  methodMode: 'cod' | 'manual_transfer' | 'external_api' | string;
  txType: 'charge' | 'cod_collection' | 'refund' | string;
  status: string;
  amountMinor: number;
  currency: string;
  transactionReference: string | null;
  rejectionReason: string | null;
  expiresAt: string | null;
  createdAt: string;
  receipts: Array<{
    id: string;
    uploadedFileId: string;
    originalFilename: string;
    mimeType: string;
    createdAt: string;
  }>;
}

interface TrackedOrderData {
  accessType?: 'staff' | 'owner' | 'guest' | 'courier';
  order: {
    id: string;
    orderNumber: string;
    orderStatus: string;
    paymentStatus: string;
    deliveryStatus: string;
    fulfillmentType: string;
    currency: string;
    subtotalMinor: number;
    discountMinor: number;
    deliveryFeeMinor: number;
    taxMinor: number;
    loyaltyDiscountMinor: number;
    totalMinor: number;
    placedAt: string;
  };
  branch?: {
    id: string;
    code: string;
    nameEn: string;
    nameAr: string;
    addressEn: string;
    addressAr: string;
    phone: string | null;
  } | null;
  items: Array<{
    id: string;
    sku: string;
    titleEn: string;
    titleAr: string;
    qty: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }>;
  timeline: Array<{
    id: string;
    domain: 'order' | 'payment' | 'delivery' | 'return' | string;
    fromStatus: string | null;
    toStatus: string;
    actorUserId?: string | null;
    note: string | null;
    createdAt: string;
  }>;
  payments: TrackedPaymentItem[];
  delivery: {
    assignmentId: string;
    courierId: string;
    status: string;
    courierName: string;
    vehicleType: string;
    plateNumber: string | null;
    assignedAt: string;
    acceptDeadlineAt: string;
    respondedAt: string | null;
    pickedUpAt: string | null;
    deliveredAt: string | null;
    failureReason: string | null;
    podType?: string;
    podFileId?: string | null;
    codCollectedMinor?: number | null;
    latestLocation?: {
      latitude: number;
      longitude: number;
      accuracyMeters: number | null;
      recordedAt: string;
    } | null;
  } | null;
  returns?: Array<{
    id: string;
    status: string;
    reason: string;
    refundAmountMinor: number;
    createdAt: string;
  }>;
}

interface OrderMessageItem {
  id: string;
  senderType: string;
  body: string;
  createdAt: string;
}

export function TrackOrderPage() {
  const { localize, formatPrice } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();

  const [orderNumber, setOrderNumber] = useState(searchParams.get('order') ?? '');
  const [trackingToken, setTrackingToken] = useState(searchParams.get('token') ?? '');
  const [data, setData] = useState<TrackedOrderData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [messages, setMessages] = useState<OrderMessageItem[]>([]);
  const [msgText, setMsgText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);

  const fetchOrder = useCallback(
    async (ordNum: string, tok: string) => {
      const cleanOrder = ordNum.trim();
      const cleanToken = tok.trim();
      if (!cleanOrder) return;
      setLoading(true);
      setError(null);
      try {
        const qs = cleanToken ? `?token=${encodeURIComponent(cleanToken)}` : '';
        const res = await apiFetch<TrackedOrderData>(
          `/api/v1/orders/${encodeURIComponent(cleanOrder)}/track${qs}`,
          {
            orderNumber: cleanOrder,
            trackingToken: cleanToken || undefined,
          }
        );
        setData(res);

        // Fetch order-linked messages (M4 endpoint; ignore 404 gracefully if M4 isn't mounted)
        const msgRes = await apiFetch<{ messages: OrderMessageItem[] }>(
          `/api/v1/orders/${encodeURIComponent(cleanOrder)}/messages${qs}`,
          {
            orderNumber: cleanOrder,
            trackingToken: cleanToken || undefined,
          }
        ).catch(() => null);
        if (msgRes) {
          setMessages(msgRes.messages ?? []);
        }
      } catch (err) {
        setData(null);
        setError(
          err instanceof ApiClientError
            ? err.message
            : localize('Order not found or invalid tracking token.', 'لم يتم العثور على الطلب أو رمز التتبع غير صحيح.')
        );
      } finally {
        setLoading(false);
      }
    },
    [localize]
  );

  useEffect(() => {
    const o = searchParams.get('order');
    const t = searchParams.get('token') ?? '';
    if (o) {
      setOrderNumber(o);
      setTrackingToken(t);
      void fetchOrder(o, t);
    }
  }, [searchParams, fetchOrder]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderNumber.trim()) return;
    const next = new URLSearchParams();
    next.set('order', orderNumber.trim());
    if (trackingToken.trim()) next.set('token', trackingToken.trim());
    setSearchParams(next);
    void fetchOrder(orderNumber.trim(), trackingToken.trim());
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !msgText.trim()) return;
    setSendingMsg(true);
    try {
      const qs = trackingToken.trim()
        ? `?token=${encodeURIComponent(trackingToken.trim())}`
        : '';
      const res = await apiFetch<{ message: OrderMessageItem }>(
        `/api/v1/orders/${encodeURIComponent(data.order.orderNumber)}/messages${qs}`,
        {
          method: 'POST',
          orderNumber: data.order.orderNumber,
          trackingToken: trackingToken.trim() || undefined,
          body: { body: msgText.trim() },
        }
      );
      setMessages((prev) => [...prev, res.message]);
      setMsgText('');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Unable to send message.', 'تعذر إرسال الرسالة.')
      );
    } finally {
      setSendingMsg(false);
    }
  };

  const activePaymentTx =
    (data?.payments ?? []).find((t) => t.txType !== 'refund') ??
    (data?.payments ?? [])[0] ??
    null;

  const handleRetryPayment = async (txId: string) => {
    if (!data) return;
    setRetrying(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/payments/${encodeURIComponent(txId)}/retry`, {
        method: 'POST',
        orderNumber: data.order.orderNumber,
        trackingToken: trackingToken.trim() || undefined,
        body: {
          orderNumber: data.order.orderNumber,
          trackingToken: trackingToken.trim() || undefined,
        },
      });
      await fetchOrder(data.order.orderNumber, trackingToken);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Could not retry payment.', 'تعذر إعادة محاولة الدفع.')
      );
    } finally {
      setRetrying(false);
    }
  };

  const tokenQuery = trackingToken.trim()
    ? `?token=${encodeURIComponent(trackingToken.trim())}`
    : '';

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <h1 className="text-2xl font-extrabold">
        {localize('Track Your Order', 'تتبع طلبك')}
      </h1>

      {/* Lookup Form */}
      <form
        onSubmit={handleLookupSubmit}
        className="theme-card rounded-2xl border p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <label className="sm:col-span-2 space-y-1 text-xs">
          <span className="font-bold">{localize('Order Number *', 'رقم الطلب *')}</span>
          <input
            type="text"
            required
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value)}
            placeholder="ORD-2026-..."
            className="w-full rounded-lg border px-3 py-2 font-mono text-sm"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          />
        </label>

        <label className="sm:col-span-2 space-y-1 text-xs">
          <span className="font-bold">
            {localize('Tracking Token (for guests)', 'رمز التتبع (للزوار)')}
          </span>
          <input
            type="text"
            value={trackingToken}
            onChange={(e) => setTrackingToken(e.target.value)}
            placeholder={localize('Paste tracking token', 'أدخل رمز التتبع')}
            className="w-full rounded-lg border px-3 py-2 font-mono text-sm"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          />
        </label>

        <button
          type="submit"
          disabled={loading}
          className="theme-btn inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          <Search className="h-4 w-4" />
          <span>{loading ? localize('Searching...', 'جاري البحث...') : localize('Track', 'تتبع')}</span>
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* Separate Order, Payment, and Delivery Status Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div
              className="theme-card rounded-2xl border p-4 space-y-1"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--color-muted)' }}>
                <Package className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
                <span>{localize('Order Status', 'حالة الطلب')}</span>
              </div>
              <div data-testid="track-order-status" className="text-lg font-extrabold">
                {data.order.orderStatus}
              </div>
            </div>

            <div
              className="theme-card rounded-2xl border p-4 space-y-1"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--color-muted)' }}>
                <CreditCard className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
                <span>{localize('Payment Status', 'حالة الدفع')}</span>
              </div>
              <div data-testid="track-payment-status" className="text-lg font-extrabold">
                {data.order.paymentStatus}
              </div>
            </div>

            <div
              className="theme-card rounded-2xl border p-4 space-y-1"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--color-muted)' }}>
                <Truck className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
                <span>{localize('Delivery Status', 'حالة التوصيل')}</span>
              </div>
              <div data-testid="track-delivery-status" className="text-lg font-extrabold">
                {data.delivery?.status ?? data.order.deliveryStatus}
              </div>
              {data.delivery && (
                <div className="text-[11px]" style={{ color: 'var(--color-muted)' }}>
                  {data.delivery.courierName} ({data.delivery.vehicleType}
                  {data.delivery.plateNumber ? ` • ${data.delivery.plateNumber}` : ''})
                </div>
              )}
            </div>
          </div>

          {/* Guest / Customer Receipt Upload if awaiting_transfer */}
          {activePaymentTx && activePaymentTx.status === 'awaiting_transfer' && (
            <ReceiptUploader
              txId={activePaymentTx.id}
              orderNumber={data.order.orderNumber}
              trackingToken={trackingToken.trim() || undefined}
              onSubmitted={() => void fetchOrder(data.order.orderNumber, trackingToken)}
            />
          )}

          {/* Retry Payment if declined */}
          {activePaymentTx && activePaymentTx.status === 'declined' && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
              <div>
                <strong>{localize('Payment Declined:', 'تم رفض الدفع:')}</strong>{' '}
                {activePaymentTx.rejectionReason ??
                  localize('Please retry submitting your transfer.', 'يرجى إعادة محاولة التحويل.')}
              </div>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleRetryPayment(activePaymentTx.id)}
                className="theme-btn inline-flex items-center gap-1.5 bg-amber-700 px-4 py-2 font-bold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{localize('Retry Payment', 'إعادة المحاولة')}</span>
              </button>
            </div>
          )}

          {/* Documents, Invoice & Return Request Hooks (M4) */}
          <div className="flex flex-wrap gap-3">
            <a
              href={`/api/v1/orders/${encodeURIComponent(data.order.orderNumber)}/invoice.pdf${tokenQuery}`}
              target="_blank"
              rel="noreferrer"
              className="theme-btn inline-flex items-center gap-2 border px-4 py-2 text-xs font-bold"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
            >
              <FileText className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
              <span>{localize('Download Invoice (PDF)', 'تحميل الفاتورة (PDF)')}</span>
            </a>

            {(data.order.orderStatus === 'delivered' || data.order.orderStatus === 'completed') &&
              (data.items ?? []).length > 0 && (
                <button
                  type="button"
                  data-testid="request-return-btn"
                  onClick={() => setShowReturnModal(true)}
                  className="theme-btn inline-flex items-center gap-2 border px-4 py-2 text-xs font-bold"
                  style={{
                    borderColor: 'var(--color-primary)',
                    color: 'var(--color-primary)',
                    backgroundColor: 'var(--color-surface)',
                  }}
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{localize('Request Return', 'طلب استرجاع')}</span>
                </button>
              )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Items & Totals */}
            <div
              className="theme-card rounded-2xl border p-5 space-y-4"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <h2 className="text-base font-extrabold">
                {localize('Order Items & Totals', 'تفاصيل المنتجات والفاتورة')}
              </h2>
              <div className="space-y-2 text-xs">
                {(data.items ?? []).map((item) => (
                  <div key={item.id} className="flex justify-between gap-2">
                    <span>
                      {item.qty}× {localize(item.titleEn, item.titleAr)}
                    </span>
                    <span className="font-bold">
                      {formatPrice(item.lineTotalMinor, data.order.currency)}
                    </span>
                  </div>
                ))}
              </div>
              <div
                className="border-t pt-3 space-y-1 text-xs"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="flex justify-between">
                  <span style={{ color: 'var(--color-muted)' }}>{localize('Subtotal', 'المجموع الفرعي')}</span>
                  <span>{formatPrice(data.order.subtotalMinor, data.order.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--color-muted)' }}>{localize('Delivery Fee', 'رسوم التوصيل')}</span>
                  <span>{formatPrice(data.order.deliveryFeeMinor, data.order.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--color-muted)' }}>{localize('Tax', 'الضريبة')}</span>
                  <span>{formatPrice(data.order.taxMinor, data.order.currency)}</span>
                </div>
                <div className="flex justify-between font-extrabold text-sm pt-1">
                  <span>{localize('Total', 'الإجمالي')}</span>
                  <span style={{ color: 'var(--color-primary)' }}>
                    {formatPrice(data.order.totalMinor, data.order.currency)}
                  </span>
                </div>
              </div>
            </div>

            {/* Structured Multi-Domain Order Timeline (M4 Component) */}
            <OrderTimeline
              orderStatus={data.order.orderStatus}
              paymentStatus={data.order.paymentStatus}
              deliveryStatus={data.delivery?.status ?? data.order.deliveryStatus}
              timeline={(data.timeline ?? []).map((h) => ({
                id: h.id,
                domain: h.domain,
                fromStatus: h.fromStatus,
                toStatus: h.toStatus,
                actorUserId: h.actorUserId ?? null,
                note: h.note,
                createdAt: h.createdAt,
              }))}
            />
          </div>

          {/* Existing Returns Summary */}
          {(data.returns ?? []).length > 0 && (
            <div
              className="theme-card rounded-2xl border p-5 space-y-2 text-xs"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <h2 className="text-base font-extrabold">
                {localize('Return Requests', 'طلبات الاسترجاع')}
              </h2>
              {(data.returns ?? []).map((ret) => (
                <div
                  key={ret.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                >
                  <div>
                    <span className="font-bold uppercase">{ret.status}</span> — {ret.reason}
                  </div>
                  <span className="font-mono">
                    {formatPrice(ret.refundAmountMinor, data.order.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {showReturnModal && (
            <ReturnRequestModal
              orderNumber={data.order.orderNumber}
              trackingToken={trackingToken.trim() || undefined}
              items={data.items ?? []}
              onClose={() => setShowReturnModal(false)}
              onSubmitted={() => void fetchOrder(data.order.orderNumber, trackingToken)}
            />
          )}

          {/* Order-Linked Messaging Hook (M4) */}
          <div
            className="theme-card rounded-2xl border p-5 space-y-4"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <div className="flex items-center gap-2 text-base font-extrabold">
              <MessageSquare className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
              <span>{localize('Order Messages', 'رسائل الطلب')}</span>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
              {messages.length === 0 ? (
                <div style={{ color: 'var(--color-muted)' }}>
                  {localize('No messages yet for this order.', 'لا توجد رسائل لهذا الطلب بعد.')}
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border p-2.5"
                    style={{
                      backgroundColor: 'var(--color-bg)',
                      borderColor: 'var(--color-border)',
                    }}
                  >
                    <div className="flex justify-between font-bold mb-0.5">
                      <span className="uppercase">{m.senderType}</span>
                      <span style={{ color: 'var(--color-muted)' }}>
                        {new Date(m.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <p>{m.body}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={(e) => void handleSendMessage(e)} className="flex gap-2">
              <input
                type="text"
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder={localize('Write a message regarding your order...', 'اكتب رسالة بخصوص طلبك...')}
                className="flex-1 rounded-lg border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--color-bg)',
                  borderColor: 'var(--color-border)',
                }}
              />
              <button
                type="submit"
                disabled={sendingMsg || !msgText.trim()}
                className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{localize('Send', 'إرسال')}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
