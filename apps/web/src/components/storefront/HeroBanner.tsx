import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { resolveApiUrl, type BannerDTO } from '../../lib/api';

interface HeroBannerProps {
  banners: BannerDTO[];
  variant: 'hero' | 'mid' | 'promo_strip';
}

export function HeroBanner({ banners, variant }: HeroBannerProps) {
  const { dir, localize } = useI18n();
  const ArrowIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  if (banners.length === 0) return null;

  if (variant === 'promo_strip') {
    const b = banners[0]!;
    return (
      <section
        className="rounded-xl border px-4 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-3"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
        }}
      >
        <div className="flex items-center gap-2.5 text-sm">
          {b.imageFileId ? (
            <img
              src={resolveApiUrl(`/api/v1/files/${b.imageFileId}`)}
              alt={localize(b.titleEn, b.titleAr)}
              className="h-7 w-10 rounded object-cover border shrink-0"
              style={{ borderColor: 'var(--color-border)' }}
            />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--color-accent)' }} />
          )}
          <div>
            <span className="font-bold">{localize(b.titleEn, b.titleAr)}</span>
            {(b.subtitleEn || b.subtitleAr) && (
              <span className="ms-2 text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
                {localize(b.subtitleEn, b.subtitleAr)}
              </span>
            )}
          </div>
        </div>
        {(b.ctaTextEn || b.ctaTextAr) && (
          <a
            href={b.ctaUrl ?? '#categories'}
            className="theme-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--color-accent)' }}
          >
            <span>{localize(b.ctaTextEn, b.ctaTextAr)}</span>
            <ArrowIcon className="h-3.5 w-3.5" />
          </a>
        )}
      </section>
    );
  }

  const primary = banners[0]!;
  const isHero = variant === 'hero';
  const hasImage = Boolean(primary.imageFileId);

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border ${
        isHero ? 'p-6 sm:p-10 lg:p-14' : 'p-6 sm:p-8'
      }`}
      style={{
        background: isHero
          ? 'linear-gradient(135deg, var(--color-primary) 0%, var(--color-secondary) 100%)'
          : 'var(--color-surface)',
        borderColor: 'var(--color-border)',
        color: isHero || hasImage ? '#ffffff' : 'var(--color-text)',
      }}
    >
      {hasImage && (
        <>
          <img
            src={resolveApiUrl(`/api/v1/files/${primary.imageFileId}`)}
            alt={localize(primary.titleEn, primary.titleAr)}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(135deg, rgba(15, 23, 42, 0.78) 0%, rgba(15, 23, 42, 0.45) 100%)',
            }}
          />
        </>
      )}
      <div className="relative z-10 max-w-2xl space-y-3 sm:space-y-4">
        <h1 className={isHero ? 'text-2xl sm:text-4xl font-extrabold leading-tight' : 'text-xl sm:text-2xl font-bold'}>
          {localize(primary.titleEn, primary.titleAr)}
        </h1>
        {(primary.subtitleEn || primary.subtitleAr) && (
          <p
            className="text-sm sm:text-base leading-relaxed"
            style={{ color: isHero || hasImage ? 'rgba(255,255,255,0.88)' : 'var(--color-muted)' }}
          >
            {localize(primary.subtitleEn, primary.subtitleAr)}
          </p>
        )}
        {(primary.ctaTextEn || primary.ctaTextAr) && (
          <div className="pt-2">
            <a
              href={primary.ctaUrl ?? '#catalog-section'}
              className="theme-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold transition hover:opacity-90"
              style={{
                backgroundColor: isHero || hasImage ? '#ffffff' : 'var(--color-primary)',
                color: isHero || hasImage ? 'var(--color-secondary)' : '#ffffff',
              }}
            >
              <span>{localize(primary.ctaTextEn, primary.ctaTextAr)}</span>
              <ArrowIcon className="h-4 w-4" />
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
