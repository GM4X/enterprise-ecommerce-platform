import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowIso, type SystemRoleSlug } from '@ecommerce/shared';
import { loadConfig, type AppConfig } from '../config/env.js';
import { hashPassword } from '../security/argon2.js';
import { encryptMfaSecret, generateRecoveryCodes } from '../security/mfa.js';
import { createDbClient, type DbClient, type DbExecutor } from './client.js';
import { runMigrations } from './migrate.js';
import { seedCatalog } from './seed-catalog.js';
import { seedLogistics } from './seed-logistics.js';
import { seedOms } from './seed-oms.js';
import { seedPromos } from './seed-promos.js';

export const SEED_IDS = {
  businessProfileId: '00000000-0000-4000-8000-000000000001',
  branches: {
    main: '10000000-0000-4000-8000-000000000001',
    south: '10000000-0000-4000-8000-000000000002',
  },
  users: {
    superAdmin: '20000000-0000-4000-8000-000000000001',
    storeOwner: '20000000-0000-4000-8000-000000000002',
    branchManagerMain: '20000000-0000-4000-8000-000000000003',
    branchManagerSouth: '20000000-0000-4000-8000-000000000004',
    financeVerifier: '20000000-0000-4000-8000-000000000005',
    catalogManager: '20000000-0000-4000-8000-000000000006',
    supportAgent: '20000000-0000-4000-8000-000000000007',
    courier1: '20000000-0000-4000-8000-000000000008',
    courier2: '20000000-0000-4000-8000-000000000009',
    customer: '20000000-0000-4000-8000-000000000010',
  },
} as const;

export const SEED_ACCOUNTS_DOC = {
  devTotpSecretBase32: 'JBSWY3DPEHPK3PXP',
  accounts: [
    { email: 'superadmin@example.com', role: 'super_admin', mfaRequired: true },
    { email: 'owner@example.com', role: 'store_owner', mfaRequired: true },
    { email: 'manager.main@example.com', role: 'branch_manager', branch: 'MAIN' },
    { email: 'manager.south@example.com', role: 'branch_manager', branch: 'SOUTH' },
    { email: 'finance@example.com', role: 'finance_verifier', mfaRequired: true },
    { email: 'catalog@example.com', role: 'catalog_manager' },
    { email: 'support@example.com', role: 'support_agent' },
    { email: 'courier1@example.com', role: 'courier', branch: 'MAIN' },
    { email: 'courier2@example.com', role: 'courier', branch: 'MAIN' },
    { email: 'customer@example.com', role: 'customer' },
  ],
} as const;

interface RoleSeed {
  id: string;
  slug: SystemRoleSlug;
  nameEn: string;
  nameAr: string;
  description: string;
  isBranchScoped: boolean;
}

const SYSTEM_ROLES: RoleSeed[] = [
  {
    id: '30000000-0000-4000-8000-000000000001',
    slug: 'super_admin',
    nameEn: 'Super Administrator',
    nameAr: 'مدير النظام الأعلى',
    description: 'Global platform governance, RBAC, sessions, audit logs, and impersonation',
    isBranchScoped: false,
  },
  {
    id: '30000000-0000-4000-8000-000000000002',
    slug: 'store_owner',
    nameEn: 'Store Owner',
    nameAr: 'مالك المتجر',
    description: 'Business identity, branches, themes, catalog, promotions, analytics, and staff',
    isBranchScoped: false,
  },
  {
    id: '30000000-0000-4000-8000-000000000003',
    slug: 'branch_manager',
    nameEn: 'Branch Manager',
    nameAr: 'مدير الفرع',
    description: 'Branch-scoped inventory, orders, and courier assignment management',
    isBranchScoped: true,
  },
  {
    id: '30000000-0000-4000-8000-000000000004',
    slug: 'finance_verifier',
    nameEn: 'Finance Verifier',
    nameAr: 'مدقق مالي',
    description: 'Manual transfer verification, COD reconciliation, refunds, and financial exports',
    isBranchScoped: false,
  },
  {
    id: '30000000-0000-4000-8000-000000000005',
    slug: 'catalog_manager',
    nameEn: 'Catalog Manager',
    nameAr: 'مدير الكتالوج',
    description: 'Categories, products, variants, barcodes, and storefront banners',
    isBranchScoped: false,
  },
  {
    id: '30000000-0000-4000-8000-000000000006',
    slug: 'support_agent',
    nameEn: 'Support Agent',
    nameAr: 'موظف دعم العملاء',
    description: 'Order inquiry, customer/courier messaging, and return intake',
    isBranchScoped: false,
  },
  {
    id: '30000000-0000-4000-8000-000000000007',
    slug: 'courier',
    nameEn: 'Courier',
    nameAr: 'مندوب التوصيل',
    description: 'Mobile courier PWA operations for assigned deliveries',
    isBranchScoped: true,
  },
  {
    id: '30000000-0000-4000-8000-000000000008',
    slug: 'customer',
    nameEn: 'Customer',
    nameAr: 'عميل',
    description: 'Registered storefront customer account',
    isBranchScoped: false,
  },
  {
    id: '30000000-0000-4000-8000-000000000009',
    slug: 'guest',
    nameEn: 'Guest',
    nameAr: 'زائر',
    description: 'Token-scoped guest shopper',
    isBranchScoped: false,
  },
];

const PERMISSION_CODES: Array<[string, string]> = [
  ['business:read', 'Read business profile and settings'],
  ['business:write', 'Update business setup and profile'],
  ['branches:read', 'View branches'],
  ['branches:write', 'Create and update branches'],
  ['themes:read', 'View theme configurations and drafts'],
  ['themes:write', 'Edit theme drafts'],
  ['themes:publish', 'Publish and rollback live themes'],
  ['banners:read', 'View promotional banners'],
  ['banners:write', 'Create and manage promotional banners'],
  ['catalog:read', 'Read catalog categories and products'],
  ['catalog:write', 'Create and update categories, products, and variants'],
  ['inventory:read', 'Read branch inventory levels'],
  ['inventory:adjust', 'Adjust branch inventory stock levels'],
  ['delivery:read', 'Read delivery zones and pricing rules'],
  ['delivery:write', 'Configure delivery zones and pricing rules'],
  ['orders:read', 'View orders'],
  ['orders:manage', 'Transition order states and manage fulfillment'],
  ['couriers:read', 'View couriers and assignments'],
  ['couriers:write', 'Create and manage courier profiles'],
  ['couriers:assign', 'Assign couriers to orders'],
  ['courier:self', 'Execute assigned courier PWA actions'],
  ['payments:read', 'View payment transactions and receipts'],
  ['payments:verify', 'Approve or decline manual payment transfers and COD'],
  ['payments:refund', 'Issue partial or full refunds'],
  ['payments:configure', 'Configure payment methods and adapters'],
  ['returns:read', 'View return requests'],
  ['returns:manage', 'Create or update return intake'],
  ['returns:approve', 'Approve or reject returns and trigger refunds'],
  ['promotions:read', 'View coupons, promotions, and flash sales'],
  ['promotions:write', 'Create and manage coupons, promotions, and flash sales'],
  ['reports:read', 'View analytics and KPIs'],
  ['reports:export', 'Export XLSX, PDF, and CSV reports'],
  ['messages:read', 'Read order-linked messages'],
  ['messages:write', 'Send order-linked messages'],
  ['notifications:read', 'Read notifications'],
  ['notifications:manage', 'Manage notification jobs and templates'],
  ['users:read', 'List and inspect user accounts'],
  ['users:write', 'Create and update user accounts'],
  ['users:suspend', 'Suspend or activate user accounts'],
  ['roles:read', 'View roles'],
  ['roles:write', 'Create and update custom roles'],
  ['permissions:read', 'List permissions'],
  ['permissions:assign', 'Assign permissions to roles and roles to users'],
  ['rbac:manage', 'Full RBAC management'],
  ['sessions:read', 'List active user sessions'],
  ['sessions:revoke', 'Revoke active user sessions'],
  ['audit:read', 'Read immutable hash-chained audit logs'],
  ['impersonation:start', 'Start audited administrative impersonation'],
  ['files:read_all', 'Read protected uploaded files across orders'],
  ['files:upload', 'Upload files'],
  ['account:self', 'Manage own account and addresses'],
];

const ALL_PERMS = PERMISSION_CODES.map(([code]) => code);

const ROLE_PERMISSION_MAP: Record<SystemRoleSlug, string[]> = {
  super_admin: ALL_PERMS,
  store_owner: [
    'business:read',
    'business:write',
    'branches:read',
    'branches:write',
    'themes:read',
    'themes:write',
    'themes:publish',
    'banners:read',
    'banners:write',
    'catalog:read',
    'catalog:write',
    'inventory:read',
    'inventory:adjust',
    'delivery:read',
    'delivery:write',
    'orders:read',
    'orders:manage',
    'couriers:read',
    'couriers:write',
    'couriers:assign',
    'payments:read',
    'payments:verify',
    'payments:refund',
    'payments:configure',
    'returns:read',
    'returns:manage',
    'returns:approve',
    'promotions:read',
    'promotions:write',
    'reports:read',
    'reports:export',
    'messages:read',
    'messages:write',
    'notifications:read',
    'notifications:manage',
    'users:read',
    'users:write',
    'users:suspend',
    'files:read_all',
    'files:upload',
    'account:self',
  ],
  branch_manager: [
    'branches:read',
    'catalog:read',
    'inventory:read',
    'inventory:adjust',
    'orders:read',
    'orders:manage',
    'couriers:read',
    'couriers:assign',
    'returns:read',
    'returns:manage',
    'reports:read',
    'messages:read',
    'messages:write',
    'notifications:read',
    'files:read_all',
    'files:upload',
    'account:self',
  ],
  finance_verifier: [
    'orders:read',
    'payments:read',
    'payments:verify',
    'payments:refund',
    'returns:read',
    'returns:approve',
    'reports:read',
    'reports:export',
    'files:read_all',
    'account:self',
  ],
  catalog_manager: [
    'catalog:read',
    'catalog:write',
    'banners:read',
    'banners:write',
    'inventory:read',
    'files:upload',
    'account:self',
  ],
  support_agent: [
    'orders:read',
    'messages:read',
    'messages:write',
    'returns:read',
    'returns:manage',
    'notifications:read',
    'files:read_all',
    'account:self',
  ],
  courier: [
    'courier:self',
    'orders:read',
    'messages:read',
    'messages:write',
    'notifications:read',
    'files:upload',
    'account:self',
  ],
  customer: ['account:self', 'files:upload'],
  guest: [],
};

async function upsertUser(
  tx: DbExecutor,
  config: AppConfig,
  params: {
    id: string;
    email: string;
    phone: string;
    fullName: string;
    password: string;
    preferredLocale: 'ar' | 'en';
    branchId: string | null;
    roleSlug: SystemRoleSlug;
    roleBranchId?: string | null;
    enableDevMfa?: boolean;
  }
): Promise<void> {
  const existing = await tx.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [params.id]);
  const now = nowIso();

  if (!existing) {
    const passwordHash = hashPassword(params.password);
    const useMfa = Boolean(params.enableDevMfa && config.seedDevMfa);
    const mfaSecretEnc = useMfa
      ? encryptMfaSecret(config.devMfaSeedSecret, config.encryptionKeyBytes)
      : null;
    const recoveryJson = useMfa
      ? generateRecoveryCodes(config.sessionSecret, 8).hashesJson
      : null;

    await tx.run(
      `INSERT INTO users (
        id, email, phone, full_name, password_hash, preferred_locale,
        status, mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json,
        branch_id, failed_login_attempts, locked_until, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 0, NULL, ?, ?)`,
      [
        params.id,
        params.email,
        params.phone,
        params.fullName,
        passwordHash,
        params.preferredLocale,
        useMfa,
        mfaSecretEnc,
        recoveryJson,
        params.branchId,
        now,
        now,
      ]
    );
  }

  const role = await tx.get<{ id: string }>('SELECT id FROM roles WHERE slug = ?', [
    params.roleSlug,
  ]);
  if (!role) {
    throw new Error(`Role '${params.roleSlug}' not found during seed`);
  }

  const existingRole = params.roleBranchId
    ? await tx.get<{ id: string }>(
        `SELECT id FROM user_roles WHERE user_id = ? AND role_id = ? AND branch_id = ?`,
        [params.id, role.id, params.roleBranchId]
      )
    : await tx.get<{ id: string }>(
        `SELECT id FROM user_roles WHERE user_id = ? AND role_id = ? AND branch_id IS NULL`,
        [params.id, role.id]
      );

  if (!existingRole) {
    await tx.run(
      `INSERT INTO user_roles (id, user_id, role_id, branch_id, assigned_by, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [
        `ur-${params.id.slice(-8)}-${params.roleSlug}`,
        params.id,
        role.id,
        params.roleBranchId ?? null,
        now,
      ]
    );
  }
}

export async function seedCore(db: DbClient, config: AppConfig): Promise<void> {
  const now = nowIso();

  await db.transaction(async (tx) => {
    // 1. Business profile
    const existingProfile = await tx.get<{ id: string }>(
      'SELECT id FROM business_profile WHERE id = ?',
      [SEED_IDS.businessProfileId]
    );
    if (!existingProfile) {
      await tx.run(
        `INSERT INTO business_profile (
          id, name_en, name_ar, tagline_en, tagline_ar,
          default_currency, tax_rate_bps, support_email, support_phone, whatsapp_number,
          address_en, address_ar, working_hours_json, policies_json,
          loyalty_enabled, loyalty_earn_rate_bps, loyalty_redeem_minor_per_point,
          setup_completed, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          SEED_IDS.businessProfileId,
          'Al-Noor Enterprise Commerce',
          'النور للتجارة الإلكترونية',
          'Trusted Multi-Branch Retail & Fast Delivery',
          'متجر متعدد الفروع وتوصيل سريع وموثوق',
          'USD',
          500,
          'support@example.com',
          '+967770000100',
          '+967770000100',
          'Hadda Street, Sanaa, Yemen',
          'شارع حدة، صنعاء، اليمن',
          JSON.stringify({
            sun_thu: '08:30-22:00',
            fri: '14:00-22:00',
            sat: '09:00-22:00',
          }),
          JSON.stringify({
            terms_en: 'Standard commercial terms of sale apply.',
            terms_ar: 'تطبق الشروط التجارية القياسية للبيع.',
            returns_en: 'Returns accepted within 14 days in original condition.',
            returns_ar: 'يقبل الاسترجاع خلال 14 يوماً بحالته الأصلية.',
            privacy_en: 'Customer data is processed strictly for order fulfillment.',
            privacy_ar: 'تستخدم بيانات العملاء لتنفيذ الطلبات فقط.',
          }),
          true,
          100,
          10,
          true,
          now,
        ]
      );
    }

    // 2. Two branches
    const branches = [
      {
        id: SEED_IDS.branches.main,
        code: 'MAIN',
        nameEn: 'Main Flagship Branch',
        nameAr: 'الفرع الرئيسي - حدة',
        governorate: 'Sanaa',
        district: 'Al-Sabeen',
        addressEn: 'Hadda Main St, Building 12',
        addressAr: 'شارع حدة الرئيسي، مبنى 12',
        phone: '+967770000101',
        lat: 15.3352,
        lng: 44.191,
      },
      {
        id: SEED_IDS.branches.south,
        code: 'SOUTH',
        nameEn: 'Aden South Branch',
        nameAr: 'فرع عدن الجنوبي',
        governorate: 'Aden',
        district: 'Crater',
        addressEn: 'Al-Mualla Main Road, Plaza 4',
        addressAr: 'شارع المعلا الرئيسي، بلازا 4',
        phone: '+967770000102',
        lat: 12.7855,
        lng: 45.0187,
      },
    ];

    for (const b of branches) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM branches WHERE id = ?', [b.id]);
      if (!exists) {
        await tx.run(
          `INSERT INTO branches (
            id, code, name_en, name_ar, governorate, district,
            address_en, address_ar, phone, latitude, longitude,
            working_hours_json, pickup_enabled, delivery_enabled, is_active,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            b.id,
            b.code,
            b.nameEn,
            b.nameAr,
            b.governorate,
            b.district,
            b.addressEn,
            b.addressAr,
            b.phone,
            b.lat,
            b.lng,
            JSON.stringify({ daily: '09:00-22:00' }),
            true,
            true,
            true,
            now,
            now,
          ]
        );
      }
    }

    // 3. System Roles
    for (const role of SYSTEM_ROLES) {
      const exists = await tx.get<{ id: string }>('SELECT id FROM roles WHERE slug = ?', [
        role.slug,
      ]);
      if (!exists) {
        await tx.run(
          `INSERT INTO roles (id, slug, name_en, name_ar, description, is_system, is_branch_scoped, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            role.id,
            role.slug,
            role.nameEn,
            role.nameAr,
            role.description,
            true,
            role.isBranchScoped,
            now,
          ]
        );
      }
    }

    // 4. Permissions
    for (let i = 0; i < PERMISSION_CODES.length; i++) {
      const [code, description] = PERMISSION_CODES[i]!;
      const [resource, action] = code.split(':');
      const permId = `perm-${String(i + 1).padStart(4, '0')}`;
      const exists = await tx.get<{ id: string }>('SELECT id FROM permissions WHERE code = ?', [
        code,
      ]);
      if (!exists) {
        await tx.run(
          `INSERT INTO permissions (id, code, resource, action, description)
           VALUES (?, ?, ?, ?, ?)`,
          [permId, code, resource!, action!, description]
        );
      }
    }

    // 5. Role -> Permissions
    const allPermsRows = await tx.query<{ id: string; code: string }>(
      'SELECT id, code FROM permissions'
    );
    const permIdByCode = new Map(allPermsRows.map((p) => [p.code, p.id]));

    for (const role of SYSTEM_ROLES) {
      const roleRow = await tx.get<{ id: string }>('SELECT id FROM roles WHERE slug = ?', [
        role.slug,
      ]);
      if (!roleRow) continue;
      const codes = ROLE_PERMISSION_MAP[role.slug] ?? [];
      for (const code of codes) {
        const permId = permIdByCode.get(code);
        if (!permId) continue;
        await tx.run(
          `INSERT INTO role_permissions (role_id, permission_id)
           VALUES (?, ?) ON CONFLICT (role_id, permission_id) DO NOTHING`,
          [roleRow.id, permId]
        );
      }
    }

    // 6. Seeded operational & test accounts
    await upsertUser(tx, config, {
      id: SEED_IDS.users.superAdmin,
      email: 'superadmin@example.com',
      phone: '+967770000001',
      fullName: 'Platform Super Admin',
      password: 'Admin@123456!',
      preferredLocale: 'en',
      branchId: null,
      roleSlug: 'super_admin',
      enableDevMfa: true,
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.storeOwner,
      email: 'owner@example.com',
      phone: '+967770000002',
      fullName: 'Store Owner',
      password: 'Owner@123456!',
      preferredLocale: 'ar',
      branchId: null,
      roleSlug: 'store_owner',
      enableDevMfa: true,
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.branchManagerMain,
      email: 'manager.main@example.com',
      phone: '+967770000003',
      fullName: 'Main Branch Manager',
      password: 'Manager@123456!',
      preferredLocale: 'ar',
      branchId: SEED_IDS.branches.main,
      roleSlug: 'branch_manager',
      roleBranchId: SEED_IDS.branches.main,
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.branchManagerSouth,
      email: 'manager.south@example.com',
      phone: '+967770000004',
      fullName: 'South Branch Manager',
      password: 'Manager@123456!',
      preferredLocale: 'ar',
      branchId: SEED_IDS.branches.south,
      roleSlug: 'branch_manager',
      roleBranchId: SEED_IDS.branches.south,
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.financeVerifier,
      email: 'finance@example.com',
      phone: '+967770000005',
      fullName: 'Finance Verifier',
      password: 'Finance@123456!',
      preferredLocale: 'en',
      branchId: null,
      roleSlug: 'finance_verifier',
      enableDevMfa: true,
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.catalogManager,
      email: 'catalog@example.com',
      phone: '+967770000006',
      fullName: 'Catalog Manager',
      password: 'Catalog@123456!',
      preferredLocale: 'en',
      branchId: null,
      roleSlug: 'catalog_manager',
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.supportAgent,
      email: 'support@example.com',
      phone: '+967770000007',
      fullName: 'Support Agent',
      password: 'Support@123456!',
      preferredLocale: 'ar',
      branchId: null,
      roleSlug: 'support_agent',
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.courier1,
      email: 'courier1@example.com',
      phone: '+967770000008',
      fullName: 'Courier Ahmed',
      password: 'Courier@123456!',
      preferredLocale: 'ar',
      branchId: SEED_IDS.branches.main,
      roleSlug: 'courier',
      roleBranchId: SEED_IDS.branches.main,
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.courier2,
      email: 'courier2@example.com',
      phone: '+967770000009',
      fullName: 'Courier Tariq',
      password: 'Courier@123456!',
      preferredLocale: 'ar',
      branchId: SEED_IDS.branches.main,
      roleSlug: 'courier',
      roleBranchId: SEED_IDS.branches.main,
    });

    await upsertUser(tx, config, {
      id: SEED_IDS.users.customer,
      email: 'customer@example.com',
      phone: '+967770000010',
      fullName: 'Verified Customer',
      password: 'Customer@123456!',
      preferredLocale: 'ar',
      branchId: null,
      roleSlug: 'customer',
    });
  });
}

/**
 * Master seed orchestrator — M2..M5 add their single domain seed call here.
 */
export async function runAllSeeds(db: DbClient, config: AppConfig): Promise<void> {
  await seedCore(db, config);
  await seedCatalog(db);
  await seedLogistics(db);
  await seedOms(db);
  await seedPromos(db);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const config = loadConfig();
  const db = await createDbClient(config);
  try {
    await runMigrations(db);
    await runAllSeeds(db, config);
    console.log('Seed completed successfully.');
  } finally {
    await db.close();
  }
}
