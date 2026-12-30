import React, { useState } from 'react';
import { X, XCircle } from 'lucide-react';
import { useI18n } from '../../i18n';

interface RejectReasonModalProps {
  orderNumber: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

const PRESET_REASONS = [
  { en: 'Vehicle breakdown / maintenance', ar: 'عطل في المركبة' },
  { en: 'Too far from current route', ar: 'الموقع بعيد عن خط السير الحالي' },
  { en: 'Maximum capacity reached', ar: 'اكتمال سعة التوصيل الحالية' },
];

export function RejectReasonModal({ orderNumber, onClose, onConfirm }: RejectReasonModalProps) {
  const { localize } = useI18n();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 2) {
      setError(localize('Please provide a rejection reason.', 'يرجى كتابة سبب الرفض.'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : localize('Failed to reject', 'تعذر رفض المهمة'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-3 sm:p-4">
      <div
        className="theme-card w-full max-w-md rounded-2xl border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text)',
        }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold flex items-center gap-2 text-rose-700">
            <XCircle className="h-5 w-5" />
            {localize('Reject Assignment', 'رفض مهمة التوصيل')} — {orderNumber}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {PRESET_REASONS.map((preset) => (
            <button
              key={preset.en}
              type="button"
              onClick={() => setReason(localize(preset.en, preset.ar))}
              className="min-h-[44px] rounded-lg border px-3 text-xs font-medium hover:opacity-80"
              style={{ borderColor: 'var(--color-border)' }}
            >
              {localize(preset.en, preset.ar)}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <textarea
            rows={3}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={localize('Enter reason for rejection...', 'أدخل سبب الرفض...')}
            className="w-full rounded-lg border p-3 text-sm"
            style={{
              borderColor: 'var(--color-border)',
              backgroundColor: 'var(--color-bg)',
            }}
          />
          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border px-4 text-sm font-medium"
              style={{ borderColor: 'var(--color-border)' }}
            >
              {localize('Cancel', 'إلغاء')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting
                ? localize('Rejecting...', 'جاري الرفض...')
                : localize('Confirm Rejection', 'تأكيد الرفض')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
