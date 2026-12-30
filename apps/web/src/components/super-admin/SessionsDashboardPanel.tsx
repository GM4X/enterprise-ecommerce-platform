import { useCallback, useEffect, useState } from 'react';
import { MonitorSmartphone, RefreshCw, ShieldOff } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from '../admin/AdminUiShared';

interface LiveSessionRow {
  id: string;
  userId: string;
  userFullName: string;
  userEmail: string | null;
  userPhone: string | null;
  userStatus: string;
  ipAddress: string | null;
  userAgent: string | null;
  deviceLabel: string | null;
  mfaState: string;
  impersonatorUserId: string | null;
  impersonatorName: string | null;
  impersonationReason: string | null;
  expiresAt: string;
  revokedAt: string | null;
  lastSeenAt: string;
  createdAt: string;
  isActive: boolean;
  isCurrent: boolean;
}

export function SessionsDashboardPanel() {
  const { localize } = useI18n();
  const [sessions, setSessions] = useState<LiveSessionRow[]>([]);
  const [includeRevoked, setIncludeRevoked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const res = await apiFetch<{ sessions: LiveSessionRow[] }>(
        `/api/v1/super-admin/sessions?includeRevoked=${includeRevoked ? 'true' : 'false'}`
      );
      setSessions(res.sessions);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [includeRevoked, localize]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRevoke = async (sessionId: string) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/super-admin/sessions/${sessionId}/revoke`, {
        method: 'POST',
        body: {},
      });
      await load();
      setSuccess(localize('Session revoked immediately server-side.', 'تم إنهاء الجلسة فوراً على الخادم.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-4">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      <PanelCard
        title={localize('Live Session & Device Management Dashboard', 'لوحة إدارة الجلسات والأجهزة النشطة')}
        subtitle={localize(
          'Inspect connected sessions, IP addresses, MFA states, impersonation metadata, and revoke immediately.',
          'مراقبة الجلسات النشطة وعناوين IP وحالة المصادقة الثنائية وإنهاء الجلسات فوراً.'
        )}
        actions={
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={includeRevoked}
                onChange={(e) => setIncludeRevoked(e.target.checked)}
              />
              <span>{localize('Include Revoked/Expired', 'عرض المنتهية والملغاة')}</span>
            </label>
            <button
              type="button"
              onClick={() => void load()}
              className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {localize('Refresh', 'تحديث')}
            </button>
          </div>
        }
      >
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : sessions.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('No sessions found.', 'لا توجد جلسات.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}>
                  <th className="py-2 pe-3">{localize('User', 'المستخدم')}</th>
                  <th className="py-2 px-2">{localize('Device / IP', 'الجهاز / IP')}</th>
                  <th className="py-2 px-2">{localize('MFA / Impersonation', 'المصادقة / الانتحال')}</th>
                  <th className="py-2 px-2">{localize('Last Seen / Expires', 'آخر نشاط / الانتهاء')}</th>
                  <th className="py-2 ps-2">{localize('Action', 'إجراء')}</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                    <td className="py-2.5 pe-3">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>{s.userFullName}</span>
                        {s.isCurrent && (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800">
                            {localize('YOU', 'جلستك')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                        {s.userEmail ?? s.userPhone}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-xs">
                      <div className="flex items-center gap-1 font-mono">
                        <MonitorSmartphone className="h-3.5 w-3.5 shrink-0" />
                        <span>{s.deviceLabel ?? 'Web Browser'}</span>
                      </div>
                      <div style={{ color: 'var(--color-muted)' }}>
                        {s.ipAddress ?? '—'} • {(s.userAgent ?? '').slice(0, 40)}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-xs">
                      <span className="rounded border px-2 py-0.5 font-mono" style={{ borderColor: 'var(--color-border)' }}>
                        {s.mfaState}
                      </span>
                      {s.impersonatorUserId && (
                        <div className="mt-1 text-amber-700 dark:text-amber-400">
                          Impersonated by {s.impersonatorName}: {s.impersonationReason}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-xs">
                      <div>{s.lastSeenAt.replace('T', ' ').slice(0, 19)}</div>
                      <div style={{ color: 'var(--color-muted)' }}>
                        {s.revokedAt ? `Revoked: ${s.revokedAt.slice(0, 19)}` : `Exp: ${s.expiresAt.slice(0, 19)}`}
                      </div>
                    </td>
                    <td className="py-2.5 ps-2">
                      {s.isActive ? (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(s.id)}
                          className="theme-btn inline-flex items-center gap-1 bg-red-600 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          <ShieldOff className="h-3.5 w-3.5" />
                          {localize('Revoke', 'إنهاء')}
                        </button>
                      ) : (
                        <span className="text-xs" style={{ color: 'var(--color-muted)' }}>
                          {localize('Revoked', 'منتهية')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>
    </div>
  );
}
