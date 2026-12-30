import { CheckCircle2, Clock, CreditCard, Package, RotateCcw, Truck } from 'lucide-react';
import { useI18n } from '../../i18n';

export interface TimelineEntry {
  id: string;
  domain: string;
  fromStatus: string | null;
  toStatus: string;
  actorUserId: string | null;
  note: string | null;
  createdAt: string;
}

interface OrderTimelineProps {
  orderStatus: string;
  paymentStatus: string;
  deliveryStatus: string;
  timeline: TimelineEntry[];
}

function formatStatusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function OrderTimeline({
  orderStatus,
  paymentStatus,
  deliveryStatus,
  timeline,
}: OrderTimelineProps) {
  const { localize } = useI18n();

  const domainBadge = (domain: string) => {
    switch (domain) {
      case 'payment':
        return {
          icon: <CreditCard className="h-4 w-4 text-amber-600" />,
          label: localize('Payment', 'الدفع'),
          cls: 'bg-amber-50 text-amber-800 border-amber-200',
        };
      case 'delivery':
        return {
          icon: <Truck className="h-4 w-4 text-teal-600" />,
          label: localize('Delivery', 'التوصيل'),
          cls: 'bg-teal-50 text-teal-800 border-teal-200',
        };
      case 'return':
        return {
          icon: <RotateCcw className="h-4 w-4 text-rose-600" />,
          label: localize('Return', 'استرجاع'),
          cls: 'bg-rose-50 text-rose-800 border-rose-200',
        };
      default:
        return {
          icon: <Package className="h-4 w-4 text-indigo-600" />,
          label: localize('Order', 'الطلب'),
          cls: 'bg-indigo-50 text-indigo-800 border-indigo-200',
        };
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          className="theme-card rounded-xl border p-3 flex items-center gap-3"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <Package className="h-5 w-5 shrink-0" style={{ color: 'var(--color-primary)' }} />
          <div className="min-w-0">
            <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
              {localize('Order Status', 'حالة الطلب')}
            </div>
            <div className="font-semibold text-sm truncate">{formatStatusLabel(orderStatus)}</div>
          </div>
        </div>

        <div
          className="theme-card rounded-xl border p-3 flex items-center gap-3"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <CreditCard className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="min-w-0">
            <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
              {localize('Payment Status', 'حالة الدفع')}
            </div>
            <div className="font-semibold text-sm truncate">{formatStatusLabel(paymentStatus)}</div>
          </div>
        </div>

        <div
          className="theme-card rounded-xl border p-3 flex items-center gap-3"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <Truck className="h-5 w-5 shrink-0 text-teal-600" />
          <div className="min-w-0">
            <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
              {localize('Delivery Status', 'حالة التوصيل')}
            </div>
            <div className="font-semibold text-sm truncate">{formatStatusLabel(deliveryStatus)}</div>
          </div>
        </div>
      </div>

      <div
        className="theme-card rounded-xl border p-4 space-y-3"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Clock className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
          {localize('Order Activity Timeline', 'السجل الزمني للطلب')}
        </h3>

        {timeline.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
            {localize('No timeline events recorded yet.', 'لا توجد أحداث مسجلة بعد.')}
          </p>
        ) : (
          <ol className="space-y-3">
            {timeline.map((entry) => {
              const badge = domainBadge(entry.domain);
              return (
                <li
                  key={entry.id}
                  className="flex items-start gap-3 border-s-2 ps-3"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <CheckCircle2 className="h-4 w-4 mt-1 shrink-0 text-teal-600" />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${badge.cls}`}
                      >
                        {badge.icon}
                        {badge.label}
                      </span>
                      <span className="text-sm font-semibold">
                        {entry.fromStatus ? `${formatStatusLabel(entry.fromStatus)} → ` : ''}
                        {formatStatusLabel(entry.toStatus)}
                      </span>
                      <span className="text-xs ms-auto" style={{ color: 'var(--color-muted)' }}>
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {entry.note && (
                      <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                        {entry.note}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
