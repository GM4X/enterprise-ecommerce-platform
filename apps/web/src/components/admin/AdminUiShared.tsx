import React from 'react';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import { ApiClientError } from '../../lib/api';
import { useI18n } from '../../i18n';

export function formatApiError(
  err: unknown,
  localize: (en: string, ar: string) => string
): { message: string; isForbidden: boolean } {
  if (err instanceof ApiClientError) {
    if (err.status === 413) {
      return {
        isForbidden: false,
        message: localize(
          'Uploaded file is too large (maximum 4 MB). Please choose a smaller image.',
          'حجم الملف المرفوع كبير جداً (الحد الأقصى 4 ميجابايت). يرجى اختيار صورة أصغر.'
        ),
      };
    }
    if (err.status === 403) {
      return {
        isForbidden: true,
        message: `${localize('Permission denied', 'تم رفض الصلاحية')}: ${err.message} (${err.code})`,
      };
    }
    return {
      isForbidden: false,
      message: `${err.message} (${err.code})`,
    };
  }
  return {
    isForbidden: false,
    message: err instanceof Error ? err.message : localize('Unexpected error', 'حدث خطأ غير متوقع'),
  };
}

export function StatusAlert({
  error,
  success,
  isForbidden,
  onDismiss,
}: {
  error?: string | null;
  success?: string | null;
  isForbidden?: boolean;
  onDismiss?: () => void;
}) {
  const { localize } = useI18n();
  if (!error && !success) return null;

  return (
    <div className="space-y-2">
      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
        >
          <div className="flex items-start gap-2">
            {isForbidden ? (
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{error}</span>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="text-xs font-semibold underline opacity-80 hover:opacity-100"
            >
              {localize('Dismiss', 'إغلاق')}
            </button>
          )}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="text-xs font-semibold underline opacity-80 hover:opacity-100"
            >
              {localize('Dismiss', 'إغلاق')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function PanelCard({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      className="theme-card rounded-2xl border p-5 space-y-4"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
        color: 'var(--color-text)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold">{title}</h2>
          {subtitle && (
            <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--color-muted)' }}>
              {subtitle}
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
