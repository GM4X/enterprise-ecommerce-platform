import { useState } from 'react';
import { CheckCircle2, FileUp, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import { apiFetch, ApiClientError } from '../../lib/api';
import type { PaymentTransactionDTO } from './types';

interface ReceiptUploaderProps {
  txId: string;
  orderNumber?: string;
  trackingToken?: string;
  onSubmitted?: (updatedTx: PaymentTransactionDTO) => void;
}

export function ReceiptUploader({
  txId,
  orderNumber,
  trackingToken,
  onSubmitted,
}: ReceiptUploaderProps) {
  const { localize } = useI18n();
  const [transactionReference, setTransactionReference] = useState('');
  const [payerAccount, setPayerAccount] = useState('');
  const [payerName, setPayerName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedTx, setSubmittedTx] = useState<PaymentTransactionDTO | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!file) {
      setError(localize('Please select a receipt image or PDF file.', 'يرجى إرفاق صورة الإيصال أو ملف PDF.'));
      return;
    }
    if (!transactionReference.trim() || !payerAccount.trim() || !payerName.trim()) {
      setError(
        localize(
          'Transaction reference, payer account, and payer name are required.',
          'رقم المرجع، حساب المحول، واسم المحول مطلوبة.'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('transaction_reference', transactionReference.trim());
      formData.append('payer_account', payerAccount.trim());
      formData.append('payer_name', payerName.trim());
      if (orderNumber) formData.append('order_number', orderNumber);
      if (trackingToken) formData.append('tracking_token', trackingToken);

      const res = await apiFetch<{ transaction: PaymentTransactionDTO }>(
        `/api/v1/payments/${encodeURIComponent(txId)}/receipt`,
        {
          method: 'POST',
          body: formData,
          orderNumber,
          trackingToken,
        }
      );

      setSubmittedTx(res.transaction);
      onSubmitted?.(res.transaction);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError(localize('Failed to upload payment receipt.', 'فشل رفع إيصال الدفع.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedTx) {
    return (
      <div
        data-testid="receipt-submitted-banner"
        className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-900 space-y-1.5"
      >
        <div className="flex items-center gap-2 font-bold text-sm">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>
            {localize(
              'Receipt Submitted — Under Verification',
              'تم إرفاق الإيصال — قيد المراجعة المالية'
            )}
          </span>
        </div>
        <p>
          {localize('Reference:', 'المرجع:')} <strong className="font-mono">{submittedTx.transactionReference}</strong>
        </p>
        <p>
          {localize(
            'Your payment is now under verification by our finance team. It will be marked as paid once verified.',
            'دفعتك الآن قيد المراجعة لدى الفريق المالي، وسيتم تأكيد السداد فور التحقق.'
          )}
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid="receipt-upload-form"
      className="rounded-xl border p-4 space-y-3"
      style={{
        borderColor: 'var(--color-border)',
        backgroundColor: 'var(--color-surface)',
      }}
    >
      <div className="flex items-center gap-2 text-sm font-bold">
        <FileUp className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
        <span>
          {localize('Upload Transfer Receipt & Reference', 'إرفاق إيصال التحويل ورقم المرجع')}
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <label className="space-y-1">
          <span className="block font-semibold">
            {localize('Transaction Reference *', 'رقم المرجع / العملية *')}
          </span>
          <input
            type="text"
            required
            value={transactionReference}
            onChange={(e) => setTransactionReference(e.target.value)}
            placeholder="TX-2026-998811"
            className="w-full rounded-lg border px-3 py-2 font-mono"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          />
        </label>

        <label className="space-y-1">
          <span className="block font-semibold">
            {localize('Sender Account / Wallet *', 'رقم حساب / محفظة المحول *')}
          </span>
          <input
            type="text"
            required
            value={payerAccount}
            onChange={(e) => setPayerAccount(e.target.value)}
            placeholder="777123456"
            className="w-full rounded-lg border px-3 py-2 font-mono"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          />
        </label>

        <label className="space-y-1">
          <span className="block font-semibold">
            {localize('Sender Full Name *', 'اسم المحول *')}
          </span>
          <input
            type="text"
            required
            value={payerName}
            onChange={(e) => setPayerName(e.target.value)}
            placeholder={localize('Sender name', 'اسم المرسل')}
            className="w-full rounded-lg border px-3 py-2"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          />
        </label>
      </div>

      <label className="block space-y-1 text-xs">
        <span className="block font-semibold">
          {localize('Transfer Slip (JPEG, PNG, WEBP, or PDF — max 5MB) *', 'صورة الإيصال (JPEG, PNG, WEBP, PDF — حد أقصى 5 ميجابايت) *')}
        </span>
        <input
          type="file"
          required
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full rounded-lg border p-2 text-xs"
          style={{
            backgroundColor: 'var(--color-bg)',
            borderColor: 'var(--color-border)',
          }}
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--color-muted)' }}>
          <ShieldCheck className="h-3.5 w-3.5" />
          {localize(
            'Verified manually by finance staff before settlement',
            'تتم مراجعته يدوياً من الفريق المالي قبل اعتماد الدفع'
          )}
        </span>

        <button
          type="submit"
          disabled={submitting}
          className="theme-btn px-5 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          {submitting
            ? localize('Uploading...', 'جاري الرفع...')
            : localize('Submit Receipt for Verification', 'إرسال الإيصال للتحقق')}
        </button>
      </div>
    </form>
  );
}
