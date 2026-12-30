import { useState } from 'react';
import { Crosshair, MapPin, Navigation, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { PinSource } from './types';

interface MapPinPickerProps {
  latitude: number | null;
  longitude: number | null;
  pinSource: PinSource;
  centerLat?: number | null;
  centerLng?: number | null;
  onChange: (next: {
    latitude: number | null;
    longitude: number | null;
    pinSource: PinSource;
  }) => void;
}

export function MapPinPicker({
  latitude,
  longitude,
  pinSource,
  centerLat,
  centerLng,
  onChange,
}: MapPinPickerProps) {
  const { localize } = useI18n();
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'requesting' | 'error'>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);

  const baseLat = centerLat ?? 15.3352;
  const baseLng = centerLng ?? 44.191;
  const span = 0.16; // ~17km viewport span around branch center

  // Opt-in GPS ONLY on explicit user button click (never watchPosition or background polling)
  const handleUseMyLocation = () => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error');
      setGpsError(
        localize(
          'Geolocation is not supported by your browser. You can place a pin manually below.',
          'متصفحك لا يدعم تحديد الموقع الجغرافي. يمكنك تحديد الدبوس يدوياً أدناه.'
        )
      );
      return;
    }

    setGpsStatus('requesting');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus('idle');
        onChange({
          latitude: Math.round(pos.coords.latitude * 1_000_000) / 1_000_000,
          longitude: Math.round(pos.coords.longitude * 1_000_000) / 1_000_000,
          pinSource: 'gps',
        });
      },
      (err) => {
        setGpsStatus('error');
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            localize(
              'Location permission was denied. Checkout remains fully available using manual pin or address fields.',
              'تم رفض إذن الموقع. يمكنك إكمال الطلب باستخدام الدبوس اليدوي أو حقول العنوان.'
            )
          );
        } else {
          setGpsError(
            localize(
              'Could not determine current location. Please select a pin on the map manually.',
              'تعذر تحديد موقعك الحالي. يرجى تحديد الموقع يدوياً على الخريطة.'
            )
          );
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  };

  const handleMapCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const nextLat = baseLat + (0.5 - relY) * span;
    const nextLng = baseLng + (relX - 0.5) * span;
    setGpsError(null);
    onChange({
      latitude: Math.round(nextLat * 1_000_000) / 1_000_000,
      longitude: Math.round(nextLng * 1_000_000) / 1_000_000,
      pinSource: 'manual',
    });
  };

  const pinPercentX =
    longitude !== null
      ? Math.max(4, Math.min(96, ((longitude - baseLng) / span + 0.5) * 100))
      : 50;
  const pinPercentY =
    latitude !== null
      ? Math.max(4, Math.min(96, (0.5 - (latitude - baseLat) / span) * 100))
      : 50;

  return (
    <div
      className="rounded-xl border p-4 space-y-3"
      style={{
        borderColor: 'var(--color-border)',
        backgroundColor: 'var(--color-surface)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold">
          <MapPin className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
          <span>
            {localize(
              'Optional Delivery Map Pin (GPS or Manual)',
              'دبوس الموقع على الخريطة (اختياري: GPS أو يدوي)'
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="gps-optin-btn"
            disabled={gpsStatus === 'requesting'}
            onClick={handleUseMyLocation}
            className="theme-btn inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
            style={{
              borderColor: 'var(--color-primary)',
              color: 'var(--color-primary)',
              backgroundColor: 'var(--color-bg)',
            }}
          >
            <Navigation className="h-3.5 w-3.5" />
            <span>
              {gpsStatus === 'requesting'
                ? localize('Locating...', 'جاري التحديد...')
                : localize('Use my current location', 'تحديد موقعي الحالي')}
            </span>
          </button>

          {pinSource !== 'none' && (
            <button
              type="button"
              onClick={() => {
                setGpsError(null);
                onChange({ latitude: null, longitude: null, pinSource: 'none' });
              }}
              className="theme-btn inline-flex items-center gap-1 border px-2.5 py-1.5 text-xs"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{localize('Clear Pin', 'مسح الدبوس')}</span>
            </button>
          )}
        </div>
      </div>

      {gpsError && (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          {gpsError}
        </div>
      )}

      {/* Interactive Manual Map-Pin Canvas */}
      <div
        role="button"
        tabIndex={0}
        aria-label={localize('Click on map to set delivery pin', 'انقر على الخريطة لتحديد موقع التوصيل')}
        data-testid="manual-map-canvas"
        onClick={handleMapCanvasClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onChange({
              latitude: Math.round(baseLat * 1_000_000) / 1_000_000,
              longitude: Math.round(baseLng * 1_000_000) / 1_000_000,
              pinSource: 'manual',
            });
          }
        }}
        className="relative h-44 w-full cursor-crosshair overflow-hidden rounded-lg border select-none"
        style={{
          borderColor: 'var(--color-border)',
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.18) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          backgroundColor: 'var(--color-bg)',
        }}
      >
        {/* Branch center marker */}
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none"
          style={{ left: '50%', top: '50%' }}
        >
          <span className="h-3 w-3 rounded-full border-2 border-white bg-slate-500 shadow" />
          <span className="mt-0.5 rounded bg-slate-700/80 px-1.5 py-0.5 text-[10px] text-white">
            {localize('Branch', 'الفرع')}
          </span>
        </div>

        {/* Selected Customer Pin */}
        {latitude !== null && longitude !== null && pinSource !== 'none' && (
          <div
            className="absolute -translate-x-1/2 -translate-y-full pointer-events-none flex flex-col items-center"
            style={{ left: `${pinPercentX}%`, top: `${pinPercentY}%` }}
          >
            <MapPin
              className="h-7 w-7 drop-shadow"
              style={{ color: 'var(--color-primary)' }}
              fill="currentColor"
            />
          </div>
        )}

        <div
          className="absolute bottom-2 inset-x-2 flex items-center justify-between text-[11px] pointer-events-none"
          style={{ color: 'var(--color-muted)' }}
        >
          <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-white/80 dark:bg-slate-900/80">
            <Crosshair className="h-3 w-3" />
            {localize('Click anywhere to place pin', 'انقر في أي مكان لتثبيت الدبوس')}
          </span>
          {pinSource !== 'none' && (
            <span className="rounded px-2 py-0.5 font-semibold bg-white/80 dark:bg-slate-900/80">
              {pinSource === 'gps' ? 'GPS' : localize('Manual Pin', 'دبوس يدوي')}
            </span>
          )}
        </div>
      </div>

      {/* Direct Coordinate Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="block font-semibold" style={{ color: 'var(--color-muted)' }}>
            {localize('Latitude', 'خط العرض')}
          </span>
          <input
            type="number"
            step="0.000001"
            min={-90}
            max={90}
            value={latitude ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (!raw) {
                onChange({ latitude: null, longitude, pinSource: 'none' });
                return;
              }
              const val = Number(raw);
              if (Number.isFinite(val)) {
                onChange({
                  latitude: val,
                  longitude: longitude ?? baseLng,
                  pinSource: 'manual',
                });
              }
            }}
            placeholder={String(baseLat)}
            className="w-full rounded-lg border px-3 py-1.5 font-mono"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          />
        </label>

        <label className="space-y-1">
          <span className="block font-semibold" style={{ color: 'var(--color-muted)' }}>
            {localize('Longitude', 'خط الطول')}
          </span>
          <input
            type="number"
            step="0.000001"
            min={-180}
            max={180}
            value={longitude ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (!raw) {
                onChange({ latitude, longitude: null, pinSource: 'none' });
                return;
              }
              const val = Number(raw);
              if (Number.isFinite(val)) {
                onChange({
                  latitude: latitude ?? baseLat,
                  longitude: val,
                  pinSource: 'manual',
                });
              }
            }}
            placeholder={String(baseLng)}
            className="w-full rounded-lg border px-3 py-1.5 font-mono"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
            }}
          />
        </label>
      </div>
    </div>
  );
}
