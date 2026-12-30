import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowIso } from '@ecommerce/shared';
import { loadConfig } from '../config/env.js';
import { createDbClient, type DbClient } from './client.js';

function resolveMigrationsDir(dialect: 'sqlite' | 'postgres'): string {
  const folder = dialect === 'postgres' ? 'pg' : 'sqlite';
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidate1 = path.join(currentDir, 'migrations', folder);
  if (fs.existsSync(candidate1)) return candidate1;

  // Fallback when running compiled code from dist/db/migrate.js
  const candidate2 = path.resolve(currentDir, '../../src/db/migrations', folder);
  if (fs.existsSync(candidate2)) return candidate2;

  throw new Error(`Migrations directory not found for dialect '${dialect}'`);
}

export async function runMigrations(db: DbClient): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const dir = resolveMigrationsDir(db.dialect);
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const existing = await db.query<{ id: string }>('SELECT id FROM _migrations');
  const appliedSet = new Set(existing.map((r) => r.id));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.run('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)', [file, nowIso()]);
    });
    newlyApplied.push(file);
  }

  return newlyApplied;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const config = loadConfig();
  const db = await createDbClient(config);
  try {
    const applied = await runMigrations(db);
    console.log(
      applied.length > 0
        ? `Applied migrations (${db.dialect}): ${applied.join(', ')}`
        : `All migrations already applied (${db.dialect}).`
    );
  } finally {
    await db.close();
  }
}
