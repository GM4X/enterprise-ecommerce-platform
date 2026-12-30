import type { FastifyInstance } from 'fastify';
import { healthRoutes } from './health.js';
import { authRoutes } from './auth.js';
import { accountRoutes } from './account.js';
import { filesRoutes } from './files.js';
import { catalogRoutes } from './catalog.js';
import { storefrontAdminRoutes } from './storefront-admin.js';
import { cartRoutes } from './cart.js';
import { checkoutRoutes } from './checkout.js';
import { paymentsRoutes } from './payments.js';
import { ordersRoutes } from './orders.js';
import { courierRoutes } from './courier.js';
import { notificationsRoutes } from './notifications.js';
import { adminOpsRoutes } from './admin-ops.js';
import { superAdminRoutes } from './super-admin.js';

/**
 * Central route registry seam.
 * M2..M5 register their domain route plugins here with a single import + register call.
 */
export async function registerAllRoutes(app: FastifyInstance): Promise<void> {
  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(accountRoutes);
  await app.register(filesRoutes);
  await app.register(catalogRoutes);
  await app.register(storefrontAdminRoutes);
  await app.register(cartRoutes);
  await app.register(checkoutRoutes);
  await app.register(paymentsRoutes);
  await app.register(ordersRoutes);
  await app.register(courierRoutes);
  await app.register(notificationsRoutes);
  await app.register(adminOpsRoutes);
  await app.register(superAdminRoutes);
}
