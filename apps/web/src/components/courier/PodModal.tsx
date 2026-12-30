import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, KeyRound, PenTool, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';

interface PodModalProps {
  orderNumber: string;
  currency: string;
  codDueMinor: number;
  onClose: () => void;
  onSubmitJson: (payload: {
    podType: 'otp' | 'signature';
    otp?: string;
    signatureData?: string;
    codCollectedMinor?: number;
  }) => Promise<void>;
  onSubmitPhoto: (formData: FormData) => Promise<void>;
}

export function PodModal({
  orderNumber,
  currency,
  codDueMinor,
  onClose,
  onSubmitJson,
  onSubmitPhoto,
}: PodModalProps) {
  const { localize, formatPrice } = useI18n();
  const [podType, setPodType] = useState<'otp' | 'signature' | 'photo'>('otp');
  const [otp, setOtp] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [codMajorInput, setCodMajorInput] = useState(() =>
    codDueMinor > 0 ? (codDueMinor / 100).toFixed(2) : ''
  );
  const [hasSignature, setHasSignature] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (podType !== 'signature' || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
    }
  }, [podType]);

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pos = getPointerPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    setHasSignature(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pos = getPointerPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearSignature = () => {
    if (!canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    setHasSignature(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let codCollectedMinor: number | undefined;
    if (codDueMinor > 0) {
      const parsed = Number(codMajorInput);
      if (Number.isNaN(parsed) || parsed < 0) {
        setError(localize('Enter valid COD amount collected.', 'أدخل مبلغ الدفع عند الاستلام بشكل صحيح.'));
        return;
      }
      codCollectedMinor = Math.round(parsed * 100);
    }

    setSubmitting(true);
    try {
      if (podType === 'otp') {
        if (!/^\d{6}$/.test(otp.trim())) {
          throw new Error(localize('Enter the 6-digit OTP from the customer.', 'أدخل رمز التحقق المكون من 6 أرقام من العميل.'));
        }
        await onSubmitJson({
          podType: 'otp',
          otp: otp.trim(),
          codCollectedMinor,
        });
      } else if (podType === 'signature') {
        if (!hasSignature || !canvasRef.current) {
          throw new Error(localize('Customer signature is required.', 'توقيع العميل مطلوب.'));
        }
        const signatureData = canvasRef.current.toDataURL('image/png');
        await onSubmitJson({
          podType: 'signature',
          signatureData,
          codCollectedMinor,
        });
      } else {
        if (!photoFile) {
          throw new Error(localize('Please select or capture a POD photo.', 'يرجى التقاط أو اختيار صورة إثبات التسليم.'));
        }
        const fd = new FormData();
        fd.append('podType', 'photo');
        if (codCollectedMinor !== undefined) {
          fd.append('codCollectedMinor', String(codCollectedMinor));
        }
        fd.append('file', photoFile);
        await onSubmitPhoto(fd);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : localize('Failed to submit Proof of Delivery', 'فشل إرسال إثبات التسليم')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-3 sm:p-4">
      <div
        className="theme-card w-full max-w-md rounded-2xl border p-5 space-y-4 max-h-[92vh] overflow-y-auto"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-teal-600" />
            {localize('Proof of Delivery', 'إثبات التسليم')} — {orderNumber}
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

        {/* Method Tabs */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setPodType('otp')}
            className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
              podType === 'otp' ? 'text-white' : ''
            }`}
            style={{
              backgroundColor: podType === 'otp' ? 'var(--color-primary)' : 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          >
            <KeyRound className="h-4 w-4" />
            {localize('OTP', 'الرمز')}
          </button>
          <button
            type="button"
            onClick={() => setPodType('signature')}
            className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
              podType === 'signature' ? 'text-white' : ''
            }`}
            style={{
              backgroundColor: podType === 'signature' ? 'var(--color-primary)' : 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          >
            <PenTool className="h-4 w-4" />
            {localize('Signature', 'التوقيع')}
          </button>
          <button
            type="button"
            onClick={() => setPodType('photo')}
            className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
              podType === 'photo' ? 'text-white' : ''
            }`}
            style={{
              backgroundColor: podType === 'photo' ? 'var(--color-primary)' : 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          >
            <Camera className="h-4 w-4" />
            {localize('Photo', 'صورة')}
          </button>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {codDueMinor > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-amber-950">
              <div className="text-xs font-bold">
                {localize('Cash on Delivery Due', 'المبلغ المطلوب تحصيله نقداً')}:{' '}
                {formatPrice(codDueMinor, currency)}
              </div>
              <label className="block text-xs font-medium">
                {localize(`Collected Amount (${currency})`, `المبلغ المحصل (${currency})`)}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={codMajorInput}
                onChange={(e) => setCodMajorInput(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-slate-900"
              />
            </div>
          )}

          {podType === 'otp' && (
            <div className="space-y-1.5">
              <label className="block text-sm font-medium">
                {localize('6-Digit Customer Delivery OTP', 'رمز التسليم المكون من 6 أرقام')}
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="w-full min-h-[48px] rounded-xl border px-4 text-center text-xl font-mono tracking-widest"
                style={{
                  borderColor: 'var(--color-border)',
                  backgroundColor: 'var(--color-bg)',
                }}
              />
            </div>
          )}

          {podType === 'signature' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">
                  {localize('Sign Inside Box', 'التوقيع داخل الإطار')}
                </span>
                <button
                  type="button"
                  onClick={clearSignature}
                  className="min-h-[44px] inline-flex items-center gap-1 rounded-lg border px-3 text-xs font-medium"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {localize('Clear', 'مسح')}
                </button>
              </div>
              <canvas
                ref={canvasRef}
                width={360}
                height={160}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                className="w-full touch-none rounded-xl border bg-white cursor-crosshair"
                style={{ borderColor: 'var(--color-border)' }}
              />
            </div>
          )}

          {podType === 'photo' && (
            <div className="space-y-2">
              <label className="block text-sm font-medium">
                {localize('Capture or Upload Delivery Photo', 'التقاط أو رفع صورة التسليم')}
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                className="w-full min-h-[44px] rounded-xl border p-2 text-sm"
                style={{ borderColor: 'var(--color-border)' }}
              />
              {photoFile && (
                <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                  {photoFile.name} ({Math.round(photoFile.size / 1024)} KB)
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="theme-btn w-full min-h-[48px] text-sm font-bold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {submitting
              ? localize('Submitting POD...', 'جاري تأكيد التسليم...')
              : localize('Confirm Delivery (POD)', 'تأكيد التسليم')}
          </button>
        </form>
      </div>
    </div>
  );
}
