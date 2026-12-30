import { loadConfig } from './config/env.js';
import { createDbClient } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { runAllSeeds } from './db/seed.js';
import { createStorageAdapter } from './integrations/storage/index.js';
import { buildServer } from './server.js';
import { startJobRunner, stopJobRunner } from './workers/job-runner.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = await createDbClient(config);
  const storage = createStorageAdapter(config);

  await runMigrations(db);
  if (config.nodeEnv === 'development') {
    await runAllSeeds(db, config);
  }

  const app = await buildServer({ db, config, storage });
  startJobRunner(db, 5000, config);

  const shutdown = async () => {
    stopJobRunner();
    await app.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ host: config.host, port: config.port });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
