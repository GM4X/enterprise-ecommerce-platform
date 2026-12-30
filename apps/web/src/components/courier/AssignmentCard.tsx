import {
  AlertTriangle,
  Check,
  MapPin,
  MessageSquare,
  Navigation,
  Package,
  Phone,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';

export interface CourierAssignmentDTO {
  id: string;
  orderId: string;
  orderNumber: string;
  courierId: string;
  status: string;
  orderStatus: string;
  paymentStatus: string;
  paymentMode: string | null;
  deliveryStatus: string;
  currency: string;
  totalMinor: number;
  codDueMinor: number;
  customerName: string | null;
  customerPhone: string | null;
  branchNameEn: string;
  branchNameAr: string;
  shippingAddress: Record<string, unknown>;
  assignedAt: string;
  acceptDeadlineAt: string;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  failureReason: string | null;
  codCollectedMinor: number | null;
  podType: string;
  items: Array<{
    id: string;
    sku: string;
    titleEn: string;
    titleAr: string;
    qty: number;
  }>;
}

interface AssignmentCardProps {
  assignment: CourierAssignmentDTO;
  busy: boolean;
  onAccept: (id: string) => void;
  onOpenReject: (assignment: CourierAssignmentDTO) => void;
  onAdvanceStatus: (id: string, nextStatus: 'picked_up' | 'in_transit' | 'arrived') => void;
  onMarkFailed: (id: string) => void;
  onOpenPod: (assignment: CourierAssignmentDTO) => void;
  onOpenChat: (orderNumber: string) => void;
}

export function AssignmentCard({
  assignment,
  busy,
  onAccept,
  onOpenReject,
  onAdvanceStatus,
  onMarkFailed,
  onOpenPod,
  onOpenChat,
}: AssignmentCardProps) {
  const { localize, formatPrice } = useI18n();
  const addr = assignment.shippingAddress;
  const addressParts = [addr.governorate, addr.district, addr.area, addr.street, addr.building]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' · ');

  const statusColor = (status: string) => {
    switch (status) {
      case 'assigned':
        return 'bg-amber-100 text-amber-900 border-amber-200';
      case 'accepted':
      case 'picked_up':
      case 'in_transit':
      case 'arrived':
        return 'bg-teal-100 text-teal-900 border-teal-200';
      case 'delivered':
        return 'bg-emerald-100 text-emerald-900 border-emerald-200';
      default:
        return 'bg-rose-100 text-rose-900 border-rose-200';
    }
  };

  const nextAction = (() => {
    switch (assignment.status) {
      case 'accepted':
        return {
          status: 'picked_up' as const,
          labelEn: 'Mark Picked Up',
          labelAr: 'تم الاستلام من الفرع',
        };
      case 'picked_up':
        return {
          status: 'in_transit' as const,
          labelEn: 'Start Transit',
          labelAr: 'في الطريق للعميل',
        };
      case 'in_transit':
        return {
          status: 'arrived' as const,
          labelEn: 'Mark Arrived',
          labelAr: 'وصلت للموقع',
        };
      default:
        return null;
    }
  })();

  const canDeliver = ['accepted', 'picked_up', 'in_transit', 'arrived'].includes(
    assignment.status
  );

  return (
    <article
      className="theme-card rounded-2xl border p-4 space-y-3"
      style={{ borderColor: 'var(--color-border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-base font-bold">{assignment.orderNumber}</div>
          <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
            {localize(assignment.branchNameEn, assignment.branchNameAr)}
          </div>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusColor(assignment.status)}`}>
          {assignment.status.replace(/_/g, ' ').toUpperCase()}
        </span>
      </div>

      {/* COD / Payment Highlight */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
      >
        <span>
          {localize('Total', 'الإجمالي')}:{' '}
          <strong>{formatPrice(assignment.totalMinor, assignment.currency)}</strong>
        </span>
        {assignment.codDueMinor > 0 ? (
          <span className="rounded bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
            {localize('COD Due', 'تحصيل نقدي')}: {formatPrice(assignment.codDueMinor, assignment.currency)}
          </span>
        ) : (
          <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900">
            {localize('Prepaid / Non-COD', 'مدفوع مسبقاً')}
          </span>
        )}
      </div>

      {/* Customer & Address */}
      <div className="space-y-1.5 text-sm">
        <div className="flex items-center gap-2">
          <Phone className="h-4 w-4 shrink-0" style={{ color: 'var(--color-primary)' }} />
          <span className="font-medium">{assignment.customerName ?? localize('Customer', 'عميل')}</span>
          {assignment.customerPhone && (
            <a
              href={`tel:${assignment.customerPhone}`}
              className="text-xs underline ms-auto min-h-[44px] inline-flex items-center"
              style={{ color: 'var(--color-primary)' }}
            >
              {assignment.customerPhone}
            </a>
          )}
        </div>
        <div className="flex items-start gap-2 text-xs" style={{ color: 'var(--color-muted)' }}>
          <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{addressParts || localize('Address on order', 'العنوان مسجل بالطلب')}</span>
        </div>
      </div>

      {/* Items summary */}
      <div className="rounded-xl border p-2.5 space-y-1 text-xs" style={{ borderColor: 'var(--color-border)' }}>
        <div className="font-semibold flex items-center gap-1.5">
          <Package className="h-3.5 w-3.5" />
          {localize('Items', 'الأصناف')} ({assignment.items.length})
        </div>
        {assignment.items.map((it) => (
          <div key={it.id} className="flex justify-between gap-2">
            <span className="truncate">{localize(it.titleEn, it.titleAr)}</span>
            <span className="font-semibold shrink-0">×{it.qty}</span>
          </div>
        ))}
      </div>

      {/* Action Buttons (>= 44px tap targets) */}
      {assignment.status === 'assigned' && (
        <div className="space-y-2 pt-1">
          <div className="text-xs text-amber-700 font-medium">
            {localize('Accept before:', 'القبول قبل:')}{' '}
            {new Date(assignment.acceptDeadlineAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onAccept(assignment.id)}
              className="theme-btn min-h-[44px] inline-flex items-center justify-center gap-1.5 text-sm font-bold text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Check className="h-4 w-4" />
              {localize('Accept', 'قبول')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpenReject(assignment)}
              className="min-h-[44px] rounded-lg border border-rose-300 bg-rose-50 inline-flex items-center justify-center gap-1.5 text-sm font-bold text-rose-700 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
              {localize('Reject', 'رفض')}
            </button>
          </div>
        </div>
      )}

      {canDeliver && (
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {nextAction && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onAdvanceStatus(assignment.id, nextAction.status)}
                className="min-h-[44px] rounded-xl border px-3 inline-flex items-center justify-center gap-1.5 text-sm font-semibold disabled:opacity-50"
                style={{ borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}
              >
                <Navigation className="h-4 w-4" />
                {localize(nextAction.labelEn, nextAction.labelAr)}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpenPod(assignment)}
              className="theme-btn min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-sm font-bold text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Check className="h-4 w-4" />
              {localize('Deliver (POD)', 'تسليم (POD)')}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenChat(assignment.orderNumber)}
              className="min-h-[44px] rounded-xl border px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <MessageSquare className="h-4 w-4" />
              {localize('Order Chat', 'مراسلة العميل')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onMarkFailed(assignment.id)}
              className="min-h-[44px] rounded-xl border border-rose-200 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-rose-700 disabled:opacity-50"
            >
              <AlertTriangle className="h-4 w-4" />
              {localize('Delivery Failed', 'تعذر التسليم')}
            </button>
          </div>
        </div>
      )}

      {!canDeliver && assignment.status !== 'assigned' && (
        <button
          type="button"
          onClick={() => onOpenChat(assignment.orderNumber)}
          className="w-full min-h-[44px] rounded-xl border px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <MessageSquare className="h-4 w-4" />
          {localize('View Messages', 'عرض المحادثة')}
        </button>
      )}
    </article>
  );
}
