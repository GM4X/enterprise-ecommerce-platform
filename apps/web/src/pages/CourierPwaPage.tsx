import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  Download,
  LocateFixed,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { ApiClientError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AssignmentCard, type CourierAssignmentDTO } from '../components/courier/AssignmentCard';
import { PodModal } from '../components/courier/PodModal';
import { RejectReasonModal } from '../components/courier/RejectReasonModal';
import { OrderMessagingPanel } from '../components/orders/OrderMessagingPanel';

interface CourierProfileDTO {
  id: string;
  userId: string;
  branchId: string;
  vehicleType: string;
  plateNumber: string | null;
  isAvailable: boolean;
  locationSharingEnabled: boolean;
  activeOrderCount: number;
}

interface NotificationItemDTO {
  id: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  isRead: boolean;
  createdAt: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const ACTIVE_DELIVERY_STATUSES = ['accepted', 'picked_up', 'in_transit', 'arrived'];

export function CourierPwaPage() {
  const { localize, localePrefix } = useI18n();
  const { user, loading: authLoading, hasPermission } = useAuth();

  const [courier, setCourier] = useState<CourierProfileDTO | null>(null);
  const [assignments, setAssignments] = useState<CourierAssignmentDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationItemDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [activeTab, setActiveTab] = useState<'assignments' | 'chat' | 'notifications'>('assignments');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | 'completed'>('active');
  const [chatOrderNumber, setChatOrderNumber] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [rejectTarget, setRejectTarget] = useState<CourierAssignmentDTO | null>(null);
  const [podTarget, setPodTarget] = useState<CourierAssignmentDTO | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [swRegistered, setSwRegistered] = useState(false);
  const [gpsUpdating, setGpsUpdating] = useState(false);

  // Register Service Worker & listen for PWA installability
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => setSwRegistered(true))
        .catch(() => setSwRegistered(false));
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const canAccessCourier = Boolean(user && hasPermission('courier:self'));

  const loadData = useCallback(async () => {
    if (!canAccessCourier) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [assignRes, notifRes] = await Promise.all([
        apiFetch<{ courier: CourierProfileDTO; assignments: CourierAssignmentDTO[] }>(
          '/api/v1/courier/assignments'
        ),
        apiFetch<{ items: NotificationItemDTO[]; unreadCount: number }>('/api/v1/notifications'),
      ]);
      setCourier(assignRes.courier);
      setAssignments(assignRes.assignments);
      setNotifications(notifRes.items);
      setUnreadCount(notifRes.unreadCount);
      if (!chatOrderNumber && assignRes.assignments.length > 0) {
        setChatOrderNumber(assignRes.assignments[0]!.orderNumber);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Failed to load courier assignments', 'تعذر تحميل مهام المندوب')
      );
    } finally {
      setLoading(false);
    }
  }, [canAccessCourier, chatOrderNumber, localize]);

  useEffect(() => {
    if (!authLoading) {
      void loadData();
    }
  }, [authLoading, loadData]);

  const activeInProgressAssignments = useMemo(
    () => assignments.filter((a) => ACTIVE_DELIVERY_STATUSES.includes(a.status)),
    [assignments]
  );

  const filteredAssignments = useMemo(() => {
    if (statusFilter === 'active') {
      return assignments.filter((a) =>
        ['assigned', ...ACTIVE_DELIVERY_STATUSES].includes(a.status)
      );
    }
    if (statusFilter === 'completed') {
      return assignments.filter((a) => ['delivered', 'failed', 'rejected', 'timed_out'].includes(a.status));
    }
    return assignments;
  }, [assignments, statusFilter]);

  const handleToggleAvailability = async () => {
    if (!courier) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ courier: CourierProfileDTO }>('/api/v1/courier/availability', {
        method: 'POST',
        body: { isAvailable: !courier.isAvailable },
      });
      setCourier(res.courier);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update availability');
    } finally {
      setBusy(false);
    }
  };

  // Explicit opt-in active-delivery GPS toggle ONLY
  const handleToggleLocationSharing = async () => {
    if (!courier) return;
    const enabling = !courier.locationSharingEnabled;
    if (enabling && activeInProgressAssignments.length === 0) {
      setError(
        localize(
          'Location sharing can only be enabled while you have an accepted in-progress delivery.',
          'يمكن تفعيل مشاركة الموقع فقط أثناء وجود طلب توصيل نشط قيد التنفيذ.'
        )
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ courier: CourierProfileDTO }>('/api/v1/courier/availability', {
        method: 'POST',
        body: { locationSharingEnabled: enabling },
      });
      setCourier(res.courier);
      setStatusMsg(
        enabling
          ? localize('Active-delivery GPS sharing enabled.', 'تم تفعيل مشاركة الموقع للتوصيل النشط.')
          : localize('GPS sharing turned off.', 'تم إيقاف مشاركة الموقع.')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update GPS preference');
    } finally {
      setBusy(false);
    }
  };

  const handleSendGpsPing = async () => {
    if (!courier?.locationSharingEnabled || activeInProgressAssignments.length === 0) return;
    if (!('geolocation' in navigator)) {
      setError(localize('Geolocation not supported on this device.', 'المتصفح لا يدعم تحديد الموقع.'));
      return;
    }
    const targetOrder = activeInProgressAssignments[0]!;
    setGpsUpdating(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await apiFetch('/api/v1/courier/location', {
            method: 'POST',
            body: {
              orderId: targetOrder.orderId,
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyMeters: pos.coords.accuracy,
            },
          });
          setStatusMsg(
            localize(
              `Location ping sent for ${targetOrder.orderNumber}`,
              `تم إرسال الموقع الحالي للطلب ${targetOrder.orderNumber}`
            )
          );
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to record location');
        } finally {
          setGpsUpdating(false);
        }
      },
      (geoErr) => {
        setGpsUpdating(false);
        setError(geoErr.message || localize('GPS permission denied', 'تم رفض إذن الموقع'));
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleAccept = async (assignmentId: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/courier/assignments/${encodeURIComponent(assignmentId)}/accept`, {
        method: 'POST',
        body: {},
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Accept failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectConfirm = async (reason: string) => {
    if (!rejectTarget) return;
    await apiFetch(`/api/v1/courier/assignments/${encodeURIComponent(rejectTarget.id)}/reject`, {
      method: 'POST',
      body: { reason },
    });
    await loadData();
  };

  const handleAdvanceStatus = async (
    assignmentId: string,
    nextStatus: 'picked_up' | 'in_transit' | 'arrived'
  ) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/courier/assignments/${encodeURIComponent(assignmentId)}/status`, {
        method: 'POST',
        body: { status: nextStatus },
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkFailed = async (assignmentId: string) => {
    const reason = window.prompt(
      localize('Enter delivery failure reason:', 'أدخل سبب تعذر التسليم:')
    );
    if (!reason || reason.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/courier/assignments/${encodeURIComponent(assignmentId)}/status`, {
        method: 'POST',
        body: { status: 'failed', failureReason: reason.trim() },
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark delivery failed');
    } finally {
      setBusy(false);
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleMarkNotificationRead = async (id: string) => {
    await apiFetch(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      body: {},
    });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  if (authLoading || loading) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10 text-center">
        <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
          {localize('Loading Courier PWA...', 'جاري تحميل تطبيق المندوب...')}
        </p>
      </main>
    );
  }

  if (!user || !canAccessCourier) {
    return (
      <main className="mx-auto max-w-md px-4 py-12">
        <div
          className="theme-card rounded-2xl border p-6 text-center space-y-4"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <ShieldAlert className="h-10 w-10 mx-auto text-amber-600" />
          <h1 className="text-lg font-bold">
            {localize('Courier Sign-In Required', 'يلزم تسجيل الدخول بحساب مندوب')}
          </h1>
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
            {localize(
              'Sign in with an authorized courier account to manage deliveries and submit POD.',
              'قم بتسجيل الدخول بحساب مندوب معتمد لإدارة مهام التوصيل وتأكيد الاستلام.'
            )}
          </p>
          <Link
            to={`${localePrefix}/login`}
            className="theme-btn min-h-[44px] inline-flex items-center justify-center px-6 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {localize('Go to Sign In', 'تسجيل الدخول')}
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-3 sm:px-4 py-4 space-y-4">
      {/* Top Mobile Courier Status Bar */}
      <section
        className="theme-card rounded-2xl border p-4 space-y-3"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="h-10 w-10 rounded-xl flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Truck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold truncate">
                {localize('Courier PWA', 'تطبيق المندوب')} — {user.fullName}
              </h1>
              <p className="text-xs truncate" style={{ color: 'var(--color-muted)' }}>
                {courier?.vehicleType ?? ''} {courier?.plateNumber ? `(${courier.plateNumber})` : ''} ·{' '}
                {localize('Active Orders', 'الطلبات النشطة')}: {courier?.activeOrderCount ?? 0}
                {swRegistered ? ` · PWA Ready` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={() => void handleInstallPwa()}
                className="min-h-[44px] rounded-xl border px-3 inline-flex items-center gap-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}
              >
                <Download className="h-4 w-4" />
                {localize('Install App', 'تثبيت')}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              className="min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center"
              style={{ borderColor: 'var(--color-border)' }}
              aria-label={localize('Refresh', 'تحديث')}
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Availability & Explicit Opt-In Active-Delivery GPS Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy || !courier}
            onClick={() => void handleToggleAvailability()}
            className={`min-h-[44px] rounded-xl border px-3 text-xs font-bold flex items-center justify-between ${
              courier?.isAvailable
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-slate-100 border-slate-300 text-slate-700'
            }`}
          >
            <span>{localize('Availability Status', 'حالة التوفر')}</span>
            <span>
              {courier?.isAvailable
                ? localize('Online / Available', 'متاح للعمل')
                : localize('Offline / Unavailable', 'غير متاح')}
            </span>
          </button>

          <button
            type="button"
            disabled={busy || !courier}
            onClick={() => void handleToggleLocationSharing()}
            className={`min-h-[44px] rounded-xl border px-3 text-xs font-bold flex items-center justify-between ${
              courier?.locationSharingEnabled
                ? 'bg-teal-50 border-teal-300 text-teal-900'
                : 'bg-slate-100 border-slate-300 text-slate-700'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <LocateFixed className="h-4 w-4" />
              {localize('Active Delivery GPS', 'مشاركة الموقع للتوصيل')}
            </span>
            <span>
              {courier?.locationSharingEnabled
                ? localize('Opted-In ON', 'مفعّل')
                : localize('OFF', 'متوقف')}
            </span>
          </button>
        </div>

        {courier?.locationSharingEnabled && activeInProgressAssignments.length > 0 && (
          <button
            type="button"
            disabled={gpsUpdating}
            onClick={() => void handleSendGpsPing()}
            className="w-full min-h-[44px] rounded-xl border border-teal-300 bg-teal-50 px-3 text-xs font-bold text-teal-900 flex items-center justify-center gap-2"
          >
            <LocateFixed className="h-4 w-4" />
            {gpsUpdating
              ? localize('Sending GPS coordinate...', 'جاري إرسال الموقع...')
              : localize(
                  `Share Current GPS for ${activeInProgressAssignments[0]!.orderNumber}`,
                  `إرسال موقعي الحالي للطلب ${activeInProgressAssignments[0]!.orderNumber}`
                )}
          </button>
        )}
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}

      {/* Main Mobile Navigation Tabs */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('assignments')}
          className={`min-h-[44px] rounded-xl border px-2 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 ${
            activeTab === 'assignments' ? 'text-white' : ''
          }`}
          style={{
            backgroundColor: activeTab === 'assignments' ? 'var(--color-primary)' : 'var(--color-surface)',
            borderColor: 'var(--color-border)',
          }}
        >
          <Truck className="h-4 w-4" />
          {localize('Deliveries', 'المهام')}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className={`min-h-[44px] rounded-xl border px-2 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 ${
            activeTab === 'chat' ? 'text-white' : ''
          }`}
          style={{
            backgroundColor: activeTab === 'chat' ? 'var(--color-primary)' : 'var(--color-surface)',
            borderColor: 'var(--color-border)',
          }}
        >
          <MessageSquare className="h-4 w-4" />
          {localize('Order Chat', 'المحادثة')}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('notifications')}
          className={`min-h-[44px] rounded-xl border px-2 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 ${
            activeTab === 'notifications' ? 'text-white' : ''
          }`}
          style={{
            backgroundColor:
              activeTab === 'notifications' ? 'var(--color-primary)' : 'var(--color-surface)',
            borderColor: 'var(--color-border)',
          }}
        >
          <Bell className="h-4 w-4" />
          {localize('Alerts', 'التنبيهات')}
          {unreadCount > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] text-white">
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'assignments' && (
        <section className="space-y-3">
          <div className="flex gap-2">
            {(
              [
                { key: 'active', en: 'Active', ar: 'النشطة' },
                { key: 'completed', en: 'History', ar: 'السجل' },
                { key: 'all', en: 'All', ar: 'الكل' },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key)}
                className={`min-h-[44px] flex-1 rounded-xl border text-xs font-semibold ${
                  statusFilter === f.key ? 'font-bold' : ''
                }`}
                style={{
                  borderColor:
                    statusFilter === f.key ? 'var(--color-primary)' : 'var(--color-border)',
                  backgroundColor: 'var(--color-surface)',
                  color: statusFilter === f.key ? 'var(--color-primary)' : 'var(--color-text)',
                }}
              >
                {localize(f.en, f.ar)}
              </button>
            ))}
          </div>

          {filteredAssignments.length === 0 ? (
            <div
              className="theme-card rounded-2xl border p-8 text-center text-sm"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
            >
              {localize('No delivery assignments in this view.', 'لا توجد مهام توصيل في هذه القائمة.')}
            </div>
          ) : (
            filteredAssignments.map((a) => (
              <AssignmentCard
                key={a.id}
                assignment={a}
                busy={busy}
                onAccept={(id) => void handleAccept(id)}
                onOpenReject={(item) => setRejectTarget(item)}
                onAdvanceStatus={(id, st) => void handleAdvanceStatus(id, st)}
                onMarkFailed={(id) => void handleMarkFailed(id)}
                onOpenPod={(item) => setPodTarget(item)}
                onOpenChat={(orderNum) => {
                  setChatOrderNumber(orderNum);
                  setActiveTab('chat');
                }}
              />
            ))
          )}
        </section>
      )}

      {activeTab === 'chat' && (
        <section className="space-y-3">
          {assignments.length > 0 && (
            <select
              value={chatOrderNumber ?? ''}
              onChange={(e) => setChatOrderNumber(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border px-3 text-sm"
              style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-surface)',
              }}
            >
              {assignments.map((a) => (
                <option key={a.id} value={a.orderNumber}>
                  {a.orderNumber} — {a.customerName ?? localize('Customer', 'عميل')}
                </option>
              ))}
            </select>
          )}

          {chatOrderNumber ? (
            <OrderMessagingPanel orderNumber={chatOrderNumber} />
          ) : (
            <div
              className="theme-card rounded-2xl border p-8 text-center text-sm"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
            >
              {localize('Accept an assignment to chat with the customer.', 'اقبل مهمة توصيل للتواصل مع العميل.')}
            </div>
          )}
        </section>
      )}

      {activeTab === 'notifications' && (
        <section className="space-y-2.5">
          {notifications.length === 0 ? (
            <div
              className="theme-card rounded-2xl border p-8 text-center text-sm"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
            >
              {localize('No notifications yet.', 'لا توجد إشعارات بعد.')}
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`theme-card rounded-xl border p-3.5 flex items-start justify-between gap-3 ${
                  n.isRead ? 'opacity-75' : ''
                }`}
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-bold">{localize(n.titleEn, n.titleAr)}</div>
                  <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                    {localize(n.bodyEn, n.bodyAr)}
                  </p>
                  <div className="text-[11px]" style={{ color: 'var(--color-muted)' }}>
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => void handleMarkNotificationRead(n.id)}
                    className="min-h-[44px] min-w-[44px] shrink-0 rounded-lg border inline-flex items-center justify-center"
                    style={{ borderColor: 'var(--color-border)' }}
                    title={localize('Mark read', 'تحديد كمقروء')}
                  >
                    <CheckCheck className="h-4 w-4 text-teal-600" />
                  </button>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {rejectTarget && (
        <RejectReasonModal
          orderNumber={rejectTarget.orderNumber}
          onClose={() => setRejectTarget(null)}
          onConfirm={handleRejectConfirm}
        />
      )}

      {podTarget && (
        <PodModal
          orderNumber={podTarget.orderNumber}
          currency={podTarget.currency}
          codDueMinor={podTarget.codDueMinor}
          onClose={() => setPodTarget(null)}
          onSubmitJson={async (payload) => {
            await apiFetch(`/api/v1/courier/assignments/${encodeURIComponent(podTarget.id)}/pod`, {
              method: 'POST',
              body: payload,
            });
            await loadData();
          }}
          onSubmitPhoto={async (formData) => {
            await apiFetch(`/api/v1/courier/assignments/${encodeURIComponent(podTarget.id)}/pod`, {
              method: 'POST',
              body: formData,
            });
            await loadData();
          }}
        />
      )}
    </main>
  );
}
