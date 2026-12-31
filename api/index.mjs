import { loadConfig } from '../apps/api/dist/config/env.js';
import { createDbClient } from '../apps/api/dist/db/client.js';
import { runMigrations } from '../apps/api/dist/db/migrate.js';
import { runAllSeeds } from '../apps/api/dist/db/seed.js';
import { seedGeneralTradingCategories } from '../apps/api/dist/db/seed-catalog.js';
import { DbStorageAdapter } from '../apps/api/dist/integrations/storage/index.js';
import { buildServer } from '../apps/api/dist/server.js';

let appPromise = null;

async function initApp() {
  const hasPostgres = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
  const corsOrigins = [
    process.env.CORS_ORIGIN || 'https://gm4x-shop.vercel.app',
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
  ]
    .filter(Boolean)
    .join(',');

  const config = loadConfig({
    NODE_ENV: process.env.NODE_ENV || 'production',
    DB_DIALECT: hasPostgres ? 'postgres' : 'sqlite',
    ...(hasPostgres
      ? { DATABASE_URL: process.env.DATABASE_URL }
      : { SQLITE_PATH: process.env.SQLITE_PATH || '/tmp/ecommerce.sqlite' }),
    STORAGE_DRIVER: process.env.STORAGE_DRIVER || 'local',
    STORAGE_ROOT: process.env.STORAGE_ROOT || '/tmp/ecommerce-uploads',
    CORS_ORIGIN: corsOrigins,
  });

  const db = await createDbClient(config);
  const storage = new DbStorageAdapter(db);

  await runMigrations(db);
  const countRow = await db.get('SELECT COUNT(*) AS cnt FROM users');
  if (Number(countRow?.cnt ?? 0) === 0) {
    await runAllSeeds(db, config);
  } else {
    await seedGeneralTradingCategories(db);
  }
  if (!config.enforceMfa) {
    await db.run("UPDATE sessions SET mfa_state = 'verified' WHERE mfa_state != 'verified'");
  }

  const app = await buildServer({ db, config, storage, logger: false });
  await app.ready();
  return app;
}

export default async function handler(req, res) {
  try {
    if (!appPromise) {
      appPromise = initApp().catch((err) => {
        appPromise = null;
        throw err;
      });
    }
    const app = await appPromise;
    app.server.emit('request', req, res);
  } catch (err) {
    console.error('Vercel API handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: {
            code: 'INTERNAL_ERROR',
            message: err instanceof Error ? err.message : 'Server initialization failed',
          },
        })
      );
    }
  }
}
