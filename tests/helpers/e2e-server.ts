import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const nativeImport = new Function('specifier', 'return import(specifier)') as <T = Record<string, unknown>>(
  specifier: string
) => Promise<T>;

const repoRoot = path.resolve(__dirname, '../..');
const apiDist = path.join(repoRoot, 'apps/api/dist');

async function importApiDist<T = Record<string, any>>(relPath: string): Promise<T> {
  return nativeImport<T>(pathToFileURL(path.join(apiDist, relPath)).href);
}

export interface E2eServerHandle {
  baseUrl: string;
  tempDir: string;
  seedIds: any;
  seedAccountsDoc: any;
  catalogSeedIds: any;
  omsSeedIds: any;
  generateTotp: (secretBase32: string) => string;
  close: () => Promise<void>;
}

export async function startE2eServer(
  configOverrides: Partial<Record<string, string>> = {}
): Promise<E2eServerHandle> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecom-e2e-'));
  const sqlitePath = path.join(tempDir, 'e2e.sqlite');
  const storageRoot = path.join(tempDir, 'uploads');

  const [
    { loadConfig },
    { createDbClient },
    { runMigrations },
    { runAllSeeds, SEED_IDS, SEED_ACCOUNTS_DOC },
    { CATALOG_SEED_IDS },
    { OMS_SEED_IDS },
    { createStorageAdapter },
    { buildServer },
    { generateCurrentTotpCode },
  ] = await Promise.all([
    importApiDist('config/env.js'),
    importApiDist('db/client.js'),
    importApiDist('db/migrate.js'),
    importApiDist('db/seed.js'),
    importApiDist('db/seed-catalog.js'),
    importApiDist('db/seed-oms.js'),
    importApiDist('integrations/storage/index.js'),
    importApiDist('server.js'),
    importApiDist('security/mfa.js'),
  ]);

  const config = loadConfig({
    NODE_ENV: 'test',
    DB_DIALECT: 'sqlite',
    SQLITE_PATH: sqlitePath,
    STORAGE_DRIVER: 'local',
    STORAGE_ROOT: storageRoot,
    SEED_DEV_MFA: 'true',
    HOST: '127.0.0.1',
    PORT: '4099',
    ...configOverrides,
  });

  const db = await createDbClient(config);
  await runMigrations(db);
  await runAllSeeds(db, config);

  const storage = createStorageAdapter(config);
  const app = await buildServer({
    db,
    config,
    storage,
    logger: false,
  });

  const address = await app.listen({ port: 0, host: '127.0.0.1' });

  return {
    baseUrl: address,
    tempDir,
    seedIds: SEED_IDS,
    seedAccountsDoc: SEED_ACCOUNTS_DOC,
    catalogSeedIds: CATALOG_SEED_IDS,
    omsSeedIds: OMS_SEED_IDS,
    generateTotp: generateCurrentTotpCode,
    close: async () => {
      await app.close();
      await db.close();
      await fsp.rm(tempDir, { recursive: true, force: true });
    },
  };
}
