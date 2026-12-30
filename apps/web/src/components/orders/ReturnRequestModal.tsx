import React, { useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { ApiClientError, apiFetch } from '../../lib/api';

export interface ReturnableOrderItem {
  id: string;
  sku: string;
  titleEn: string;
  titleAr: string;
  qty: number;
  lineTotalMinor: number;
}

interface ReturnRequestModalProps {
  orderNumber: string;
  trackingToken?: string;
  items: ReturnableOrderItem[];
  onClose: () => void;
  onSubmitted?: () => void;
}

export function ReturnRequestModal({
  orderNumber,
  trackingToken,
  items,
  onClose,
  onSubmitted,
}: ReturnRequestModalProps) {
  const { localize } = useI18n();
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const item of items) {
      initial[item.id] = 0;
    }
    return initial;
  });
  const [conditionNotes, setConditionNotes] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = items
      .filter((it) => (selectedQty[it.id] ?? 0) > 0)
      .map((it) => ({
        orderItemId: it.id,
        qty: selectedQty[it.id] ?? 0,
        conditionNote: conditionNotes[it.id]?.trim() || undefined,
      }));

    if (chosen.length === 0) {
      setError(localize('Select at least one item quantity to return.', 'اختر كمية صنف واحد على الأقل للاسترجاع.'));
      return;
    }
    if (reason.trim().length < 3) {
      setError(localize('Please provide a return reason.', 'يرجى إدخال سبب الاسترجاع.'));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const qs = trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : '';
      await apiFetch(`/api/v1/orders/${encodeURIComponent(orderNumber)}/returns${qs}`, {
        method: 'POST',
        trackingToken,
        body: {
          reason: reason.trim(),
          items: chosen,
        },
      });
      onSubmitted?.();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Unable to submit return request', 'تعذر إرسال طلب الاسترجاع')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className="theme-card w-full max-w-lg rounded-2xl border p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <RotateCcw className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
            {localize('Request Return', 'طلب استرجاع')} — {orderNumber}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2.5">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border p-3 space-y-2"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">
                      {localize(item.titleEn, item.titleAr)}
                    </div>
                    <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                      SKU: {item.sku} · {localize('Ordered', 'المطلوب')}: {item.qty}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={item.qty}
                    value={selectedQty[item.id] ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(item.qty, Number(e.target.value) || 0));
                      setSelectedQty((prev) => ({ ...prev, [item.id]: val }));
                    }}
                    className="w-20 min-h-[44px] rounded-lg border px-2 text-center text-sm"
                    style={{
                      borderColor: 'var(--color-border)',
                      backgroundColor: 'var(--color-bg)',
                    }}
                  />
                </div>
                {(selectedQty[item.id] ?? 0) > 0 && (
                  <input
                    type="text"
                    value={conditionNotes[item.id] ?? ''}
                    onChange={(e) =>
                      setConditionNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    placeholder={localize(
                      'Item condition note (optional)',
                      'ملاحظة حالة المنتج (اختياري)'
                    )}
                    className="w-full min-h-[44px] rounded-lg border px-3 text-xs"
                    style={{
                      borderColor: 'var(--color-border)',
                      backgroundColor: 'var(--color-bg)',
                    }}
                  />
                )}
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <label className="block text-sm font-medium">
              {localize('Reason for Return', 'سبب الاسترجاع')}
            </label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={localize(
                'Describe why you are returning these items...',
                'اذكر سبب رغبتك في استرجاع هذه الأصناف...'
              )}
              className="w-full rounded-lg border p-3 text-sm"
              style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-bg)',
              }}
            />
          </div>

          <div className="flex justify-end gap-2">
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
              className="theme-btn min-h-[44px] px-5 text-sm font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              {submitting
                ? localize('Submitting...', 'جاري الإرسال...')
                : localize('Submit Return Request', 'إرسال طلب الاسترجاع')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
