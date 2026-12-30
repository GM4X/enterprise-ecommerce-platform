import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import * as tar from 'tar';
import { z } from 'zod';
import { loadConfig } from '../config/env.js';
import type { BackupManifest } from './backup.js';

const manifestSchema = z.object({
  formatVersion: z.literal(1),
  createdAt: z.string().min(1),
  dialect: z.enum(['sqlite', 'postgres']),
  schemaVersion: z.string().nullable(),
  appliedMigrations: z.array(z.string()),
  files: z.array(
    z.object({
      archivePath: z.string().min(1),
      sha256: z.string().regex(/^[0-9a-f]{64}$/i, 'Invalid SHA-256 hex digest'),
      sizeBytes: z.number().int().nonnegative(),
    })
  ),
});

export interface RestoreBackupOptions {
  archivePath: string;
  targetDbPath?: string;
  targetStorageRoot?: string;
  dialect?: 'sqlite' | 'postgres';
  databaseUrl?: string;
}

export interface RestoreBackupResult {
  archivePath: string;
  dialect: 'sqlite' | 'postgres';
  restoredDbPath: string;
  restoredStorageRoot: string;
  restoredFilesCount: number;
  schemaVersion: string | null;
  appliedMigrationsCount: number;
  tableCount: number;
}

function resolveSafeExtractPath(extractDir: string, archiveRelPath: string): string {
  const normalized = archiveRelPath.replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.includes('..')) {
    throw new Error(`Unsafe archive path detected in manifest: '${archiveRelPath}'`);
  }
  const resolved = path.resolve(extractDir, normalized);
  const rootPrefix = extractDir.endsWith(path.sep) ? extractDir : `${extractDir}${path.sep}`;
  if (!resolved.startsWith(rootPrefix)) {
    throw new Error(`Path traversal detected in manifest: '${archiveRelPath}'`);
  }
  return resolved;
}

function verifyManifestChecksums(extractDir: string, manifest: BackupManifest): void {
  for (const entry of manifest.files) {
    const filePath = resolveSafeExtractPath(extractDir, entry.archivePath);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error(`Backup integrity error: missing file '${entry.archivePath}'`);
    }

    const data = fs.readFileSync(filePath);
    if (data.length !== entry.sizeBytes) {
      throw new Error(
        `Backup integrity error: size mismatch for '${entry.archivePath}' (expected ${entry.sizeBytes}, got ${data.length})`
      );
    }

    const actualSha = crypto.createHash('sha256').update(data).digest('hex');
    if (actualSha.toLowerCase() !== entry.sha256.toLowerCase()) {
      throw new Error(
        `Backup integrity error: SHA-256 checksum mismatch for '${entry.archivePath}'`
      );
    }
  }
}

function validateSqliteIntegrity(
  sqliteFilePath: string,
  expectedMigrations: string[]
): { tableCount: number; appliedMigrationsCount: number } {
  const db = new DatabaseSync(sqliteFilePath, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check;').get() as
      | { integrity_check?: string }
      | undefined;
    if (!integrity || integrity.integrity_check !== 'ok') {
      throw new Error(
        `SQLite PRAGMA integrity_check failed: ${integrity?.integrity_check ?? 'unknown'}`
      );
    }

    const tableRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'")
      .get() as { cnt?: number } | undefined;
    const tableCount = Number(tableRow?.cnt ?? 0);
    if (tableCount <= 0) {
      throw new Error('SQLite schema validation failed: database contains no tables');
    }

    const migrationsTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_migrations'")
      .get() as { name?: string } | undefined;
    if (!migrationsTable?.name) {
      throw new Error('SQLite schema validation failed: missing _migrations table');
    }

    const appliedRows = db
      .prepare('SELECT id FROM _migrations ORDER BY id ASC')
      .all() as Array<{ id: string }>;
    const appliedIds = appliedRows.map((r) => r.id);

    if (
      expectedMigrations.length > 0 &&
      JSON.stringify(appliedIds) !== JSON.stringify(expectedMigrations)
    ) {
      throw new Error(
        `SQLite schema validation failed: applied migrations mismatch (expected ${expectedMigrations.length}, found ${appliedIds.length})`
      );
    }

    return {
      tableCount,
      appliedMigrationsCount: appliedIds.length,
    };
  } finally {
    db.close();
  }
}

function copyDirRecursive(srcDir: string, destDir: string): number {
  fs.mkdirSync(destDir, { recursive: true });
  if (!fs.existsSync(srcDir)) return 0;

  let count = 0;
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      count += copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      count += 1;
    }
  }
  return count;
}

function atomicReplaceDirectory(stagedSourceDir: string, targetDir: string): number {
  const parentDir = path.dirname(targetDir);
  fs.mkdirSync(parentDir, { recursive: true });

  const suffix = crypto.randomUUID().slice(0, 8);
  const tempStage = path.join(parentDir, `.restore-uploads-stage-${suffix}`);
  const prevBackup = path.join(parentDir, `.restore-uploads-prev-${suffix}`);

  let copiedCount = 0;
  try {
    copiedCount = copyDirRecursive(stagedSourceDir, tempStage);

    const targetExists = fs.existsSync(targetDir);
    if (targetExists) {
      fs.renameSync(targetDir, prevBackup);
    }

    try {
      fs.renameSync(tempStage, targetDir);
    } catch (swapErr) {
      if (targetExists && fs.existsSync(prevBackup) && !fs.existsSync(targetDir)) {
        fs.renameSync(prevBackup, targetDir);
      }
      throw swapErr;
    }

    if (fs.existsSync(prevBackup)) {
      fs.rmSync(prevBackup, { recursive: true, force: true });
    }
    return copiedCount;
  } finally {
    if (fs.existsSync(tempStage)) {
      fs.rmSync(tempStage, { recursive: true, force: true });
    }
  }
}

export async function restoreBackup(
  options: RestoreBackupOptions
): Promise<RestoreBackupResult> {
  if (!options.archivePath) {
    throw new Error('archivePath (--in) is required');
  }
  const resolvedArchive = path.resolve(options.archivePath);
  if (!fs.existsSync(resolvedArchive) || !fs.statSync(resolvedArchive).isFile()) {
    throw new Error(`Backup archive not found at '${resolvedArchive}'`);
  }

  const config = loadConfig();
  const resolvedTargetDb = path.resolve(options.targetDbPath ?? config.sqlitePath);
  const resolvedTargetStorage = path.resolve(options.targetStorageRoot ?? config.storageRoot);
  const resolvedDatabaseUrl = options.databaseUrl ?? config.databaseUrl;

  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecom-restore-'));
  try {
    await tar.extract({
      file: resolvedArchive,
      cwd: extractDir,
      strict: true,
    });

    const manifestPath = path.join(extractDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error('Backup integrity error: manifest.json missing from archive');
    }

    const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown;
    const manifest = manifestSchema.parse(rawManifest);

    // Strictly verify every file checksum & size BEFORE mutating any target path
    verifyManifestChecksums(extractDir, manifest);

    const effectiveDialect = options.dialect ?? manifest.dialect;
    let tableCount = 0;
    let appliedMigrationsCount = manifest.appliedMigrations.length;
    let restoredDbLocation = resolvedTargetDb;

    if (effectiveDialect === 'sqlite') {
      const dbEntry = manifest.files.find((f) => f.archivePath === 'db/database.sqlite');
      if (!dbEntry) {
        throw new Error('Backup manifest is missing db/database.sqlite');
      }
      const stagedDbPath = resolveSafeExtractPath(extractDir, dbEntry.archivePath);
      const preCheck = validateSqliteIntegrity(stagedDbPath, manifest.appliedMigrations);
      tableCount = preCheck.tableCount;
      appliedMigrationsCount = preCheck.appliedMigrationsCount;

      fs.mkdirSync(path.dirname(resolvedTargetDb), { recursive: true });
      const tempTargetDb = `${resolvedTargetDb}.restoring-${crypto.randomUUID().slice(0, 8)}`;
      fs.copyFileSync(stagedDbPath, tempTargetDb);

      try {
        // Remove stale WAL/SHM sidecars so SQLite will not replay old frames
        for (const sidecar of [`${resolvedTargetDb}-wal`, `${resolvedTargetDb}-shm`]) {
          if (fs.existsSync(sidecar)) {
            fs.rmSync(sidecar, { force: true });
          }
        }
        if (fs.existsSync(resolvedTargetDb)) {
          fs.rmSync(resolvedTargetDb, { force: true });
        }
        fs.renameSync(tempTargetDb, resolvedTargetDb);
      } finally {
        if (fs.existsSync(tempTargetDb)) {
          fs.rmSync(tempTargetDb, { force: true });
        }
      }

      // Final integrity verification on the restored target file
      const postCheck = validateSqliteIntegrity(resolvedTargetDb, manifest.appliedMigrations);
      tableCount = postCheck.tableCount;
      appliedMigrationsCount = postCheck.appliedMigrationsCount;
    } else {
      const dbEntry = manifest.files.find((f) => f.archivePath === 'db/database.sql');
      if (!dbEntry) {
        throw new Error('Backup manifest is missing db/database.sql');
      }
      const stagedSqlPath = resolveSafeExtractPath(extractDir, dbEntry.archivePath);
      execFileSync('psql', [resolvedDatabaseUrl, '-v', 'ON_ERROR_STOP=1', '-f', stagedSqlPath], {
        stdio: 'pipe',
      });
      restoredDbLocation = resolvedDatabaseUrl;
    }

    const stagedUploadsDir = path.join(extractDir, 'uploads');
    const restoredUploadFiles = atomicReplaceDirectory(stagedUploadsDir, resolvedTargetStorage);

    return {
      archivePath: resolvedArchive,
      dialect: effectiveDialect,
      restoredDbPath: restoredDbLocation,
      restoredStorageRoot: resolvedTargetStorage,
      restoredFilesCount: restoredUploadFiles + 1,
      schemaVersion: manifest.schemaVersion,
      appliedMigrationsCount,
      tableCount,
    };
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv: string[]): Partial<RestoreBackupOptions> {
  const opts: Partial<RestoreBackupOptions> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--in' && argv[i + 1]) {
      opts.archivePath = argv[++i];
    } else if (arg === '--db' && argv[i + 1]) {
      opts.targetDbPath = argv[++i];
    } else if (arg === '--storage' && argv[i + 1]) {
      opts.targetStorageRoot = argv[++i];
    } else if (arg === '--dialect' && (argv[i + 1] === 'sqlite' || argv[i + 1] === 'postgres')) {
      opts.dialect = argv[i + 1] as 'sqlite' | 'postgres';
      i++;
    }
  }
  return opts;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const cliOpts = parseCliArgs(process.argv.slice(2));
  if (!cliOpts.archivePath) {
    console.error('Usage: restore --in <archivePath> [--db <targetDbPath>] [--storage <targetStorageRoot>]');
    process.exit(1);
  }
  restoreBackup(cliOpts as RestoreBackupOptions)
    .then((result) => {
      console.log(JSON.stringify({ ok: true, ...result }, null, 2));
    })
    .catch((err) => {
      console.error('Restore failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
