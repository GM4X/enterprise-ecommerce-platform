import { Mail, MapPin, Phone, Clock } from 'lucide-react';
import { useI18n } from '../../i18n';
import { resolveApiUrl } from '../../lib/api';
import { useTheme } from '../../lib/theme';

export function Footer() {
  const { locale, t, localize } = useI18n();
  const { businessProfile, branches, tokens } = useTheme();

  const layout = tokens.footerLayout;
  const brandName = businessProfile
    ? localize(businessProfile.nameEn, businessProfile.nameAr)
    : t.brandFallback;
  const tagline = businessProfile
    ? localize(businessProfile.taglineEn, businessProfile.taglineAr)
    : '';
  const address = businessProfile
    ? localize(businessProfile.addressEn, businessProfile.addressAr)
    : '';

  const policies = businessProfile?.policies ?? {};
  const terms = locale === 'ar' ? policies.terms_ar ?? policies.terms_en : policies.terms_en ?? policies.terms_ar;
  const returns = locale === 'ar' ? policies.returns_ar ?? policies.returns_en : policies.returns_en ?? policies.returns_ar;
  const privacy = locale === 'ar' ? policies.privacy_ar ?? policies.privacy_en : policies.privacy_en ?? policies.privacy_ar;

  const hoursEntries = Object.entries(businessProfile?.workingHours ?? {});

  if (layout === 'minimal') {
    return (
      <footer
        className="mt-16 border-t py-8 text-xs sm:text-sm"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-muted)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="font-semibold" style={{ color: 'var(--color-text)' }}>
            {brandName} — {new Date().getFullYear()} {t.footer.rights}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {businessProfile?.supportEmail && <span>{businessProfile.supportEmail}</span>}
            {businessProfile?.supportPhone && <span>{businessProfile.supportPhone}</span>}
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer
      className="mt-16 border-t py-12"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
        color: 'var(--color-text)',
      }}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div
          className={`grid gap-8 ${
            layout === 'centered'
              ? 'grid-cols-1 text-center max-w-2xl mx-auto'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
          }`}
        >
          {/* Identity */}
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              {businessProfile?.logoFileId && (
                <img
                  src={resolveApiUrl(`/api/v1/files/${businessProfile.logoFileId}`)}
                  alt={brandName}
                  className="h-10 w-10 rounded-lg border bg-white p-0.5 object-contain shrink-0"
                  style={{ borderColor: 'var(--color-border)' }}
                />
              )}
              <h3 className="text-base font-bold">{brandName}</h3>
            </div>
            {tagline && (
              <p className="text-sm leading-relaxed" style={{ color: 'var(--color-muted)' }}>
                {tagline}
              </p>
            )}
            {address && (
              <p className="inline-flex items-start gap-1.5 text-xs" style={{ color: 'var(--color-muted)' }}>
                <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>{address}</span>
              </p>
            )}
          </div>

          {/* Contact */}
          <div className="space-y-2">
            <h4 className="text-sm font-bold">{t.storefront.contactUs}</h4>
            <ul className="space-y-1.5 text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
              {businessProfile?.supportEmail && (
                <li className="flex items-center gap-2 justify-start">
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span>{businessProfile.supportEmail}</span>
                </li>
              )}
              {businessProfile?.supportPhone && (
                <li className="flex items-center gap-2 justify-start">
                  <Phone className="h-3.5 w-3.5 shrink-0" />
                  <span dir="ltr">{businessProfile.supportPhone}</span>
                </li>
              )}
              {businessProfile?.whatsappNumber && (
                <li className="flex items-center gap-2 justify-start">
                  <span>{t.footer.whatsapp}:</span>
                  <span dir="ltr">{businessProfile.whatsappNumber}</span>
                </li>
              )}
            </ul>
          </div>

          {/* Branches & Working Hours */}
          <div className="space-y-2">
            <h4 className="text-sm font-bold">{t.storefront.workingHours}</h4>
            <ul className="space-y-1 text-xs" style={{ color: 'var(--color-muted)' }}>
              {hoursEntries.map(([k, v]) => (
                <li key={k} className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span className="uppercase">{k}:</span>
                  <span dir="ltr">{v}</span>
                </li>
              ))}
              {branches.slice(0, 3).map((b) => (
                <li key={b.id}>
                  <strong>{localize(b.nameEn, b.nameAr)}</strong> — {b.governorate}
                </li>
              ))}
            </ul>
          </div>

          {/* Policies */}
          <div className="space-y-2">
            <h4 className="text-sm font-bold">{t.storefront.policies}</h4>
            <div className="space-y-2 text-xs" style={{ color: 'var(--color-muted)' }}>
              {terms && (
                <div>
                  <strong style={{ color: 'var(--color-text)' }}>{t.footer.terms}:</strong> {terms}
                </div>
              )}
              {returns && (
                <div>
                  <strong style={{ color: 'var(--color-text)' }}>{t.footer.returns}:</strong> {returns}
                </div>
              )}
              {privacy && (
                <div>
                  <strong style={{ color: 'var(--color-text)' }}>{t.footer.privacy}:</strong> {privacy}
                </div>
              )}
            </div>
          </div>
        </div>

        <div
          className="mt-10 border-t pt-6 text-center text-xs"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
        >
          © {new Date().getFullYear()} {brandName}. {t.footer.rights}
        </div>
      </div>
    </footer>
  );
}
