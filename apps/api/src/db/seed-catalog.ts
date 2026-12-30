import { nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from './client.js';
import { SEED_IDS } from './seed.js';
import { DEFAULT_THEME_TOKENS, type ThemeTokens } from '../services/theme.js';

export const CATALOG_SEED_IDS = {
  categories: {
    electronics: '40000000-0000-4000-8000-000000000001',
    smartphones: '40000000-0000-4000-8000-000000000002',
    audio: '40000000-0000-4000-8000-000000000003',
    fashion: '40000000-0000-4000-8000-000000000004',
    accessories: '40000000-0000-4000-8000-000000000005',
    homeLiving: '40000000-0000-4000-8000-000000000006',
  },
  products: {
    proPhone: '50000000-0000-4000-8000-000000000001',
    studioHeadphones: '50000000-0000-4000-8000-000000000002',
    smartWatch: '50000000-0000-4000-8000-000000000003',
    espressoMaker: '50000000-0000-4000-8000-000000000004',
    leatherSatchel: '50000000-0000-4000-8000-000000000005',
  },
  variants: {
    proPhone128Black: '60000000-0000-4000-8000-000000000001',
    proPhone256Gold: '60000000-0000-4000-8000-000000000002', // stock_qty = 1 on MAIN for last-unit concurrency
    studioHeadphonesMatte: '60000000-0000-4000-8000-000000000003',
    studioHeadphonesSilver: '60000000-0000-4000-8000-000000000004',
    smartWatch41mm: '60000000-0000-4000-8000-000000000005',
    smartWatch45mm: '60000000-0000-4000-8000-000000000006',
    espressoSteel: '60000000-0000-4000-8000-000000000007',
    espressoObsidian: '60000000-0000-4000-8000-000000000008',
    leatherSatchelTan: '60000000-0000-4000-8000-000000000009',
  },
  themes: {
    modern: '70000000-0000-4000-8000-000000000001',
    classic: '70000000-0000-4000-8000-000000000002',
    minimal: '70000000-0000-4000-8000-000000000003',
    editorial: '70000000-0000-4000-8000-000000000004',
  },
  themeVersions: {
    modernV1: '71000000-0000-4000-8000-000000000001',
    modernV2: '71000000-0000-4000-8000-000000000002',
  },
  banners: {
    hero1: '80000000-0000-4000-8000-000000000001',
    promo1: '80000000-0000-4000-8000-000000000002',
    mid1: '80000000-0000-4000-8000-000000000003',
  },
} as const;

export async function seedCatalog(db: DbClient): Promise<void> {
  const now = nowIso();

  await db.transaction(async (tx) => {
    // 1. Multi-level categories
    const categories = [
      {
        id: CATALOG_SEED_IDS.categories.electronics,
        parentId: null,
        slug: 'electronics',
        nameEn: 'Electronics',
        nameAr: 'الإلكترونيات',
        descEn: 'Flagship smartphones, audio gear, and smart wearables.',
        descAr: 'أحدث الهواتف الذكية والأجهزة الصوتية والساعات.',
        sortOrder: 1,
      },
      {
        id: CATALOG_SEED_IDS.categories.smartphones,
        parentId: CATALOG_SEED_IDS.categories.electronics,
        slug: 'smartphones',
        nameEn: 'Smartphones',
        nameAr: 'الهواتف الذكية',
        descEn: '5G flagships with official local warranty.',
        descAr: 'هواتف الجيل الخامس بضمان رسمي.',
        sortOrder: 2,
      },
      {
        id: CATALOG_SEED_IDS.categories.audio,
        parentId: CATALOG_SEED_IDS.categories.electronics,
        slug: 'audio',
        nameEn: 'Audio & Headphones',
        nameAr: 'الصوتيات والسماعات',
        descEn: 'Active noise cancelling and studio headphones.',
        descAr: 'سماعات عزل الضوضاء وسماعات الاستوديو.',
        sortOrder: 3,
      },
      {
        id: CATALOG_SEED_IDS.categories.fashion,
        parentId: null,
        slug: 'fashion',
        nameEn: 'Fashion & Leather',
        nameAr: 'الأزياء والجلديات',
        descEn: 'Handcrafted travel satchels and everyday essentials.',
        descAr: 'حقائب جلدية فاخرة ومستلزمات يومية.',
        sortOrder: 4,
      },
      {
        id: CATALOG_SEED_IDS.categories.accessories,
        parentId: CATALOG_SEED_IDS.categories.fashion,
        slug: 'accessories',
        nameEn: 'Accessories & Watches',
        nameAr: 'الإكسسوارات والساعات',
        descEn: 'Smart watches, straps, and leather goods.',
        descAr: 'ساعات ذكية وإكسسوارات جلدية.',
        sortOrder: 5,
      },
      {
        id: CATALOG_SEED_IDS.categories.homeLiving,
        parentId: null,
        slug: 'home-living',
        nameEn: 'Home & Espresso',
        nameAr: 'المنزل والقهوة',
        descEn: 'Specialty coffee brewers and home appliances.',
        descAr: 'أجهزة تحضير القهوة المختصة ومستلزمات المنزل.',
        sortOrder: 6,
      },
    ];

    for (const c of categories) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [c.id]);
      if (!exists) {
        await tx.run(
          `INSERT INTO categories (
            id, parent_id, slug, name_en, name_ar, description_en, description_ar,
            image_file_id, sort_order, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
          [c.id, c.parentId, c.slug, c.nameEn, c.nameAr, c.descEn, c.descAr, c.sortOrder, true, now, now]
        );
      }
    }

    await seedGeneralTradingCategoriesTx(tx, now);

    // 2. Products
    const products = [
      {
        id: CATALOG_SEED_IDS.products.proPhone,
        categoryId: CATALOG_SEED_IDS.categories.smartphones,
        slug: 'alnoor-pro-x1-smartphone',
        nameEn: 'Al-Noor Pro X1 Smartphone',
        nameAr: 'هاتف النور برو X1 الذكي',
        descEn: '6.7-inch AMOLED 120Hz display, triple 50MP camera system, and 5000mAh fast-charge battery.',
        descAr: 'شاشة AMOLED مقاس 6.7 بوصة بتردد 120 هرتز وكاميرا ثلاثية بدقة 50 ميجابكسل وبطارية 5000 مللي أمبير.',
        brand: 'Al-Noor Tech',
        baseSku: 'PRO-X1',
        isFeatured: true,
        weightGrams: 210,
      },
      {
        id: CATALOG_SEED_IDS.products.studioHeadphones,
        categoryId: CATALOG_SEED_IDS.categories.audio,
        slug: 'meridian-anc-studio-headphones',
        nameEn: 'Meridian ANC Studio Headphones',
        nameAr: 'سماعات ميريديان استوديو بعزل الضوضاء',
        descEn: '40-hour wireless battery, hybrid active noise cancellation, and lossless USB-C audio.',
        descAr: 'بطارية لاسلكية تدوم 40 ساعة مع عزل ضوضاء هجين وصوت نقي عبر USB-C.',
        brand: 'Meridian Audio',
        baseSku: 'MER-ANC',
        isFeatured: true,
        weightGrams: 290,
      },
      {
        id: CATALOG_SEED_IDS.products.smartWatch,
        categoryId: CATALOG_SEED_IDS.categories.accessories,
        slug: 'horizon-gt-smartwatch',
        nameEn: 'Horizon GT Smartwatch',
        nameAr: 'ساعة هورايزون GT الذكية',
        descEn: 'Sapphire glass, dual-band GPS, 10-day battery life, and Arabic/English notifications.',
        descAr: 'زجاج ياقوتي ونظام تحديد مواقع مزدوج وبطارية تدوم 10 أيام مع إشعارات عربية وإنجليزية.',
        brand: 'Horizon',
        baseSku: 'HRZ-GT',
        isFeatured: true,
        weightGrams: 65,
      },
      {
        id: CATALOG_SEED_IDS.products.espressoMaker,
        categoryId: CATALOG_SEED_IDS.categories.homeLiving,
        slug: 'barista-crest-espresso-machine',
        nameEn: 'Barista Crest Espresso Machine',
        nameAr: 'ماكينة إسبريسو باريستا كريست',
        descEn: '15-bar Italian pump, PID temperature control, and commercial steam wand.',
        descAr: 'مضخة إيطالية بقوة 15 بار وتحكم دقيق بالحرارة وعصا تبخير احترافية.',
        brand: 'Barista Crest',
        baseSku: 'BRC-ESP',
        isFeatured: false,
        weightGrams: 6400,
      },
      {
        id: CATALOG_SEED_IDS.products.leatherSatchel,
        categoryId: CATALOG_SEED_IDS.categories.fashion,
        slug: 'sanaa-heritage-leather-satchel',
        nameEn: 'Heritage Full-Grain Leather Satchel',
        nameAr: 'حقيبة جلدية فاخرة لحمل اللابتوب',
        descEn: 'Vegetable-tanned full-grain leather with padded 16-inch laptop sleeve and brass hardware.',
        descAr: 'جلد طبيعي مدبوغ نباتياً مع جيب مبطن للابتوب 16 بوصة وإكسسوارات نحاسية.',
        brand: 'Sanaa Craft',
        baseSku: 'SNC-BAG',
        isFeatured: true,
        weightGrams: 1150,
      },
    ];

    for (const p of products) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM products WHERE id = ?', [p.id]);
      if (!exists) {
        await tx.run(
          `INSERT INTO products (
            id, category_id, slug, name_en, name_ar, description_en, description_ar,
            brand, base_sku, status, is_featured, taxable, weight_grams, meta_json,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, '{}', ?, ?)`,
          [
            p.id,
            p.categoryId,
            p.slug,
            p.nameEn,
            p.nameAr,
            p.descEn,
            p.descAr,
            p.brand,
            p.baseSku,
            p.isFeatured,
            true,
            p.weightGrams,
            now,
            now,
          ]
        );
      }
    }

    // 3. Variants (each with independent SKU, barcode, price, weight, and branch stock)
    const variants = [
      {
        id: CATALOG_SEED_IDS.variants.proPhone128Black,
        productId: CATALOG_SEED_IDS.products.proPhone,
        sku: 'PRO-X1-128-BLK',
        barcode: '6291000001011',
        titleEn: '128GB / Obsidian Black',
        titleAr: '128 جيجابايت / أسود أوبسيديان',
        attrs: { storage: '128GB', color: 'Obsidian Black' },
        priceMinor: 49900,
        compareAtMinor: 54900,
        costMinor: 39000,
        weightGrams: 210,
        mainStock: 18,
        southStock: 12,
      },
      {
        id: CATALOG_SEED_IDS.variants.proPhone256Gold,
        productId: CATALOG_SEED_IDS.products.proPhone,
        sku: 'PRO-X1-256-GLD',
        barcode: '6291000001028',
        titleEn: '256GB / Desert Gold (Limited Last Unit)',
        titleAr: '256 جيجابايت / ذهبي صحراوي (إصدار محدود)',
        attrs: { storage: '256GB', color: 'Desert Gold' },
        priceMinor: 59900,
        compareAtMinor: 64900,
        costMinor: 45000,
        weightGrams: 215,
        mainStock: 1, // Exactly 1 unit on MAIN for last-unit concurrency testing
        southStock: 4,
      },
      {
        id: CATALOG_SEED_IDS.variants.studioHeadphonesMatte,
        productId: CATALOG_SEED_IDS.products.studioHeadphones,
        sku: 'MER-ANC-BLK',
        barcode: '6291000002018',
        titleEn: 'Matte Charcoal',
        titleAr: 'فحمي مطفي',
        attrs: { color: 'Matte Charcoal' },
        priceMinor: 18900,
        compareAtMinor: 21900,
        costMinor: 11500,
        weightGrams: 290,
        mainStock: 25,
        southStock: 14,
      },
      {
        id: CATALOG_SEED_IDS.variants.studioHeadphonesSilver,
        productId: CATALOG_SEED_IDS.products.studioHeadphones,
        sku: 'MER-ANC-SLV',
        barcode: '6291000002025',
        titleEn: 'Brushed Silver',
        titleAr: 'فضي مصقول',
        attrs: { color: 'Brushed Silver' },
        priceMinor: 19900,
        compareAtMinor: null,
        costMinor: 12000,
        weightGrams: 290,
        mainStock: 10,
        southStock: 6,
      },
      {
        id: CATALOG_SEED_IDS.variants.smartWatch41mm,
        productId: CATALOG_SEED_IDS.products.smartWatch,
        sku: 'HRZ-GT-41-SLV',
        barcode: '6291000003015',
        titleEn: '41mm / Titanium Mist',
        titleAr: '41 ملم / تيتانيوم فاتح',
        attrs: { size: '41mm', color: 'Titanium Mist' },
        priceMinor: 14900,
        compareAtMinor: 16900,
        costMinor: 9200,
        weightGrams: 58,
        mainStock: 30,
        southStock: 20,
      },
      {
        id: CATALOG_SEED_IDS.variants.smartWatch45mm,
        productId: CATALOG_SEED_IDS.products.smartWatch,
        sku: 'HRZ-GT-45-BLK',
        barcode: '6291000003022',
        titleEn: '45mm / Carbon Black',
        titleAr: '45 ملم / أسود كربوني',
        attrs: { size: '45mm', color: 'Carbon Black' },
        priceMinor: 16900,
        compareAtMinor: null,
        costMinor: 10200,
        weightGrams: 68,
        mainStock: 15,
        southStock: 9,
      },
      {
        id: CATALOG_SEED_IDS.variants.espressoSteel,
        productId: CATALOG_SEED_IDS.products.espressoMaker,
        sku: 'BRC-ESP-STL',
        barcode: '6291000004012',
        titleEn: 'Brushed Stainless Steel',
        titleAr: 'ستانلس ستيل مصقول',
        attrs: { finish: 'Stainless Steel' },
        priceMinor: 34900,
        compareAtMinor: 39900,
        costMinor: 23000,
        weightGrams: 6400,
        mainStock: 8,
        southStock: 5,
      },
      {
        id: CATALOG_SEED_IDS.variants.espressoObsidian,
        productId: CATALOG_SEED_IDS.products.espressoMaker,
        sku: 'BRC-ESP-OBS',
        barcode: '6291000004029',
        titleEn: 'Matte Obsidian Edition',
        titleAr: 'إصدار أوبسيديان مطفي',
        attrs: { finish: 'Matte Obsidian' },
        priceMinor: 37900,
        compareAtMinor: null,
        costMinor: 24500,
        weightGrams: 6500,
        mainStock: 3,
        southStock: 2,
      },
      {
        id: CATALOG_SEED_IDS.variants.leatherSatchelTan,
        productId: CATALOG_SEED_IDS.products.leatherSatchel,
        sku: 'SNC-BAG-TAN',
        barcode: '6291000005019',
        titleEn: 'Warm Saddle Tan (16-inch)',
        titleAr: 'بني جملي دافئ (16 بوصة)',
        attrs: { color: 'Saddle Tan', size: '16-inch' },
        priceMinor: 12500,
        compareAtMinor: 14500,
        costMinor: 7000,
        weightGrams: 1150,
        mainStock: 20,
        southStock: 11,
      },
    ];

    for (const v of variants) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM product_variants WHERE id = ?', [
        v.id,
      ]);
      if (!exists) {
        await tx.run(
          `INSERT INTO product_variants (
            id, product_id, sku, barcode, title_en, title_ar, attributes_json,
            price_minor, compare_at_price_minor, cost_minor, weight_grams,
            image_file_id, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          [
            v.id,
            v.productId,
            v.sku,
            v.barcode,
            v.titleEn,
            v.titleAr,
            JSON.stringify(v.attrs),
            v.priceMinor,
            v.compareAtMinor,
            v.costMinor,
            v.weightGrams,
            true,
            now,
            now,
          ]
        );
      }

      // Branch inventory for MAIN and SOUTH
      const branchStocks = [
        { branchId: SEED_IDS.branches.main, qty: v.mainStock, idSuffix: 'main' },
        { branchId: SEED_IDS.branches.south, qty: v.southStock, idSuffix: 'south' },
      ];
      for (const bs of branchStocks) {
        const invExists = await tx.get<{ id: string }>(
          'SELECT id FROM branch_inventory WHERE branch_id = ? AND variant_id = ?',
          [bs.branchId, v.id]
        );
        if (!invExists) {
          await tx.run(
            `INSERT INTO branch_inventory (
              id, branch_id, variant_id, stock_qty, reserved_qty, low_stock_threshold, updated_at
            ) VALUES (?, ?, ?, ?, 0, 3, ?)`,
            [`inv-${v.id.slice(-8)}-${bs.idSuffix}`, bs.branchId, v.id, bs.qty, now]
          );
        }
      }
    }

    // 4. Four theme presets ('modern', 'classic', 'minimal', 'editorial')
    const modernV1Tokens: ThemeTokens = {
      ...DEFAULT_THEME_TOKENS,
      colors: {
        ...DEFAULT_THEME_TOKENS.colors,
        primary: '#0d9488',
        accent: '#f59e0b',
      },
    };
    const modernLiveTokens: ThemeTokens = DEFAULT_THEME_TOKENS;

    const classicTokens: ThemeTokens = {
      ...DEFAULT_THEME_TOKENS,
      colors: {
        primary: '#1d4ed8',
        secondary: '#1e293b',
        accent: '#b45309',
        background: '#f9fafb',
        surface: '#ffffff',
        text: '#111827',
        muted: '#6b7280',
        border: '#d1d5db',
      },
      buttonStyle: 'sharp',
      cardStyle: 'bordered',
      headerLayout: 'centered',
      footerLayout: 'multi_column',
      productLayout: 'gallery_top',
      checkoutLayout: 'two_column',
    };

    const minimalTokens: ThemeTokens = {
      ...DEFAULT_THEME_TOKENS,
      colors: {
        primary: '#18181b',
        secondary: '#3f3f46',
        accent: '#059669',
        background: '#ffffff',
        surface: '#fafafa',
        text: '#09090b',
        muted: '#71717a',
        border: '#e4e4e7',
      },
      buttonStyle: 'pill',
      cardStyle: 'flat',
      headerLayout: 'compact',
      footerLayout: 'minimal',
      productLayout: 'compact',
      checkoutLayout: 'stepped',
    };

    const editorialTokens: ThemeTokens = {
      ...DEFAULT_THEME_TOKENS,
      colors: {
        primary: '#7c2d12',
        secondary: '#292524',
        accent: '#ca8a04',
        background: '#faf8f5',
        surface: '#ffffff',
        text: '#1c1917',
        muted: '#78716c',
        border: '#e7e5e4',
      },
      buttonStyle: 'rounded',
      cardStyle: 'elevated',
      headerLayout: 'centered',
      footerLayout: 'centered',
      productLayout: 'gallery_left',
      checkoutLayout: 'two_column',
      sectionOrder: ['hero', 'featured_products', 'mid_banner', 'categories', 'promo_strip', 'new_arrivals', 'policies'],
    };

    // Modern (published live with v1 + v2 version history)
    const modernExists = await tx.get<{ id: string }>(
      'SELECT id FROM theme_configs WHERE id = ?',
      [CATALOG_SEED_IDS.themes.modern]
    );
    if (!modernExists) {
      await tx.run(
        `INSERT INTO theme_configs (
          id, code, name_en, name_ar,
          draft_template_key, draft_mode, draft_tokens_json,
          published_template_key, published_mode, published_tokens_json,
          is_active_live, published_version_id, updated_by, updated_at
        ) VALUES (?, 'modern', 'Modern Commerce', 'التصميم العصري',
                  'modern', 'light', ?,
                  'modern', 'light', ?,
                  ?, ?, ?, ?)`,
        [
          CATALOG_SEED_IDS.themes.modern,
          JSON.stringify(modernLiveTokens),
          JSON.stringify(modernLiveTokens),
          true,
          CATALOG_SEED_IDS.themeVersions.modernV2,
          SEED_IDS.users.storeOwner,
          now,
        ]
      );

      await tx.run(
        `INSERT INTO theme_versions (
          id, theme_config_id, version_number, template_key, mode, snapshot_json, note, created_by, created_at
        ) VALUES (?, ?, 1, 'modern', 'light', ?, 'Initial v1 baseline', ?, ?)`,
        [
          CATALOG_SEED_IDS.themeVersions.modernV1,
          CATALOG_SEED_IDS.themes.modern,
          JSON.stringify(modernV1Tokens),
          SEED_IDS.users.storeOwner,
          now,
        ]
      );

      await tx.run(
        `INSERT INTO theme_versions (
          id, theme_config_id, version_number, template_key, mode, snapshot_json, note, created_by, created_at
        ) VALUES (?, ?, 2, 'modern', 'light', ?, 'Published v2 emerald refresh', ?, ?)`,
        [
          CATALOG_SEED_IDS.themeVersions.modernV2,
          CATALOG_SEED_IDS.themes.modern,
          JSON.stringify(modernLiveTokens),
          SEED_IDS.users.storeOwner,
          now,
        ]
      );
    }

    const otherThemes = [
      {
        id: CATALOG_SEED_IDS.themes.classic,
        code: 'classic',
        nameEn: 'Classic Retail',
        nameAr: 'التصميم الكلاسيكي',
        templateKey: 'classic',
        tokens: classicTokens,
      },
      {
        id: CATALOG_SEED_IDS.themes.minimal,
        code: 'minimal',
        nameEn: 'Minimal Monochrome',
        nameAr: 'التصميم البسيط',
        templateKey: 'minimal',
        tokens: minimalTokens,
      },
      {
        id: CATALOG_SEED_IDS.themes.editorial,
        code: 'editorial',
        nameEn: 'Editorial Luxury',
        nameAr: 'التصميم التحريري الفاخر',
        templateKey: 'editorial',
        tokens: editorialTokens,
      },
    ];

    for (const t of otherThemes) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM theme_configs WHERE id = ?', [t.id]);
      if (!exists) {
        await tx.run(
          `INSERT INTO theme_configs (
            id, code, name_en, name_ar,
            draft_template_key, draft_mode, draft_tokens_json,
            published_template_key, published_mode, published_tokens_json,
            is_active_live, published_version_id, updated_by, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'light', ?, NULL, NULL, NULL, ?, NULL, ?, ?)`,
          [t.id, t.code, t.nameEn, t.nameAr, t.templateKey, JSON.stringify(t.tokens), false, SEED_IDS.users.storeOwner, now]
        );
      }
    }

    // 5. Banners
    const banners = [
      {
        id: CATALOG_SEED_IDS.banners.hero1,
        titleEn: 'Next-Gen Electronics & Craftsmanship',
        titleAr: 'أحدث الإلكترونيات والمنتجات المختارة',
        subtitleEn: 'Same-day branch dispatch across Sanaa & Aden with live tracking and flexible payments.',
        subtitleAr: 'توصيل سريع من فروعنا في صنعاء وعدن مع تتبع مباشر وخيارات دفع مرنة.',
        ctaTextEn: 'Shop Featured',
        ctaTextAr: 'تسوق المميز',
        ctaUrl: '#featured-products',
        placement: 'hero',
        sortOrder: 1,
      },
      {
        id: CATALOG_SEED_IDS.banners.promo1,
        titleEn: 'Multi-Branch Express Delivery & Verified Transfers',
        titleAr: 'توصيل سريع متعدد الفروع ودفع إلكتروني موثوق',
        subtitleEn: 'Pay Cash on Delivery or via local wallets (Jaib, Jawali, Kuraimi, Floosak, OneCash).',
        subtitleAr: 'ادفع عند الاستلام أو عبر المحافظ المحلية (جيب، جوالي، الكريمي، فلوسك، ون كاش).',
        ctaTextEn: 'Explore Categories',
        ctaTextAr: 'استكشف الأقسام',
        ctaUrl: '#categories',
        placement: 'promo_strip',
        sortOrder: 2,
      },
      {
        id: CATALOG_SEED_IDS.banners.mid1,
        titleEn: 'Specialty Espresso & Heritage Leather',
        titleAr: 'أجهزة الإسبريسو المختصة والجلديات الفاخرة',
        subtitleEn: 'Curated home & travel essentials stocked independently at each branch.',
        subtitleAr: 'منتجات مختارة للمنزل والسفر متوفرة في كل فرع.',
        ctaTextEn: 'Browse Home & Fashion',
        ctaTextAr: 'تصفح المنزل والأزياء',
        ctaUrl: '#new-arrivals',
        placement: 'mid',
        sortOrder: 3,
      },
    ];

    for (const b of banners) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM banners WHERE id = ?', [b.id]);
      if (!exists) {
        await tx.run(
          `INSERT INTO banners (
            id, title_en, title_ar, subtitle_en, subtitle_ar,
            cta_text_en, cta_text_ar, cta_url, image_file_id,
            placement, sort_order, starts_at, ends_at, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, ?)`,
          [
            b.id,
            b.titleEn,
            b.titleAr,
            b.subtitleEn,
            b.subtitleAr,
            b.ctaTextEn,
            b.ctaTextAr,
            b.ctaUrl,
            b.placement,
            b.sortOrder,
            true,
          ]
        );
      }
    }
  });
}

const GENERAL_TRADING_CATEGORIES = [
  {
    id: '41000000-0000-4000-8000-000000000001',
    parentSlug: null,
    slug: 'food-groceries',
    nameEn: 'Food & Groceries',
    nameAr: 'المواد الغذائية والتموين',
    descEn: 'Grains, rice, cooking oils, coffee, tea, canned goods, and spices.',
    descAr: 'الأرز والحبوب، الزيوت والسمن، القهوة والشاي، المعلبات والبهارات.',
    sortOrder: 10,
  },
  {
    id: '41000000-0000-4000-8000-000000000002',
    parentSlug: 'food-groceries',
    slug: 'grains-rice',
    nameEn: 'Rice, Grains & Pulses',
    nameAr: 'الأرز والحبوب والبقوليات',
    descEn: 'Basmati rice, flour, sugar, lentils, and dry staples.',
    descAr: 'الأرز البسمتي، الدقيق، السكر، العدس والبقوليات الأساسية.',
    sortOrder: 11,
  },
  {
    id: '41000000-0000-4000-8000-000000000003',
    parentSlug: 'food-groceries',
    slug: 'oils-ghee',
    nameEn: 'Cooking Oils & Ghee',
    nameAr: 'الزيوت والسمن',
    descEn: 'Olive oil, sunflower oil, corn oil, and pure ghee.',
    descAr: 'زيت الزيتون، زيت دوار الشمس، زيت الذرة، والسمن الطبيعي.',
    sortOrder: 12,
  },
  {
    id: '41000000-0000-4000-8000-000000000004',
    parentSlug: 'food-groceries',
    slug: 'beverages-coffee',
    nameEn: 'Coffee, Tea & Beverages',
    nameAr: 'المشروبات والقهوة والشاي',
    descEn: 'Yemeni coffee, tea blends, juices, and mineral water.',
    descAr: 'البن اليمني، الشاي الفاخر، العصائر والمياه المعدنية.',
    sortOrder: 13,
  },
  {
    id: '41000000-0000-4000-8000-000000000005',
    parentSlug: 'food-groceries',
    slug: 'canned-spices',
    nameEn: 'Canned Goods & Spices',
    nameAr: 'المعلبات والبهارات',
    descEn: 'Canned foods, honey, dates, and authentic Arabic spices.',
    descAr: 'المعلبات الغذائية، العسل، التمور والبهارات العربية.',
    sortOrder: 14,
  },
  {
    id: '41000000-0000-4000-8000-000000000006',
    parentSlug: null,
    slug: 'building-hardware',
    nameEn: 'Building Materials & Hardware',
    nameAr: 'مواد البناء والعدد والأدوات',
    descEn: 'Power tools, hand tools, plumbing, electrical supplies, and paints.',
    descAr: 'العدد الكهربائية واليدوية، مستلزمات السباكة والكهرباء والدهانات.',
    sortOrder: 20,
  },
  {
    id: '41000000-0000-4000-8000-000000000007',
    parentSlug: 'building-hardware',
    slug: 'power-hand-tools',
    nameEn: 'Power & Hand Tools',
    nameAr: 'العدد اليدوية والكهربائية',
    descEn: 'Drills, grinders, toolkits, and industrial hardware.',
    descAr: 'الدريلات، الصواريخ، حقائب العدد ومستلزمات الورش.',
    sortOrder: 21,
  },
  {
    id: '41000000-0000-4000-8000-000000000008',
    parentSlug: 'building-hardware',
    slug: 'plumbing-electrical',
    nameEn: 'Plumbing & Electrical',
    nameAr: 'السباكة والكهرباء',
    descEn: 'Cables, switches, solar accessories, pipes, and fittings.',
    descAr: 'الأسلاك، المفاتيح، مستلزمات الطاقة الشمسية والسباكة.',
    sortOrder: 22,
  },
  {
    id: '41000000-0000-4000-8000-000000000009',
    parentSlug: null,
    slug: 'home-appliances',
    nameEn: 'Home Appliances & Kitchen',
    nameAr: 'الأجهزة المنزلية والمطبخ',
    descEn: 'Refrigerators, washing machines, air conditioners, and kitchenware.',
    descAr: 'الثلاجات، الغسالات، المكيفات، وأجهزة وأدوات المطبخ.',
    sortOrder: 30,
  },
  {
    id: '41000000-0000-4000-8000-000000000010',
    parentSlug: 'home-appliances',
    slug: 'kitchen-appliances',
    nameEn: 'Kitchen Appliances',
    nameAr: 'أجهزة المطبخ',
    descEn: 'Blenders, ovens, air fryers, kettles, and cookware sets.',
    descAr: 'الخلاطات، الأفران، القلايات الهوائية، وأطقم الطبخ.',
    sortOrder: 31,
  },
  {
    id: '41000000-0000-4000-8000-000000000011',
    parentSlug: 'home-appliances',
    slug: 'cooling-ac',
    nameEn: 'Cooling & Air Conditioning',
    nameAr: 'التبريد والتكييف',
    descEn: 'Split ACs, desert coolers, fans, and refrigerators.',
    descAr: 'مكيفات السبليت، المبردات، المراوح والثلاجات.',
    sortOrder: 32,
  },
  {
    id: '41000000-0000-4000-8000-000000000012',
    parentSlug: null,
    slug: 'perfumes-beauty',
    nameEn: 'Perfumes & Personal Care',
    nameAr: 'العطور ومستحضرات التجميل',
    descEn: 'Oriental oud, luxury perfumes, skincare, and personal care.',
    descAr: 'العود والعطور الشرقية، العناية بالبشرة ومستحضرات التجميل.',
    sortOrder: 40,
  },
  {
    id: '41000000-0000-4000-8000-000000000013',
    parentSlug: 'perfumes-beauty',
    slug: 'perfumes-oud',
    nameEn: 'Perfumes & Oud',
    nameAr: 'العطور الشرقية والعود',
    descEn: 'Authentic oud, bakhoor, and designer fragrances.',
    descAr: 'العود الأصلي، البخور والعطور الفاخرة.',
    sortOrder: 41,
  },
  {
    id: '41000000-0000-4000-8000-000000000014',
    parentSlug: 'perfumes-beauty',
    slug: 'personal-care',
    nameEn: 'Personal Care & Beauty',
    nameAr: 'العناية الشخصية والتجميل',
    descEn: 'Skincare, haircare, grooming kits, and cosmetics.',
    descAr: 'العناية بالبشرة والشعر، وأدوات العناية الشخصية.',
    sortOrder: 42,
  },
  {
    id: '41000000-0000-4000-8000-000000000015',
    parentSlug: null,
    slug: 'furniture-decor',
    nameEn: 'Furniture & Home Decor',
    nameAr: 'الأثاث والمفروشات',
    descEn: 'Living room sets, carpets, bedding, curtains, and lighting.',
    descAr: 'أثاث المجالس، السجاد، المفارش، الستائر والإضاءة.',
    sortOrder: 50,
  },
  {
    id: '41000000-0000-4000-8000-000000000016',
    parentSlug: null,
    slug: 'detergents-household',
    nameEn: 'Detergents & Household',
    nameAr: 'المنظفات ومستلزمات المنزل',
    descEn: 'Laundry detergents, disinfectants, paper products, and storage.',
    descAr: 'مساحيق الغسيل، المعقمات، الورقيات وأدوات التنظيف.',
    sortOrder: 60,
  },
  {
    id: '41000000-0000-4000-8000-000000000017',
    parentSlug: null,
    slug: 'stationery-office',
    nameEn: 'Stationery & Office Supplies',
    nameAr: 'القرطاسية والمستلزمات المكتبية',
    descEn: 'School supplies, office paper, printers, and desks.',
    descAr: 'الأدوات المدرسية، الورق المكتبي، الطابعات والمكاتب.',
    sortOrder: 70,
  },
  {
    id: '41000000-0000-4000-8000-000000000018',
    parentSlug: null,
    slug: 'auto-parts',
    nameEn: 'Auto Parts & Accessories',
    nameAr: 'قطع الغيار ومستلزمات السيارات',
    descEn: 'Motor oils, batteries, tires, filters, and car care.',
    descAr: 'زيوت المحركات، البطاريات، الإطارات، الفلاتر والعناية بالسيارات.',
    sortOrder: 80,
  },
  {
    id: '41000000-0000-4000-8000-000000000019',
    parentSlug: null,
    slug: 'baby-toys',
    nameEn: 'Baby Care & Toys',
    nameAr: 'مستلزمات الأطفال والألعاب',
    descEn: 'Baby gear, diapers, kids clothing, and educational toys.',
    descAr: 'مستلزمات الرضع، الحفاضات، ملابس الأطفال والألعاب التعليمية.',
    sortOrder: 90,
  },
] as const;

async function seedGeneralTradingCategoriesTx(tx: DbExecutor, now: string): Promise<void> {
  const idBySlug = new Map<string, string>();
  const existingRows = await tx.query<{ id: string; slug: string }>('SELECT id, slug FROM categories');
  for (const r of existingRows) {
    idBySlug.set(r.slug, r.id);
  }

  for (const c of GENERAL_TRADING_CATEGORIES) {
    if (idBySlug.has(c.slug)) continue;
    const parentId = c.parentSlug ? (idBySlug.get(c.parentSlug) ?? null) : null;
    await tx.run(
      `INSERT INTO categories (
        id, parent_id, slug, name_en, name_ar, description_en, description_ar,
        image_file_id, sort_order, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
      ON CONFLICT (slug) DO NOTHING`,
      [c.id, parentId, c.slug, c.nameEn, c.nameAr, c.descEn, c.descAr, c.sortOrder, true, now, now]
    );
    idBySlug.set(c.slug, c.id);
  }
}

export async function seedGeneralTradingCategories(db: DbClient): Promise<void> {
  const now = nowIso();
  await db.transaction(async (tx) => {
    await seedGeneralTradingCategoriesTx(tx, now);
  });
}
