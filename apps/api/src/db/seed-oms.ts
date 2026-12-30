import { nowIso } from '@ecommerce/shared';
import type { DbClient } from './client.js';

export const OMS_SEED_IDS = {
  couriers: {
    courier1: '60000000-0000-4000-8000-000000000001',
    courier2: '60000000-0000-4000-8000-000000000002',
  },
  notifications: {
    welcomeCustomer: '61000000-0000-4000-8000-000000000001',
  },
} as const;

export async function seedOms(db: DbClient): Promise<void> {
  const now = nowIso();

  await db.transaction(async (tx) => {
    const mainBranch = await tx.get<{ id: string }>(
      "SELECT id FROM branches WHERE code = 'MAIN' LIMIT 1"
    );
    if (!mainBranch) return;

    const courierConfigs = [
      {
        id: OMS_SEED_IDS.couriers.courier1,
        email: 'courier1@example.com',
        vehicleType: 'motorcycle',
        plateNumber: 'SANA-401',
        nationalId: 'YE-C1-100401',
      },
      {
        id: OMS_SEED_IDS.couriers.courier2,
        email: 'courier2@example.com',
        vehicleType: 'van',
        plateNumber: 'SANA-402',
        nationalId: 'YE-C2-100402',
      },
    ];

    for (const cfg of courierConfigs) {
      const user = await tx.get<{ id: string; branch_id: string | null }>(
        'SELECT id, branch_id FROM users WHERE email = ?',
        [cfg.email]
      );
      if (!user) continue;

      const existing = await tx.get<{ id: string }>(
        'SELECT id FROM couriers WHERE user_id = ?',
        [user.id]
      );
      if (!existing) {
        await tx.run(
          `INSERT INTO couriers (
            id, user_id, branch_id, vehicle_type, plate_number, national_id,
            is_available, location_sharing_enabled, active_order_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          [
            cfg.id,
            user.id,
            user.branch_id ?? mainBranch.id,
            cfg.vehicleType,
            cfg.plateNumber,
            cfg.nationalId,
            true,
            false,
            now,
            now,
          ]
        );
      }
    }

    const customer = await tx.get<{ id: string }>(
      "SELECT id FROM users WHERE email = 'customer@example.com'"
    );
    if (customer) {
      const existingNotif = await tx.get<{ id: string }>(
        'SELECT id FROM notifications WHERE id = ?',
        [OMS_SEED_IDS.notifications.welcomeCustomer]
      );
      if (!existingNotif) {
        await tx.run(
          `INSERT INTO notifications (
            id, user_id, order_id, channel, title_en, title_ar, body_en, body_ar, is_read, read_at, created_at
          ) VALUES (?, ?, NULL, 'in_app', ?, ?, ?, ?, ?, NULL, ?)`,
          [
            OMS_SEED_IDS.notifications.welcomeCustomer,
            customer.id,
            'Welcome to Al-Noor Commerce',
            'مرحباً بكم في النور للتجارة الإلكترونية',
            'Track your orders, message couriers, and manage returns from your account.',
            'يمكنك تتبع طلباتك والتواصل مع المندوبين وإدارة المرتجعات من حسابك.',
            false,
            now,
          ]
        );
      }
    }
  });
}
