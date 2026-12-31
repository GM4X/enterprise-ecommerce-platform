import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { loadConfig, type AppConfig } from '../../apps/api/src/config/env.js';
import { createDbClient, type DbClient } from '../../apps/api/src/db/client.js';
import { runMigrations } from '../../apps/api/src/db/migrate.js';
import { runAllSeeds } from '../../apps/api/src/db/seed.js';
import {
  createStorageAdapter,
  type StorageAdapter,
} from '../../apps/api/src/integrations/storage/index.js';
import { generateCurrentTotpCode } from '../../apps/api/src/security/mfa.js';
import { buildServer } from '../../apps/api/src/server.js';

export interface TestContext {
  tempDir: string;
  sqlitePath: string;
  storageRoot: string;
  config: AppConfig;
  db: DbClient;
  storage: StorageAdapter;
  app: FastifyInstance;
  cleanup: () => Promise<void>;
}

export async function createTestContext(
  configOverrides: Partial<Record<string, string>> = {}
): Promise<TestContext> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecom-test-'));
  const sqlitePath = path.join(tempDir, 'test.sqlite');
  const storageRoot = path.join(tempDir, 'uploads');

  const config = loadConfig({
    NODE_ENV: 'test',
    DB_DIALECT: 'sqlite',
    SQLITE_PATH: sqlitePath,
    STORAGE_DRIVER: 'local',
    STORAGE_ROOT: storageRoot,
    SEED_DEV_MFA: 'true',
    ENFORCE_MFA: 'true',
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
  await app.ready();

  const cleanup = async () => {
    await app.close();
    await db.close();
    await fsp.rm(tempDir, { recursive: true, force: true });
  };

  return {
    tempDir,
    sqlitePath,
    storageRoot,
    config,
    db,
    storage,
    app,
    cleanup,
  };
}

export function extractSidCookie(setCookieHeader: string | string[] | undefined): string {
  if (!setCookieHeader) return '';
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const raw of list) {
    const firstPart = raw.split(';')[0] ?? '';
    if (firstPart.startsWith('sid=')) {
      return firstPart;
    }
  }
  return '';
}

export function extractRawSidValue(cookiePair: string): string {
  return cookiePair.startsWith('sid=') ? cookiePair.slice(4) : cookiePair;
}

export async function loginAndGetSession(
  app: FastifyInstance,
  identifier: string,
  password: string,
  totpSecret?: string
): Promise<{
  cookie: string;
  csrfToken: string;
  userId: string;
  headers: { cookie: string; 'x-csrf-token': string };
}> {
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { identifier, password },
  });
  if (loginRes.statusCode !== 200) {
    throw new Error(`Login failed for ${identifier}: ${loginRes.statusCode} ${loginRes.payload}`);
  }
  const body = loginRes.json() as {
    user: { id: string };
    csrfToken: string;
    mfaState: string;
  };
  const cookie = extractSidCookie(loginRes.headers['set-cookie']);

  if (body.mfaState === 'pending_verify') {
    if (!totpSecret) {
      throw new Error(`TOTP secret required for MFA login of ${identifier}`);
    }
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify',
      headers: {
        cookie,
        'x-csrf-token': body.csrfToken,
      },
      payload: { code: generateCurrentTotpCode(totpSecret) },
    });
    if (verifyRes.statusCode !== 200) {
      throw new Error(`MFA verify failed for ${identifier}: ${verifyRes.statusCode} ${verifyRes.payload}`);
    }
  }

  return {
    cookie,
    csrfToken: body.csrfToken,
    userId: body.user.id,
    headers: {
      cookie,
      'x-csrf-token': body.csrfToken,
    },
  };
}
