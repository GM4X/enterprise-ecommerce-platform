import { useCallback, useEffect, useState } from 'react';
import { Truck } from 'lucide-react';
import { apiFetch, type BranchDTO } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

interface AdminOrderRow {
  id: string;
  orderNumber?: string;
  order_number?: string;
  branchId?: string;
  branch_id?: string;
  orderStatus?: string;
  order_status?: string;
  paymentStatus?: string;
  payment_status?: string;
  deliveryStatus?: string;
  delivery_status?: string;
  fulfillmentType?: string;
  fulfillment_type?: string;
  totalMinor?: number;
  total_minor?: number;
  currency?: string;
  placedAt?: string;
  placed_at?: string;
  guestName?: string | null;
  guest_name?: string | null;
}

interface AdminCourierRow {
  id: string;
  userId?: string;
  user_id?: string;
  fullName?: string;
  full_name?: string;
  branchId?: string;
  branch_id?: string;
  vehicleType?: string;
  vehicle_type?: string;
  plateNumber?: string | null;
  plate_number?: string | null;
  isAvailable?: boolean | number;
  is_available?: boolean | number;
  activeOrderCount?: number;
  active_order_count?: number;
}

interface AdminReturnRow {
  id: string;
  orderId?: string;
  order_id?: string;
  orderNumber?: string;
  order_number?: string;
  status: string;
  reason: string;
  refundAmountMinor?: number;
  refund_amount_minor?: number;
}

const ORDER_STATUSES = [
  'pending_confirmation',
  'confirmed',
  'preparing',
  'ready_for_dispatch',
  'out_for_delivery',
  'delivered',
  'completed',
  'cancelled',
];

export function OrdersCouriersPanel({ branches }: { branches: BranchDTO[] }) {
  const { localize, formatPrice } = useI18n();
  const { hasPermission } = useAuth();
  const canReadOrders = hasPermission('orders:read');
  const canManageOrders = hasPermission('orders:manage');
  const canReadCouriers = hasPermission('couriers:read');
  const canAssignCouriers = hasPermission('couriers:assign');
  const canReadReturns = hasPermission('returns:read');
  const canApproveReturns = hasPermission('returns:approve');
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [couriers, setCouriers] = useState<AdminCourierRow[]>([]);
  const [returns, setReturns] = useState<AdminReturnRow[]>([]);
  const [branchFilter, setBranchFilter] = useState('');
  const [selectedCourierByOrder, setSelectedCourierByOrder] = useState<Record<string, string>>({});
  const [nextStatusByOrder, setNextStatusByOrder] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const qs = branchFilter ? `?branchId=${encodeURIComponent(branchFilter)}` : '';
      const [ordRes, courRes, retRes] = await Promise.all([
        canReadOrders
          ? apiFetch<{ orders?: AdminOrderRow[]; items?: AdminOrderRow[] }>(`/api/v1/admin/orders${qs}`)
          : Promise.resolve({ orders: [] as AdminOrderRow[], items: undefined }),
        canReadCouriers
          ? apiFetch<{ couriers?: AdminCourierRow[]; items?: AdminCourierRow[] }>(`/api/v1/admin/couriers${qs}`).catch(() => ({ couriers: [] as AdminCourierRow[], items: undefined }))
          : Promise.resolve({ couriers: [] as AdminCourierRow[], items: undefined }),
        canReadReturns
          ? apiFetch<{ returns?: AdminReturnRow[]; items?: AdminReturnRow[] }>('/api/v1/admin/returns').catch(() => ({ returns: [] as AdminReturnRow[], items: undefined }))
          : Promise.resolve({ returns: [] as AdminReturnRow[], items: undefined }),
      ]);
      setOrders(ordRes.orders ?? ordRes.items ?? []);
      setCouriers(courRes.couriers ?? courRes.items ?? []);
      setReturns(retRes.returns ?? retRes.items ?? []);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [branchFilter, canReadOrders, canReadCouriers, canReadReturns, localize]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTransitionStatus = async (orderId: string, toStatus: string) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/orders/${orderId}/status`, {
        method: 'POST',
        body: { status: toStatus, toStatus },
      });
      await load();
      setSuccess(localize('Order status updated.', 'تم تحديث حالة الطلب.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleAssignCourier = async (orderId: string) => {
    const courierId = selectedCourierByOrder[orderId] ?? couriers[0]?.id;
    if (!courierId) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/orders/${orderId}/assign-courier`, {
        method: 'POST',
        body: { courierId, courier_id: courierId },
      });
      await load();
      setSuccess(localize('Courier assigned to order.', 'تم تعيين المندوب للطلب.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleReturnDecision = async (returnId: string, decision: 'approved' | 'rejected' | 'refunded') => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/returns/${returnId}/decide`, {
        method: 'POST',
        body: {
          toStatus: decision,
          decision:
            decision === 'approved'
              ? 'approve'
              : decision === 'rejected'
                ? 'reject'
                : 'refund',
        },
      });
      await load();
      setSuccess(localize('Return decision recorded.', 'تم تسجيل قرار المرتجع.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      <PanelCard
        title={localize('Orders & Courier Assignment', 'إدارة الطلبات وتعيين المناديب')}
        actions={
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-lg border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <option value="">{localize('All Authorized Branches', 'جميع الفروع')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {localize(b.nameEn, b.nameAr)}
              </option>
            ))}
          </select>
        }
      >
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading orders...', 'جارٍ تحميل الطلبات...')}</p>
        ) : orders.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
            {localize('No orders found for the current filter.', 'لا توجد طلبات مطابقة للتصفية الحالية.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}>
                  <th className="py-2 pe-3">{localize('Order #', 'رقم الطلب')}</th>
                  <th className="py-2 px-2">{localize('Order / Payment / Delivery', 'الحالات')}</th>
                  <th className="py-2 px-2">{localize('Total', 'الإجمالي')}</th>
                  {canManageOrders && <th className="py-2 px-2">{localize('Transition Status', 'تغيير الحالة')}</th>}
                  {canAssignCouriers && <th className="py-2 ps-2">{localize('Assign Courier', 'تعيين مندوب')}</th>}
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const orderNum = o.orderNumber ?? o.order_number ?? o.id;
                  const ordStatus = o.orderStatus ?? o.order_status ?? '';
                  const payStatus = o.paymentStatus ?? o.payment_status ?? '';
                  const delStatus = o.deliveryStatus ?? o.delivery_status ?? '';
                  const total = Number(o.totalMinor ?? o.total_minor ?? 0);
                  const chosenStatus = nextStatusByOrder[o.id] ?? ordStatus;
                  const chosenCourier = selectedCourierByOrder[o.id] ?? couriers[0]?.id ?? '';

                  return (
                    <tr key={o.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                      <td className="py-2.5 pe-3 font-mono font-semibold">{orderNum}</td>
                      <td className="py-2.5 px-2 text-xs">
                        <div>{ordStatus}</div>
                        <div style={{ color: 'var(--color-muted)' }}>
                          {payStatus} / {delStatus}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-semibold">{formatPrice(total, o.currency ?? 'USD')}</td>
                      {canManageOrders && (
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={chosenStatus}
                              onChange={(e) => setNextStatusByOrder({ ...nextStatusByOrder, [o.id]: e.target.value })}
                              className="rounded border px-2 py-1 text-xs"
                              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                            >
                              {ORDER_STATUSES.map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => void handleTransitionStatus(o.id, chosenStatus)}
                              className="theme-btn border px-2.5 py-1 text-xs font-semibold"
                              style={{ borderColor: 'var(--color-border)' }}
                            >
                              {localize('Apply', 'تطبيق')}
                            </button>
                          </div>
                        </td>
                      )}
                      {canAssignCouriers && (
                        <td className="py-2.5 ps-2">
                          {couriers.length > 0 ? (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={chosenCourier}
                                onChange={(e) => setSelectedCourierByOrder({ ...selectedCourierByOrder, [o.id]: e.target.value })}
                                className="rounded border px-2 py-1 text-xs"
                                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                              >
                                {couriers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.fullName ?? c.full_name ?? c.id} ({c.vehicleType ?? c.vehicle_type ?? ''})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleAssignCourier(o.id)}
                                className="theme-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white"
                                style={{ backgroundColor: 'var(--color-primary)' }}
                              >
                                <Truck className="h-3 w-3" />
                                {localize('Assign', 'تعيين')}
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs" style={{ color: 'var(--color-muted)' }}>—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      {returns.length > 0 && (
        <PanelCard title={localize('Return Requests', 'طلبات الاسترجاع')}>
          <div className="space-y-2">
            {returns.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm" style={{ borderColor: 'var(--color-border)' }}>
                <div>
                  <div className="font-semibold">
                    {r.orderNumber ?? r.order_number ?? r.orderId ?? r.order_id} — <span className="font-mono text-xs">{r.status}</span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--color-muted)' }}>{r.reason}</div>
                </div>
                {canApproveReturns && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleReturnDecision(r.id, 'approved')}
                      className="theme-btn bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      {localize('Approve', 'موافقة')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReturnDecision(r.id, 'rejected')}
                      className="theme-btn bg-red-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      {localize('Reject', 'رفض')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </PanelCard>
      )}
    </div>
  );
}
