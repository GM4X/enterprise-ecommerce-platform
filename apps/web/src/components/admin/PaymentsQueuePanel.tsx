import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, Save, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

interface PaymentReceiptInfo {
  id?: string;
  uploadedFileId?: string;
  uploaded_file_id?: string;
  originalFilename?: string;
  original_filename?: string;
}

interface PaymentTxFields {
  id: string;
  orderId?: string;
  order_id?: string;
  orderNumber?: string;
  order_number?: string;
  providerCode?: string;
  provider_code?: string;
  status: string;
  amountMinor?: number;
  amount_minor?: number;
  currency: string;
  transactionReference?: string | null;
  transaction_reference?: string | null;
  payerName?: string | null;
  payer_name?: string | null;
  payerAccount?: string | null;
  payer_account?: string | null;
  receiptFileId?: string | null;
  receipt_file_id?: string | null;
  receipts?: PaymentReceiptInfo[];
}

interface PendingPaymentItem extends Partial<PaymentTxFields> {
  transaction?: PaymentTxFields;
  orderNumber?: string;
  order_number?: string;
  branchId?: string;
  customerName?: string | null;
  paymentMethodNameEn?: string;
  paymentMethodNameAr?: string;
  receipts?: PaymentReceiptInfo[];
}

interface NormalizedPendingPayment {
  txId: string;
  orderNumber: string;
  customerName: string | null;
  methodName: string;
  providerCode: string;
  status: string;
  amountMinor: number;
  currency: string;
  transactionReference: string;
  payerName: string;
  payerAccount: string;
  receipts: Array<{ fileId: string; filename: string }>;
}

interface PaymentMethodRow {
  id: string;
  code: string;
  nameEn?: string;
  name_en?: string;
  nameAr?: string;
  name_ar?: string;
  mode: string;
  accountNumber?: string | null;
  account_number?: string | null;
  accountHolderName?: string | null;
  account_holder_name?: string | null;
  isActive?: boolean | number;
  is_active?: boolean | number;
}

export function PaymentsQueuePanel() {
  const { localize, formatPrice } = useI18n();
  const { hasPermission } = useAuth();
  const canConfigurePayments = hasPermission('payments:configure');
  const localizeRef = useRef(localize);
  localizeRef.current = localize;

  const [rawPending, setRawPending] = useState<PendingPaymentItem[]>([]);
  const [methods, setMethods] = useState<PaymentMethodRow[]>([]);
  const [methodDrafts, setMethodDrafts] = useState<Record<string, { accountNumber: string; accountHolderName: string }>>({});
  const [expectedRefByTx, setExpectedRefByTx] = useState<Record<string, string>>({});
  const [noteByTx, setNoteByTx] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [pRes, mRes] = await Promise.all([
        apiFetch<{
          items?: PendingPaymentItem[];
          transactions?: PendingPaymentItem[];
          payments?: PendingPaymentItem[];
        }>('/api/v1/admin/payments/pending'),
        apiFetch<{ paymentMethods?: PaymentMethodRow[]; methods?: PaymentMethodRow[] }>(
          '/api/v1/admin/payment-methods'
        ).catch(() => ({ paymentMethods: [] as PaymentMethodRow[], methods: undefined })),
      ]);
      setRawPending(pRes.items ?? pRes.transactions ?? pRes.payments ?? []);
      const loadedMethods = mRes.paymentMethods ?? mRes.methods ?? [];
      setMethods(loadedMethods);
      const drafts: Record<string, { accountNumber: string; accountHolderName: string }> = {};
      for (const m of loadedMethods) {
        drafts[m.id] = {
          accountNumber: m.accountNumber ?? m.account_number ?? '',
          accountHolderName: m.accountHolderName ?? m.account_holder_name ?? '',
        };
      }
      setMethodDrafts(drafts);
    } catch (err) {
      const parsed = formatApiError(err, localizeRef.current);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pending: NormalizedPendingPayment[] = rawPending
    .map((item) => {
      const tx = item.transaction ?? (item as PaymentTxFields);
      const txId = tx.id;
      if (!txId) return null;

      const receiptList = item.receipts ?? tx.receipts ?? [];
      const receipts = receiptList
        .map((r) => {
          const fileId = r.uploadedFileId ?? r.uploaded_file_id;
          if (!fileId) return null;
          return {
            fileId,
            filename: r.originalFilename ?? r.original_filename ?? 'receipt',
          };
        })
        .filter((r): r is { fileId: string; filename: string } => r !== null);

      const fallbackFileId = tx.receiptFileId ?? tx.receipt_file_id ?? null;
      if (receipts.length === 0 && fallbackFileId) {
        receipts.push({ fileId: fallbackFileId, filename: 'receipt' });
      }

      const providerCode = tx.providerCode ?? tx.provider_code ?? '';
      const methodName =
        item.paymentMethodNameEn || item.paymentMethodNameAr
          ? localize(item.paymentMethodNameEn, item.paymentMethodNameAr)
          : providerCode;

      return {
        txId,
        orderNumber:
          item.orderNumber ??
          item.order_number ??
          tx.orderNumber ??
          tx.order_number ??
          tx.orderId ??
          tx.order_id ??
          txId,
        customerName: item.customerName ?? null,
        methodName,
        providerCode,
        status: tx.status,
        amountMinor: Number(tx.amountMinor ?? tx.amount_minor ?? 0),
        currency: tx.currency ?? 'USD',
        transactionReference: tx.transactionReference ?? tx.transaction_reference ?? '',
        payerName: tx.payerName ?? tx.payer_name ?? item.customerName ?? '',
        payerAccount: tx.payerAccount ?? tx.payer_account ?? '',
        receipts,
      };
    })
    .filter((entry): entry is NormalizedPendingPayment => entry !== null);

  const handleVerify = async (txId: string, decision: 'approve' | 'decline') => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/payments/${txId}/verify`, {
        method: 'POST',
        body: {
          decision,
          expected_reference: expectedRefByTx[txId] || undefined,
          note: noteByTx[txId] || undefined,
          reason: decision === 'decline' ? (noteByTx[txId] || 'Verification declined') : undefined,
        },
      });
      await load();
      setSuccess(
        decision === 'approve'
          ? localize('Payment transfer approved and settled.', 'تم اعتماد الحوالة المالية وتسوية الدفع.')
          : localize('Payment transfer declined.', 'تم رفض الحوالة المالية.')
      );
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const toggleMethod = async (m: PaymentMethodRow) => {
    const active = Boolean(m.isActive ?? m.is_active);
    try {
      await apiFetch(`/api/v1/admin/payment-methods/${m.id}`, {
        method: 'PUT',
        body: { isActive: !active, is_active: !active },
      });
      await load();
      setSuccess(localize('Payment method updated.', 'تم تحديث وسيلة الدفع.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const saveMethodDetails = async (m: PaymentMethodRow) => {
    const draft = methodDrafts[m.id];
    if (!draft) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/payment-methods/${m.id}`, {
        method: 'PUT',
        body: {
          accountNumber: draft.accountNumber.trim() || null,
          accountHolderName: draft.accountHolderName.trim() || null,
        },
      });
      await load();
      setSuccess(localize('Wallet/bank account details saved.', 'تم حفظ بيانات الحساب/المحفظة بنجاح.'));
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
        title={localize('Manual Payment Verification Queue', 'قائمة مراجعة الحوالات والمدفوعات اليدوية')}
        subtitle={localize(
          'Receipts alone never settle orders. Finance staff must verify the transaction reference and approve.',
          'إرفاق الإيصال وحده لا يعتمد الدفع؛ يجب مطابقة رقم المرجع واعتماد الموظف المالي.'
        )}
      >
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
        ) : pending.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
            {localize('No manual transfers awaiting verification.', 'لا توجد حوالات بانتظار المراجعة حالياً.')}
          </p>
        ) : (
          <div className="space-y-3">
            {pending.map((entry) => (
              <div
                key={entry.txId}
                data-testid={`pending-payment-${entry.txId}`}
                className="rounded-xl border p-4 space-y-3"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {entry.orderNumber} —{' '}
                      <span>{entry.methodName}</span>{' '}
                      <span className="font-mono text-xs" style={{ color: 'var(--color-muted)' }}>
                        ({entry.providerCode} • {entry.status})
                      </span>
                    </div>
                    <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                      {localize('Tx Ref', 'المرجع')}:{' '}
                      <strong className="font-mono">{entry.transactionReference || 'N/A'}</strong> |{' '}
                      {localize('Payer', 'المرسل')}: {entry.payerName || '—'}{' '}
                      {entry.payerAccount ? `(${entry.payerAccount})` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold">
                      {formatPrice(entry.amountMinor, entry.currency)}
                    </span>
                    {entry.receipts.map((rec) => (
                      <a
                        key={rec.fileId}
                        href={`/api/v1/files/${rec.fileId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="theme-btn inline-flex items-center gap-1 border px-2.5 py-1 text-xs font-semibold"
                        style={{ borderColor: 'var(--color-border)' }}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {localize('View Receipt', 'عرض الإيصال')}
                      </a>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    placeholder={localize('Expected Tx Ref (optional check)', 'تأكيد رقم المرجع (اختياري)')}
                    value={expectedRefByTx[entry.txId] ?? ''}
                    onChange={(e) =>
                      setExpectedRefByTx({ ...expectedRefByTx, [entry.txId]: e.target.value })
                    }
                    className="rounded-lg border px-3 py-1.5 text-xs"
                    style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  />
                  <input
                    placeholder={localize('Verification note / decline reason', 'ملاحظة المراجعة / سبب الرفض')}
                    value={noteByTx[entry.txId] ?? ''}
                    onChange={(e) => setNoteByTx({ ...noteByTx, [entry.txId]: e.target.value })}
                    className="rounded-lg border px-3 py-1.5 text-xs"
                    style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  />
                  {hasPermission('payments:verify') && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`approve-payment-${entry.txId}`}
                        onClick={() => void handleVerify(entry.txId, 'approve')}
                        className="theme-btn inline-flex items-center gap-1 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {localize('Approve', 'اعتماد')}
                      </button>
                      <button
                        type="button"
                        data-testid={`decline-payment-${entry.txId}`}
                        onClick={() => void handleVerify(entry.txId, 'decline')}
                        className="theme-btn inline-flex items-center gap-1 bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                        {localize('Decline', 'رفض')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </PanelCard>

      {methods.length > 0 && (
        <PanelCard title={localize('Configured Payment Methods & Wallets', 'وسائل الدفع والمحافظ المفعّلة')}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {methods.map((m) => {
              const active = Boolean(m.isActive ?? m.is_active);
              const draft = methodDrafts[m.id] ?? {
                accountNumber: m.accountNumber ?? m.account_number ?? '',
                accountHolderName: m.accountHolderName ?? m.account_holder_name ?? '',
              };
              return (
                <div key={m.id} className="rounded-xl border p-3.5 text-sm space-y-2.5" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">
                        {localize(m.nameEn ?? m.name_en ?? m.code, m.nameAr ?? m.name_ar ?? m.code)}
                      </div>
                      <div className="text-xs font-mono" style={{ color: 'var(--color-muted)' }}>
                        {m.code} • {m.mode}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!canConfigurePayments}
                      onClick={() => void toggleMethod(m)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {active ? localize('Enabled', 'مفعل') : localize('Disabled', 'معطل')}
                    </button>
                  </div>
                  {m.mode !== 'cod' && canConfigurePayments && (
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-1">
                      <input
                        placeholder={localize('Account / Wallet Number', 'رقم الحساب / المحفظة')}
                        value={draft.accountNumber}
                        onChange={(e) =>
                          setMethodDrafts((prev) => ({
                            ...prev,
                            [m.id]: { ...draft, accountNumber: e.target.value },
                          }))
                        }
                        className="sm:col-span-2 rounded-lg border px-2.5 py-1.5 text-xs"
                        style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                      />
                      <input
                        placeholder={localize('Account Holder Name', 'اسم صاحب الحساب')}
                        value={draft.accountHolderName}
                        onChange={(e) =>
                          setMethodDrafts((prev) => ({
                            ...prev,
                            [m.id]: { ...draft, accountHolderName: e.target.value },
                          }))
                        }
                        className="sm:col-span-2 rounded-lg border px-2.5 py-1.5 text-xs"
                        style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                      />
                      <button
                        type="button"
                        onClick={() => void saveMethodDetails(m)}
                        className="theme-btn inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {localize('Save', 'حفظ')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </PanelCard>
      )}
    </div>
  );
}
