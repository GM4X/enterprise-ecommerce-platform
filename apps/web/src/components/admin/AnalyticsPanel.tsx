import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, TrendingUp } from 'lucide-react';
import { apiFetch, type BranchDTO } from '../../lib/api';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

interface AnalyticsSummary {
  currency: string;
  filters: { branchId: string | null; from: string | null; to: string | null };
  kpis: {
    grossPaidMinor: number;
    refundedMinor: number;
    netRevenueMinor: number;
    totalOrders: number;
    activeOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    returnedOrders: number;
    averageOrderValueMinor: number;
    pendingVerificationCount: number;
    pendingVerificationMinor: number;
    codCollectedMinor: number;
    codPendingMinor: number;
    lowStockCount: number;
  };
  revenueByBranch: Array<{
    branchId: string;
    branchCode: string;
    branchNameEn: string;
    branchNameAr: string;
    orderCount: number;
    grossPaidMinor: number;
    refundedMinor: number;
    netRevenueMinor: number;
  }>;
  revenueByPaymentMethod: Array<{
    methodCode: string;
    methodNameEn: string;
    methodNameAr: string;
    txCount: number;
    grossPaidMinor: number;
    refundedMinor: number;
    netRevenueMinor: number;
  }>;
  dailyRevenue: Array<{
    date: string;
    ordersCount: number;
    grossPaidMinor: number;
    refundedMinor: number;
    netRevenueMinor: number;
  }>;
  topProducts: Array<{
    productId: string;
    productNameEn: string;
    productNameAr: string;
    sku: string;
    unitsSold: number;
    revenueMinor: number;
  }>;
}

export function AnalyticsPanel({
  branches,
  canExport,
}: {
  branches: BranchDTO[];
  canExport: boolean;
}) {
  const { locale, localize, formatPrice } = useI18n();
  const [branchId, setBranchId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const sp = new URLSearchParams();
      if (branchId) sp.set('branchId', branchId);
      if (from) sp.set('from', new Date(`${from}T00:00:00.000Z`).toISOString());
      if (to) sp.set('to', new Date(`${to}T23:59:59.999Z`).toISOString());
      const qs = sp.toString();
      const res = await apiFetch<{ summary: AnalyticsSummary }>(
        `/api/v1/admin/analytics/summary${qs ? `?${qs}` : ''}`
      );
      setSummary(res.summary);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [branchId, from, to, localize]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleExport = async (format: 'xlsx' | 'csv' | 'pdf') => {
    setExporting(format);
    setError(null);
    setIsForbidden(false);
    try {
      const sp = new URLSearchParams({ format, locale });
      if (branchId) sp.set('branchId', branchId);
      if (from) sp.set('from', new Date(`${from}T00:00:00.000Z`).toISOString());
      if (to) sp.set('to', new Date(`${to}T23:59:59.999Z`).toISOString());
      const res = await fetch(`/api/v1/admin/analytics/export?${sp.toString()}`, {
        method: 'GET',
        credentials: 'include',
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: { message?: string; code?: string };
        } | null;
        if (res.status === 403) setIsForbidden(true);
        throw new Error(errJson?.error?.message ?? `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `analytics-report.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : localize('Export failed', 'فشل التصدير'));
    } finally {
      setExporting(null);
    }
  };

  const k = summary?.kpis;
  const currency = summary?.currency ?? 'USD';

  return (
    <div className="space-y-5">
      <StatusAlert
        error={error}
        isForbidden={isForbidden}
        onDismiss={() => setError(null)}
      />

      <PanelCard
        title={localize('Analytics & Net Revenue Reporting', 'التحليلات وتقارير صافي الإيرادات')}
        subtitle={localize(
          'Excludes cancelled, returned, declined, expired, and refunded transactions.',
          'يستثني الطلبات الملغاة والمرتجعة والمدفوعات المرفوضة والمنتهية والمستردة.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSummary()}
              disabled={loading}
              className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {localize('Refresh', 'تحديث')}
            </button>
            {canExport && (
              <>
                <button
                  type="button"
                  data-testid="export-xlsx-btn"
                  disabled={exporting !== null}
                  onClick={() => void handleExport('xlsx')}
                  className="theme-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting === 'xlsx' ? '...' : 'XLSX'}
                </button>
                <button
                  type="button"
                  data-testid="export-pdf-btn"
                  disabled={exporting !== null}
                  onClick={() => void handleExport('pdf')}
                  className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting === 'pdf' ? '...' : 'PDF'}
                </button>
                <button
                  type="button"
                  data-testid="export-csv-btn"
                  disabled={exporting !== null}
                  onClick={() => void handleExport('csv')}
                  className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting === 'csv' ? '...' : 'CSV'}
                </button>
              </>
            )}
          </div>
        }
      >
        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block text-xs font-medium space-y-1">
            <span>{localize('Branch Filter', 'تصفية حسب الفرع')}</span>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--color-bg)',
                borderColor: 'var(--color-border)',
              }}
            >
              <option value="">{localize('All Authorized Branches', 'جميع الفروع المصرح بها')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {localize(b.nameEn, b.nameAr)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium space-y-1">
            <span>{localize('From Date', 'من تاريخ')}</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--color-bg)',
                borderColor: 'var(--color-border)',
              }}
            />
          </label>
          <label className="block text-xs font-medium space-y-1">
            <span>{localize('To Date', 'إلى تاريخ')}</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--color-bg)',
                borderColor: 'var(--color-border)',
              }}
            />
          </label>
        </div>

        {/* KPI Cards */}
        {k && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            <div
              className="rounded-xl border p-4"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
            >
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--color-muted)' }}>
                <span>{localize('Net Revenue', 'صافي الإيرادات')}</span>
                <TrendingUp className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
              </div>
              <div className="mt-1 text-2xl font-extrabold" data-testid="kpi-net-revenue">
                {formatPrice(k.netRevenueMinor, currency)}
              </div>
              <div className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize('Gross', 'الإجمالي')}: {formatPrice(k.grossPaidMinor, currency)} |{' '}
                {localize('Refunds', 'المسترد')}: {formatPrice(k.refundedMinor, currency)}
              </div>
            </div>

            <div
              className="rounded-xl border p-4"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
            >
              <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize('Total Orders', 'إجمالي الطلبات')}
              </div>
              <div className="mt-1 text-2xl font-extrabold">{k.totalOrders}</div>
              <div className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize('Completed', 'مكتمل')}: {k.completedOrders} |{' '}
                {localize('Cancelled/Returned', 'ملغى/مرتجع')}: {k.cancelledOrders + k.returnedOrders}
              </div>
            </div>

            <div
              className="rounded-xl border p-4"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
            >
              <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize('Pending Verification', 'حوالات بانتظار المراجعة')}
              </div>
              <div className="mt-1 text-2xl font-extrabold">{k.pendingVerificationCount}</div>
              <div className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>
                {formatPrice(k.pendingVerificationMinor, currency)}
              </div>
            </div>

            <div
              className="rounded-xl border p-4"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
            >
              <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize('AOV & Low Stock', 'متوسط الطلب وتنبيهات المخزون')}
              </div>
              <div className="mt-1 text-2xl font-extrabold">
                {formatPrice(k.averageOrderValueMinor, currency)}
              </div>
              <div className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize('Low stock SKUs', 'أصناف منخفضة المخزون')}: {k.lowStockCount}
              </div>
            </div>
          </div>
        )}
      </PanelCard>

      {summary && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <PanelCard title={localize('Revenue by Branch', 'الإيرادات حسب الفرع')}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-start text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}>
                    <th className="py-2 pe-3">{localize('Branch', 'الفرع')}</th>
                    <th className="py-2 px-2">{localize('Orders', 'الطلبات')}</th>
                    <th className="py-2 px-2">{localize('Gross', 'الإجمالي')}</th>
                    <th className="py-2 ps-2">{localize('Net', 'الصافي')}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.revenueByBranch.map((b) => (
                    <tr key={b.branchId} className="border-b last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                      <td className="py-2 pe-3 font-medium">
                        {b.branchCode} — {localize(b.branchNameEn, b.branchNameAr)}
                      </td>
                      <td className="py-2 px-2">{b.orderCount}</td>
                      <td className="py-2 px-2">{formatPrice(b.grossPaidMinor, currency)}</td>
                      <td className="py-2 ps-2 font-semibold">{formatPrice(b.netRevenueMinor, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PanelCard>

          <PanelCard title={localize('Top Products & Payment Methods', 'أفضل المنتجات ووسائل الدفع')}>
            {summary.revenueByPaymentMethod.length > 0 && (
              <div className="space-y-1.5 pb-3 border-b" style={{ borderColor: 'var(--color-border)' }}>
                <div className="text-xs font-semibold" style={{ color: 'var(--color-muted)' }}>
                  {localize('By Payment Method', 'حسب وسيلة الدفع')}
                </div>
                {summary.revenueByPaymentMethod.map((m) => (
                  <div key={m.methodCode} className="flex items-center justify-between text-sm">
                    <span>
                      {localize(m.methodNameEn, m.methodNameAr)} ({m.txCount})
                    </span>
                    <span className="font-semibold">{formatPrice(m.netRevenueMinor, currency)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--color-muted)' }}>
                {localize('Top Selling Products', 'الأكثر مبيعاً')}
              </div>
              {summary.topProducts.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                  {localize('No completed product sales in this window yet.', 'لا توجد مبيعات منتجات في هذه الفترة بعد.')}
                </p>
              ) : (
                summary.topProducts.map((p) => (
                  <div key={p.sku} className="flex items-center justify-between text-sm">
                    <span className="truncate pe-2">
                      {localize(p.productNameEn, p.productNameAr)} ({p.sku})
                    </span>
                    <span className="shrink-0 font-semibold">
                      {p.unitsSold} × {formatPrice(p.revenueMinor, currency)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </PanelCard>
        </div>
      )}
    </div>
  );
}
