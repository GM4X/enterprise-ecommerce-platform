import type { DbClient } from './client.js';
import { SEED_IDS } from './seed.js';

export const LOGISTICS_SEED_IDS = {
  paymentMethods: {
    cod: '90000000-0000-4000-8000-000000000001',
    jaib: '90000000-0000-4000-8000-000000000002',
    jawali: '90000000-0000-4000-8000-000000000003',
    floosak: '90000000-0000-4000-8000-000000000004',
    kuraimi: '90000000-0000-4000-8000-000000000005',
    onecash: '90000000-0000-4000-8000-000000000006',
    bankTransfer: '90000000-0000-4000-8000-000000000007',
    webhookGateway: '90000000-0000-4000-8000-000000000008',
  },
  deliveryZones: {
    mainCore: '91000000-0000-4000-8000-000000000001',
    mainGreater: '91000000-0000-4000-8000-000000000002',
    southCore: '91000000-0000-4000-8000-000000000003',
    southGreater: '91000000-0000-4000-8000-000000000004',
  },
  deliveryRules: {
    mainCoreFlat: '92000000-0000-4000-8000-000000000001',
    mainGreaterDistance: '92000000-0000-4000-8000-000000000002',
    mainFallbackWeight: '92000000-0000-4000-8000-000000000003',
    southCoreFlat: '92000000-0000-4000-8000-000000000004',
    southGreaterDistance: '92000000-0000-4000-8000-000000000005',
    southFallbackWeight: '92000000-0000-4000-8000-000000000006',
  },
} as const;

export async function seedLogistics(db: DbClient): Promise<void> {
  await db.transaction(async (tx) => {
    // 1. Payment Methods (COD, 6 manual platforms, and signed webhook gateway)
    const paymentMethods = [
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.cod,
        code: 'cod',
        nameEn: 'Cash on Delivery (COD)',
        nameAr: 'الدفع عند الاستلام',
        mode: 'cod',
        providerAdapter: 'cod',
        accountNumber: null,
        accountHolderName: null,
        instructionsEn: 'Pay cash directly to our courier upon order delivery.',
        instructionsAr: 'ادفع المبلغ نقداً لمندوب التوصيل عند استلام طلبك.',
        config: { supportsBranchPickup: true },
        sortOrder: 1,
      },
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.jaib,
        code: 'jaib',
        nameEn: 'Jaib Wallet',
        nameAr: 'محفظة جيب',
        mode: 'manual_transfer',
        providerAdapter: 'manual_transfer',
        accountNumber: '770100200',
        accountHolderName: 'Al-Noor Enterprise Commerce',
        instructionsEn:
          'Transfer the exact order total to Jaib wallet 770100200 (Al-Noor Enterprise Commerce), then upload the transfer slip and reference number.',
        instructionsAr:
          'قم بتحويل إجمالي الطلب إلى محفظة جيب رقم 770100200 (النور للتجارة الإلكترونية)، ثم أرفق إيصال التحويل ورقم المرجع.',
        config: {
          qrPayload: 'JAIB://pay?account=770100200&holder=Al-Noor%20Enterprise%20Commerce',
          platformBadge: 'JAIB',
        },
        sortOrder: 2,
      },
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.jawali,
        code: 'jawali',
        nameEn: 'Jawali Wallet',
        nameAr: 'محفظة جوالي',
        mode: 'manual_transfer',
        providerAdapter: 'manual_transfer',
        accountNumber: '770200300',
        accountHolderName: 'Al-Noor Enterprise Commerce',
        instructionsEn:
          'Send payment via Jawali to wallet 770200300 (Al-Noor Enterprise Commerce) and upload your receipt with transaction reference.',
        instructionsAr:
          'حول المبلغ عبر جوالي إلى الرقم 770200300 (النور للتجارة الإلكترونية) وأرفق صورة الإيصال ورقم العملية.',
        config: {
          qrPayload: 'JAWALI://pay?account=770200300&holder=Al-Noor%20Enterprise%20Commerce',
          platformBadge: 'JAWALI',
        },
        sortOrder: 3,
      },
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.floosak,
        code: 'floosak',
        nameEn: 'Floosak Wallet',
        nameAr: 'محفظة فلوسك',
        mode: 'manual_transfer',
        providerAdapter: 'manual_transfer',
        accountNumber: '770300400',
        accountHolderName: 'Al-Noor Enterprise Commerce',
        instructionsEn:
          'Transfer via Floosak to account 770300400 (Al-Noor Enterprise Commerce) and submit the transfer slip and reference.',
        instructionsAr:
          'حول عبر فلوسك إلى الحساب 770300400 (النور للتجارة الإلكترونية) ثم ارفع إيصال التحويل ورقم المرجع.',
        config: {
          qrPayload: 'FLOOSAK://pay?account=770300400&holder=Al-Noor%20Enterprise%20Commerce',
          platformBadge: 'FLOOSAK',
        },
        sortOrder: 4,
      },
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.kuraimi,
        code: 'kuraimi',
        nameEn: 'Kuraimi Bank (Mfloos / Account)',
        nameAr: 'بنك الكريمي (حساب / إم فلوس)',
        mode: 'manual_transfer',
        providerAdapter: 'manual_transfer',
        accountNumber: '1200458901',
        accountHolderName: 'Al-Noor Enterprise Trading Co.',
        instructionsEn:
          'Transfer via Kuraimi Express / Mfloos to account 1200458901 (Al-Noor Enterprise Trading Co.) and attach your receipt and transaction reference.',
        instructionsAr:
          'حول عبر كريمي إكسبرس / إم فلوس إلى الحساب 1200458901 (شركة النور للتجارة الإلكترونية) وأرفق الإيصال ورقم المرجع.',
        config: {
          qrPayload: 'KURAIMI://transfer?account=1200458901&holder=Al-Noor%20Enterprise%20Trading%20Co.',
          platformBadge: 'KURAIMI',
        },
        sortOrder: 5,
      },
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.onecash,
        code: 'onecash',
        nameEn: 'OneCash Wallet',
        nameAr: 'محفظة ون كاش',
        mode: 'manual_transfer',
        providerAdapter: 'manual_transfer',
        accountNumber: '770500600',
        accountHolderName: 'Al-Noor Enterprise Commerce',
        instructionsEn:
          'Pay using OneCash to merchant wallet 770500600 (Al-Noor Enterprise Commerce) and upload the receipt with transaction reference.',
        instructionsAr:
          'ادفع عبر ون كاش إلى محفظة التاجر 770500600 (النور للتجارة الإلكترونية) وأرفق الإيصال ورقم المرجع.',
        config: {
          qrPayload: 'ONECASH://pay?account=770500600&holder=Al-Noor%20Enterprise%20Commerce',
          platformBadge: 'ONECASH',
        },
        sortOrder: 6,
      },
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.bankTransfer,
        code: 'bank_transfer',
        nameEn: 'Direct Bank Transfer',
        nameAr: 'حوالة بنكية مباشرة',
        mode: 'manual_transfer',
        providerAdapter: 'manual_transfer',
        accountNumber: 'YE99-CACB-0001-8845-2210',
        accountHolderName: 'Al-Noor Enterprise Commerce LLC',
        instructionsEn:
          'Wire or deposit to IBAN YE99-CACB-0001-8845-2210 (Al-Noor Enterprise Commerce LLC), then upload the bank slip and reference number.',
        instructionsAr:
          'قم بالتحويل أو الإيداع إلى الحساب البنكي YE99-CACB-0001-8845-2210 (شركة النور للتجارة الإلكترونية) ثم أرفق إشعار التحويل ورقم المرجع.',
        config: {
          qrPayload: 'IBAN:YE99-CACB-0001-8845-2210|Al-Noor Enterprise Commerce LLC',
          platformBadge: 'BANK',
        },
        sortOrder: 7,
      },
      {
        id: LOGISTICS_SEED_IDS.paymentMethods.webhookGateway,
        code: 'webhook_gateway',
        nameEn: 'Online Payment Gateway (Card / API)',
        nameAr: 'بوابة الدفع الإلكتروني (بطاقة / ربط آلي)',
        mode: 'external_api',
        providerAdapter: 'webhook_gateway',
        accountNumber: null,
        accountHolderName: null,
        instructionsEn:
          'External payment gateway settled asynchronously via HMAC-SHA256 verified webhook.',
        instructionsAr:
          'بوابة دفع إلكترونية خارجية يتم تأكيدها آلياً عبر إشعار Webhook موقع.',
        config: {
          supportsIdempotentWebhook: true,
        },
        sortOrder: 8,
      },
    ];

    for (const pm of paymentMethods) {
      const exists = await tx.get<{ id: string }>(
        'SELECT id FROM payment_methods WHERE code = ?',
        [pm.code]
      );
      if (!exists) {
        await tx.run(
          `INSERT INTO payment_methods (
            id, code, name_en, name_ar, mode, provider_adapter,
            account_number, account_holder_name, qr_image_file_id,
            instructions_en, instructions_ar, config_json, is_active, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
          [
            pm.id,
            pm.code,
            pm.nameEn,
            pm.nameAr,
            pm.mode,
            pm.providerAdapter,
            pm.accountNumber,
            pm.accountHolderName,
            pm.instructionsEn,
            pm.instructionsAr,
            JSON.stringify(pm.config),
            true,
            pm.sortOrder,
          ]
        );
      }
    }

    // 2. Delivery Zones for MAIN (Sanaa) and SOUTH (Aden)
    const zones = [
      {
        id: LOGISTICS_SEED_IDS.deliveryZones.mainCore,
        branchId: SEED_IDS.branches.main,
        nameEn: 'Sanaa Central (Hadda & Al-Sabeen)',
        nameAr: 'صنعاء المركزية (حدة والسبعين)',
        governorate: 'Sanaa',
        district: 'Al-Sabeen',
        area: 'Hadda',
        polygonGeojson: null,
        centerLat: 15.3352,
        centerLng: 44.191,
        radiusKm: 12,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryZones.mainGreater,
        branchId: SEED_IDS.branches.main,
        nameEn: 'Greater Sanaa Metro',
        nameAr: 'أمانة العاصمة الكبرى',
        governorate: 'Sanaa',
        district: null,
        area: null,
        polygonGeojson: null,
        centerLat: 15.3694,
        centerLng: 44.191,
        radiusKm: 25,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryZones.southCore,
        branchId: SEED_IDS.branches.south,
        nameEn: 'Aden Central (Crater & Al-Mualla)',
        nameAr: 'عدن المركزية (كريتر والمعلا)',
        governorate: 'Aden',
        district: 'Crater',
        area: 'Al-Mualla',
        polygonGeojson: null,
        centerLat: 12.7855,
        centerLng: 45.0187,
        radiusKm: 15,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryZones.southGreater,
        branchId: SEED_IDS.branches.south,
        nameEn: 'Greater Aden Metro',
        nameAr: 'عدن الكبرى',
        governorate: 'Aden',
        district: null,
        area: null,
        polygonGeojson: null,
        centerLat: 12.835,
        centerLng: 45.005,
        radiusKm: 25,
      },
    ];

    for (const z of zones) {
      const exists = await tx.get<{ id: string }>(
        'SELECT id FROM delivery_zones WHERE id = ?',
        [z.id]
      );
      if (!exists) {
        await tx.run(
          `INSERT INTO delivery_zones (
            id, branch_id, name_en, name_ar, governorate, district, area,
            polygon_geojson, center_lat, center_lng, radius_km, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            z.id,
            z.branchId,
            z.nameEn,
            z.nameAr,
            z.governorate,
            z.district,
            z.area,
            z.polygonGeojson,
            z.centerLat,
            z.centerLng,
            z.radiusKm,
            true,
          ]
        );
      }
    }

    // 3. Delivery Pricing Rules for MAIN and SOUTH
    const rules = [
      {
        id: LOGISTICS_SEED_IDS.deliveryRules.mainCoreFlat,
        zoneId: LOGISTICS_SEED_IDS.deliveryZones.mainCore,
        branchId: SEED_IDS.branches.main,
        ruleType: 'flat',
        baseFeeMinor: 300,
        perKmMinor: 0,
        perKgMinor: 0,
        freeAboveMinor: 25000,
        urgentSurchargeMinor: 400,
        minOrderMinor: 0,
        maxWeightGrams: 30000,
        priority: 10,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryRules.mainGreaterDistance,
        zoneId: LOGISTICS_SEED_IDS.deliveryZones.mainGreater,
        branchId: SEED_IDS.branches.main,
        ruleType: 'distance_per_km',
        baseFeeMinor: 250,
        perKmMinor: 50,
        perKgMinor: 0,
        freeAboveMinor: 35000,
        urgentSurchargeMinor: 500,
        minOrderMinor: 0,
        maxWeightGrams: 50000,
        priority: 20,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryRules.mainFallbackWeight,
        zoneId: null,
        branchId: SEED_IDS.branches.main,
        ruleType: 'weight_tiered',
        baseFeeMinor: 400,
        perKmMinor: 0,
        perKgMinor: 100,
        freeAboveMinor: 40000,
        urgentSurchargeMinor: 500,
        minOrderMinor: 0,
        maxWeightGrams: null,
        priority: 100,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryRules.southCoreFlat,
        zoneId: LOGISTICS_SEED_IDS.deliveryZones.southCore,
        branchId: SEED_IDS.branches.south,
        ruleType: 'flat',
        baseFeeMinor: 350,
        perKmMinor: 0,
        perKgMinor: 0,
        freeAboveMinor: 25000,
        urgentSurchargeMinor: 450,
        minOrderMinor: 0,
        maxWeightGrams: 30000,
        priority: 10,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryRules.southGreaterDistance,
        zoneId: LOGISTICS_SEED_IDS.deliveryZones.southGreater,
        branchId: SEED_IDS.branches.south,
        ruleType: 'distance_per_km',
        baseFeeMinor: 300,
        perKmMinor: 60,
        perKgMinor: 0,
        freeAboveMinor: 35000,
        urgentSurchargeMinor: 550,
        minOrderMinor: 0,
        maxWeightGrams: 50000,
        priority: 20,
      },
      {
        id: LOGISTICS_SEED_IDS.deliveryRules.southFallbackWeight,
        zoneId: null,
        branchId: SEED_IDS.branches.south,
        ruleType: 'weight_tiered',
        baseFeeMinor: 450,
        perKmMinor: 0,
        perKgMinor: 100,
        freeAboveMinor: 40000,
        urgentSurchargeMinor: 550,
        minOrderMinor: 0,
        maxWeightGrams: null,
        priority: 100,
      },
    ];

    for (const r of rules) {
      const exists = await tx.get<{ id: string }>(
        'SELECT id FROM delivery_rules WHERE id = ?',
        [r.id]
      );
      if (!exists) {
        await tx.run(
          `INSERT INTO delivery_rules (
            id, zone_id, branch_id, rule_type,
            base_fee_minor, per_km_minor, per_kg_minor,
            free_above_minor, urgent_surcharge_minor,
            min_order_minor, max_weight_grams, priority, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            r.id,
            r.zoneId,
            r.branchId,
            r.ruleType,
            r.baseFeeMinor,
            r.perKmMinor,
            r.perKgMinor,
            r.freeAboveMinor,
            r.urgentSurchargeMinor,
            r.minOrderMinor,
            r.maxWeightGrams,
            r.priority,
            true,
          ]
        );
      }
    }
  });
}
