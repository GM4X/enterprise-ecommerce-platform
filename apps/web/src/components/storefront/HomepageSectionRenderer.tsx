import type { ReactNode } from 'react';
import { Clock, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { ProductDTO } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { HeroBanner } from './HeroBanner';
import { CategoryGrid } from './CategoryGrid';
import { ProductCard } from './ProductCard';

interface HomepageSectionRendererProps {
  featuredProducts: ProductDTO[];
  catalogSection: ReactNode;
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
}

export function HomepageSectionRenderer({
  featuredProducts,
  catalogSection,
  selectedCategoryId,
  onSelectCategory,
}: HomepageSectionRendererProps) {
  const { t, localize } = useI18n();
  const { banners, categoryTree, businessProfile, tokens } = useTheme();

  const heroBanners = banners.filter((b) => b.placement === 'hero');
  const promoBanners = banners.filter((b) => b.placement === 'promo_strip');
  const midBanners = banners.filter((b) => b.placement === 'mid');

  const renderSection = (key: string): ReactNode => {
    switch (key) {
      case 'hero':
        return <HeroBanner key="hero" banners={heroBanners} variant="hero" />;

      case 'promo_strip':
        return <HeroBanner key="promo_strip" banners={promoBanners} variant="promo_strip" />;

      case 'categories':
        return (
          <CategoryGrid
            key="categories"
            categories={categoryTree}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={onSelectCategory}
          />
        );

      case 'featured_products':
        if (featuredProducts.length === 0) return null;
        return (
          <section key="featured_products" id="featured-products" className="space-y-4">
            <h2 className="text-lg sm:text-xl font-bold">{t.storefront.featuredTitle}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {featuredProducts.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </section>
        );

      case 'mid_banner':
        return <HeroBanner key="mid_banner" banners={midBanners} variant="mid" />;

      case 'new_arrivals':
        return (
          <div key="new_arrivals" id="new-arrivals">
            {catalogSection}
          </div>
        );

      case 'policies':
        if (!businessProfile) return null;
        return (
          <section
            key="policies"
            className="theme-card rounded-2xl border p-6 space-y-4"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
              <span>{t.storefront.policiesTitle}</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div className="space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5">
                  <Clock className="h-4 w-4" style={{ color: 'var(--color-accent)' }} />
                  <span>{t.storefront.workingHours}</span>
                </div>
                <div className="flex flex-wrap gap-2" style={{ color: 'var(--color-muted)' }}>
                  {Object.entries(businessProfile.workingHours).map(([day, hrs]) => (
                    <span
                      key={day}
                      className="rounded border px-2 py-0.5 text-xs"
                      style={{ borderColor: 'var(--color-border)' }}
                    >
                      <strong className="uppercase">{day}:</strong> <span dir="ltr">{hrs}</span>
                    </span>
                  ))}
                </div>
              </div>
              <div className="space-y-1" style={{ color: 'var(--color-muted)' }}>
                <div>
                  <strong style={{ color: 'var(--color-text)' }}>
                    {localize(businessProfile.nameEn, businessProfile.nameAr)}:
                  </strong>{' '}
                  {localize(businessProfile.addressEn, businessProfile.addressAr)}
                </div>
                {businessProfile.supportEmail && <div>{businessProfile.supportEmail}</div>}
              </div>
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <div className="space-y-10">
      {tokens.sectionOrder.map((sectionKey) => renderSection(sectionKey))}
    </div>
  );
}
