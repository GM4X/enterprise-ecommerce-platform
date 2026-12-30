import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from '../admin/AdminUiShared';

interface AuditLogItem {
  id: number;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  effectiveUserId: string | null;
  effectiveName: string | null;
  impersonationId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export function AuditLogPanel() {
  const { localize } = useI18n();
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [resourceFilter, setResourceFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    count: number;
    brokenAtId?: number;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const sp = new URLSearchParams({ page: String(page), limit: '30' });
      if (actionFilter.trim()) sp.set('action', actionFilter.trim());
      if (resourceFilter.trim()) sp.set('resourceType', resourceFilter.trim());
      const res = await apiFetch<{
        items: AuditLogItem[];
        totalPages: number;
      }>(`/api/v1/super-admin/audit-logs?${sp.toString()}`);
      setItems(res.items);
      setTotalPages(res.totalPages);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [actionFilter, resourceFilter, page, localize]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleVerifyChain = async () => {
    setError(null);
    try {
      const res = await apiFetch<{ valid: boolean; count: number; brokenAtId?: number }>(
        '/api/v1/super-admin/audit-logs/verify'
      );
      setVerifyResult(res);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-4">
      <StatusAlert error={error} isForbidden={isForbidden} onDismiss={() => setError(null)} />

      <PanelCard
        title={localize('Immutable Hash-Chained Audit Log', 'سجل التدقيق غير القابل للتعديل (سلسلة التجزئة)')}
        subtitle={localize(
          'Append-only SHA-256 hash chain with dual actor & effective user attribution.',
          'سجل تدقيق محمي بالتجزئة التسلسلية SHA-256 مع توثيق الفاعل والمستخدم الفعلي.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="verify-audit-chain-btn"
              onClick={() => void handleVerifyChain()}
              className="theme-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {localize('Verify Chain Integrity', 'فحص سلامة السلسلة')}
            </button>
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
        {verifyResult && (
          <div
            data-testid="audit-verify-result"
            className={`rounded-xl border px-4 py-3 text-sm flex items-center gap-2 ${
              verifyResult.valid
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-red-300 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {verifyResult.valid
                ? `${localize('Audit chain verified valid across', 'سلسلة التدقيق سليمة عبر')} ${verifyResult.count} ${localize('entries.', 'سجل.')}`
                : `${localize('Audit chain broken at ID', 'تم اكتشاف كسر في السلسلة عند السجل')} #${verifyResult.brokenAtId}`}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            placeholder={localize('Filter by action (e.g. role.create, user.suspend)...', 'تصفية حسب الإجراء...')}
            value={actionFilter}
            onChange={(e) => {
              setPage(1);
              setActionFilter(e.target.value);
            }}
            className="rounded-lg border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
          <input
            placeholder={localize('Filter by resourceType (e.g. role, user, session)...', 'تصفية حسب نوع المورد...')}
            value={resourceFilter}
            onChange={(e) => {
              setPage(1);
              setResourceFilter(e.target.value);
            }}
            className="rounded-lg border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          />
        </div>

        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : (
          <div className="space-y-2">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border p-3 text-xs space-y-1.5"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold">#{item.id}</span>
                    <span className="rounded bg-slate-200 px-2 py-0.5 font-mono font-semibold dark:bg-slate-700">
                      {item.action}
                    </span>
                    <span style={{ color: 'var(--color-muted)' }}>
                      {item.resourceType} {item.resourceId ? `(${item.resourceId})` : ''}
                    </span>
                  </div>
                  <span style={{ color: 'var(--color-muted)' }}>
                    {item.createdAt.replace('T', ' ').slice(0, 19)}
                  </span>
                </div>
                <div>
                  <strong>{localize('Actor', 'الفاعل')}:</strong>{' '}
                  {item.actorName ?? item.actorUserId ?? 'system'}
                  {item.effectiveUserId && item.effectiveUserId !== item.actorUserId && (
                    <span className="ms-2 text-amber-700 dark:text-amber-400">
                      → <strong>{localize('Effective', 'المستخدم الفعلي')}:</strong>{' '}
                      {item.effectiveName ?? item.effectiveUserId}
                    </span>
                  )}
                  {item.ipAddress && (
                    <span className="ms-2" style={{ color: 'var(--color-muted)' }}>
                      IP: {item.ipAddress}
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] truncate" style={{ color: 'var(--color-muted)' }}>
                  hash: {item.entryHash} (prev: {item.prevHash.slice(0, 12)}...)
                </div>
                {(item.beforeJson || item.afterJson) && (
                  <details className="pt-1">
                    <summary className="cursor-pointer font-semibold">
                      {localize('Inspect payload diff', 'عرض تفاصيل التغيير')}
                    </summary>
                    <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                      {item.beforeJson && (
                        <pre className="overflow-x-auto rounded border p-2" style={{ borderColor: 'var(--color-border)' }}>
                          before: {item.beforeJson}
                        </pre>
                      )}
                      {item.afterJson && (
                        <pre className="overflow-x-auto rounded border p-2" style={{ borderColor: 'var(--color-border)' }}>
                          after: {item.afterJson}
                        </pre>
                      )}
                    </div>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="theme-btn border px-3 py-1 disabled:opacity-40"
            style={{ borderColor: 'var(--color-border)' }}
          >
            {localize('Previous', 'السابق')}
          </button>
          <span>
            {localize('Page', 'صفحة')} {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="theme-btn border px-3 py-1 disabled:opacity-40"
            style={{ borderColor: 'var(--color-border)' }}
          >
            {localize('Next', 'التالي')}
          </button>
        </div>
      </PanelCard>
    </div>
  );
}
