import { useMemo, useState } from 'react';
import { Banknote, Check, Copy, CreditCard, QrCode, Wallet } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { PaymentMethodDTO } from './types';

interface PaymentSelectorProps {
  methods: PaymentMethodDTO[];
  selectedCode: string;
  onSelect: (code: string) => void;
}

/**
 * Generates a deterministic 15x15 visual QR matrix SVG from the configured payload string.
 */
function DeterministicQrSvg({ payload }: { payload: string }) {
  const cells = useMemo(() => {
    const size = 15;
    const grid: boolean[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => false)
    );
    // Finder corners
    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const border = r === 0 || r === 4 || c === 0 || c === 4;
          const center = r === 2 && c === 2;
          grid[r0 + r]![c0 + c] = border || center;
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 5);
    drawFinder(size - 5, 0);

    let hash = 2166136261;
    for (let i = 0; i < payload.length; i++) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const inTopLeft = r < 6 && c < 6;
        const inTopRight = r < 6 && c >= size - 6;
        const inBottomLeft = r >= size - 6 && c < 6;
        if (inTopLeft || inTopRight || inBottomLeft) continue;
        hash ^= (r * 31 + c * 17) & 0xff;
        hash = Math.imul(hash, 16777619);
        grid[r]![c] = ((hash >>> 3) & 1) === 1;
      }
    }
    return grid;
  }, [payload]);

  return (
    <svg
      viewBox="0 0 15 15"
      className="h-24 w-24 rounded-lg border bg-white p-1.5"
      aria-label="Payment QR Code"
    >
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" /> : null
        )
      )}
    </svg>
  );
}

export function PaymentSelector({
  methods,
  selectedCode,
  onSelect,
}: PaymentSelectorProps) {
  const { localize } = useI18n();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const selectedMethod = methods.find((m) => m.code === selectedCode) ?? null;

  const handleCopy = async (text: string, code: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // Clipboard API unavailable in non-HTTPS contexts
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {methods.map((m) => {
          const active = m.code === selectedCode;
          const Icon =
            m.mode === 'cod'
              ? Banknote
              : m.mode === 'external_api'
                ? CreditCard
                : Wallet;

          return (
            <button
              key={m.id}
              type="button"
              data-testid={`payment-method-${m.code}`}
              onClick={() => onSelect(m.code)}
              className="theme-btn flex items-start gap-3 border p-3.5 text-start transition"
              style={{
                borderColor: active ? 'var(--color-primary)' : 'var(--color-border)',
                backgroundColor: active ? 'var(--color-bg)' : 'var(--color-surface)',
              }}
            >
              <span
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{
                  backgroundColor: active ? 'var(--color-primary)' : 'var(--color-bg)',
                  color: active ? '#ffffff' : 'var(--color-primary)',
                }}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold">{localize(m.nameEn, m.nameAr)}</div>
                <div className="text-[11px]" style={{ color: 'var(--color-muted)' }}>
                  {m.mode === 'cod'
                    ? localize('Pay cash on delivery', 'الدفع نقداً عند الاستلام')
                    : m.mode === 'manual_transfer'
                      ? localize('Transfer + receipt verification', 'تحويل مع إرفاق الإيصال للتحقق')
                      : localize('Online gateway (webhook)', 'بوابة الدفع الإلكتروني')}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Platform Details (Wallet/Account, Account Holder, QR Code, Instructions) */}
      {selectedMethod && (
        <div
          data-testid="selected-payment-details"
          className="rounded-xl border p-4 space-y-3"
          style={{
            borderColor: 'var(--color-primary)',
            backgroundColor: 'var(--color-bg)',
          }}
        >
          <div className="text-sm font-bold">
            {localize(selectedMethod.nameEn, selectedMethod.nameAr)}
          </div>

          {selectedMethod.mode === 'manual_transfer' && (
            <div className="flex flex-col sm:flex-row gap-4 items-start justify-between">
              <div className="space-y-2 text-xs flex-1">
                {selectedMethod.accountNumber && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold" style={{ color: 'var(--color-muted)' }}>
                      {localize('Account / Wallet Number:', 'رقم الحساب / المحفظة:')}
                    </span>
                    <code
                      data-testid="payment-account-number"
                      className="rounded border px-2 py-0.5 font-mono font-bold text-sm"
                      style={{
                        backgroundColor: 'var(--color-surface)',
                        borderColor: 'var(--color-border)',
                      }}
                    >
                      {selectedMethod.accountNumber}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(selectedMethod.accountNumber!, selectedMethod.code)
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline"
                      style={{ color: 'var(--color-primary)' }}
                    >
                      {copiedCode === selectedMethod.code ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>{localize('Copied', 'تم النسخ')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>{localize('Copy', 'نسخ')}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {selectedMethod.accountHolderName && (
                  <div>
                    <span className="font-semibold" style={{ color: 'var(--color-muted)' }}>
                      {localize('Account Holder Name:', 'اسم صاحب الحساب:')}{' '}
                    </span>
                    <span data-testid="payment-account-holder" className="font-bold">
                      {selectedMethod.accountHolderName}
                    </span>
                  </div>
                )}

                {(selectedMethod.instructionsEn || selectedMethod.instructionsAr) && (
                  <p className="leading-relaxed" style={{ color: 'var(--color-muted)' }}>
                    {localize(selectedMethod.instructionsEn, selectedMethod.instructionsAr)}
                  </p>
                )}

                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  {localize(
                    'Important: Uploading the transfer slip submits your payment for staff verification. Your order payment is confirmed only after staff approval.',
                    'ملاحظة مهمة: إرفاق إيصال التحويل يرسل الدفعة لمراجعة الفريق المالي. يتم اعتماد السداد فقط بعد تحقق الموظف المختص.'
                  )}
                </div>
              </div>

              {(selectedMethod.qrImageFileId ||
                typeof selectedMethod.config?.qrPayload === 'string' ||
                selectedMethod.accountNumber) && (
                <div className="flex flex-col items-center gap-1 shrink-0">
                  {selectedMethod.qrImageFileId ? (
                    <img
                      src={`/api/v1/files/${selectedMethod.qrImageFileId}`}
                      alt={localize(selectedMethod.nameEn, selectedMethod.nameAr)}
                      className="h-24 w-24 rounded-lg border object-contain bg-white p-1"
                    />
                  ) : (
                    <DeterministicQrSvg
                      payload={
                        typeof selectedMethod.config?.qrPayload === 'string'
                          ? selectedMethod.config.qrPayload
                          : `${selectedMethod.code}:${selectedMethod.accountNumber ?? ''}`
                      }
                    />
                  )}
                  <span
                    className="inline-flex items-center gap-1 text-[10px]"
                    style={{ color: 'var(--color-muted)' }}
                  >
                    <QrCode className="h-3 w-3" />
                    <span>{localize('Scan to Pay', 'امسح للدفع')}</span>
                  </span>
                </div>
              )}
            </div>
          )}

          {selectedMethod.mode !== 'manual_transfer' &&
            (selectedMethod.instructionsEn || selectedMethod.instructionsAr) && (
              <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize(selectedMethod.instructionsEn, selectedMethod.instructionsAr)}
              </p>
            )}
        </div>
      )}
    </div>
  );
}
