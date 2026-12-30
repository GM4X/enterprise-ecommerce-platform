import { Layers } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { CategoryDTO } from '../../lib/api';

interface CategoryGridProps {
  categories: CategoryDTO[];
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
}

export function CategoryGrid({
  categories,
  selectedCategoryId,
  onSelectCategory,
}: CategoryGridProps) {
  const { t, localize } = useI18n();

  if (categories.length === 0) return null;

  return (
    <section id="categories" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2">
          <Layers className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
          <span>{t.storefront.categoriesTitle}</span>
        </h2>
        {selectedCategoryId && (
          <button
            type="button"
            onClick={() => onSelectCategory('')}
            className="text-xs font-semibold hover:underline"
            style={{ color: 'var(--color-primary)' }}
          >
            {t.storefront.allCategories}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {categories.map((cat) => {
          const isSelected = selectedCategoryId === cat.id;
          return (
            <div
              key={cat.id}
              className="theme-card rounded-xl border p-4 transition"
              style={{
                borderColor: isSelected ? 'var(--color-primary)' : 'var(--color-border)',
              }}
            >
              <button
                type="button"
                onClick={() => onSelectCategory(isSelected ? '' : cat.id)}
                className="w-full text-start"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-base">{localize(cat.nameEn, cat.nameAr)}</span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: isSelected ? 'var(--color-primary)' : 'var(--color-bg)',
                      color: isSelected ? '#ffffff' : 'var(--color-muted)',
                    }}
                  >
                    {cat.children?.length ?? 0}
                  </span>
                </div>
                {(cat.descriptionEn || cat.descriptionAr) && (
                  <p className="mt-1 text-xs line-clamp-2" style={{ color: 'var(--color-muted)' }}>
                    {localize(cat.descriptionEn, cat.descriptionAr)}
                  </p>
                )}
              </button>

              {cat.children && cat.children.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {cat.children.map((sub) => {
                    const subSelected = selectedCategoryId === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => onSelectCategory(subSelected ? '' : sub.id)}
                        className="theme-btn border px-2.5 py-1 text-xs font-medium transition"
                        style={{
                          borderColor: subSelected ? 'var(--color-primary)' : 'var(--color-border)',
                          backgroundColor: subSelected ? 'var(--color-primary)' : 'var(--color-bg)',
                          color: subSelected ? '#ffffff' : 'var(--color-text)',
                        }}
                      >
                        {localize(sub.nameEn, sub.nameAr)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
