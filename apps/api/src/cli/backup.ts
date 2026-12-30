import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import * as tar from 'tar';
import { loadConfig } from '../config/env.js';

export interface BackupManifestFile {
  archivePath: string;
  sha256: string;
  sizeBytes: number;
}

export interface BackupManifest {
  formatVersion: 1;
  createdAt: string;
  dialect: 'sqlite' | 'postgres';
  schemaVersion: string | null;
  appliedMigrations: string[];
  files: BackupManifestFile[];
}

export interface CreateBackupOptions {
  dbPath?: string;
  storageRoot?: string;
  outDir?: string;
  outPath?: string;
  dialect?: 'sqlite' | 'postgres';
  databaseUrl?: string;
}

export interface CreateBackupResult {
  archivePath: string;
  manifest: BackupManifest;
  fileCount: number;
  totalBytes: number;
}

function sha256File(filePath: string): { sha256: string; sizeBytes: number } {
  const data = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  return { sha256, sizeBytes: data.length };
}

function collectFilesRecursively(rootDir: string): string[] {
  if (!fs.existsSync(rootDir)) {
    return [];
  }
  const results: string[] = [];
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function formatBackupTimestamp(date: Date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

function readAppliedMigrationsSqlite(dbFilePath: string): string[] {
  const db = new DatabaseSync(dbFilePath, { readOnly: true });
  try {
    const table = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_migrations'")
      .get() as { name?: string } | undefined;
    if (!table?.name) {
      return [];
    }
    const rows = db.prepare('SELECT id FROM _migrations ORDER BY id ASC').all() as Array<{
      id: string;
    }>;
    return rows.map((r) => r.id);
  } finally {
    db.close();
  }
}

export async function createBackup(
  options: CreateBackupOptions = {}
): Promise<CreateBackupResult> {
  const config = loadConfig();
  const dialect = options.dialect ?? config.dbDialect;
  const resolvedDbPath = path.resolve(options.dbPath ?? config.sqlitePath);
  const resolvedStorageRoot = path.resolve(options.storageRoot ?? config.storageRoot);
  const resolvedDatabaseUrl = options.databaseUrl ?? config.databaseUrl;

  const createdAt = new Date().toISOString();
  const stamp = formatBackupTimestamp(new Date(createdAt));

  let finalArchivePath: string;
  if (options.outPath) {
    const resolvedOut = path.resolve(options.outPath);
    if (resolvedOut.endsWith('.tar.gz') || resolvedOut.endsWith('.tgz')) {
      finalArchivePath = resolvedOut;
    } else {
      finalArchivePath = path.join(resolvedOut, `backup-${stamp}.tar.gz`);
    }
  } else {
    const defaultOutDir = options.outDir
      ? path.resolve(options.outDir)
      : path.resolve(path.dirname(resolvedDbPath), 'backups');
    finalArchivePath = path.join(defaultOutDir, `backup-${stamp}.tar.gz`);
  }

  fs.mkdirSync(path.dirname(finalArchivePath), { recursive: true });

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecom-backup-'));
  try {
    const stagedDbDir = path.join(stageDir, 'db');
    const stagedUploadsDir = path.join(stageDir, 'uploads');
    fs.mkdirSync(stagedDbDir, { recursive: true });
    fs.mkdirSync(stagedUploadsDir, { recursive: true });

    const manifestFiles: BackupManifestFile[] = [];
    let appliedMigrations: string[] = [];

    if (dialect === 'sqlite') {
      if (resolvedDbPath === ':memory:') {
        throw new Error('Cannot create file backup of an in-memory SQLite database');
      }
      if (!fs.existsSync(resolvedDbPath)) {
        throw new Error(`SQLite database file not found at '${resolvedDbPath}'`);
      }

      const stagedSqlitePath = path.join(stagedDbDir, 'database.sqlite');
      const srcDb = new DatabaseSync(resolvedDbPath);
      try {
        const escapedTarget = stagedSqlitePath.replace(/'/g, "''");
        srcDb.exec(`VACUUM INTO '${escapedTarget}'`);
      } finally {
        srcDb.close();
      }

      appliedMigrations = readAppliedMigrationsSqlite(stagedSqlitePath);
      const dbMeta = sha256File(stagedSqlitePath);
      manifestFiles.push({
        archivePath: 'db/database.sqlite',
        sha256: dbMeta.sha256,
        sizeBytes: dbMeta.sizeBytes,
      });
    } else {
      const stagedPgDumpPath = path.join(stagedDbDir, 'database.sql');
      execFileSync('pg_dump', ['--no-owner', '--no-privileges', '-f', stagedPgDumpPath, resolvedDatabaseUrl], {
        stdio: 'pipe',
      });
      const dbMeta = sha256File(stagedPgDumpPath);
      manifestFiles.push({
        archivePath: 'db/database.sql',
        sha256: dbMeta.sha256,
        sizeBytes: dbMeta.sizeBytes,
      });
    }

    // Copy storage uploads into staging directory and record SHA-256 checksums
    const uploadFiles = collectFilesRecursively(resolvedStorageRoot);
    for (const srcFile of uploadFiles) {
      const rel = path.relative(resolvedStorageRoot, srcFile);
      const posixRel = rel.split(path.sep).join('/');
      const destFile = path.join(stagedUploadsDir, rel);
      fs.mkdirSync(path.dirname(destFile), { recursive: true });
      fs.copyFileSync(srcFile, destFile);
      const meta = sha256File(destFile);
      manifestFiles.push({
        archivePath: `uploads/${posixRel}`,
        sha256: meta.sha256,
        sizeBytes: meta.sizeBytes,
      });
    }

    const manifest: BackupManifest = {
      formatVersion: 1,
      createdAt,
      dialect,
      schemaVersion:
        appliedMigrations.length > 0 ? appliedMigrations[appliedMigrations.length - 1]! : null,
      appliedMigrations,
      files: manifestFiles,
    };

    fs.writeFileSync(
      path.join(stageDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );

    await tar.create(
      {
        gzip: true,
        file: finalArchivePath,
        cwd: stageDir,
        portable: true,
      },
      ['manifest.json', 'db', 'uploads']
    );

    const totalBytes = manifestFiles.reduce((acc, f) => acc + f.sizeBytes, 0);

    return {
      archivePath: finalArchivePath,
      manifest,
      fileCount: manifestFiles.length,
      totalBytes,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv: string[]): CreateBackupOptions {
  const opts: CreateBackupOptions = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      opts.outPath = argv[++i];
    } else if (arg === '--out-dir' && argv[i + 1]) {
      opts.outDir = argv[++i];
    } else if (arg === '--db' && argv[i + 1]) {
      opts.dbPath = argv[++i];
    } else if (arg === '--storage' && argv[i + 1]) {
      opts.storageRoot = argv[++i];
    } else if (arg === '--dialect' && (argv[i + 1] === 'sqlite' || argv[i + 1] === 'postgres')) {
      opts.dialect = argv[++i] as 'sqlite' | 'postgres';
    }
  }
  return opts;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const cliOpts = parseCliArgs(process.argv.slice(2));
  createBackup(cliOpts)
    .then((result) => {
      console.log(
        JSON.stringify(
          {
            ok: true,
            archivePath: result.archivePath,
            dialect: result.manifest.dialect,
            schemaVersion: result.manifest.schemaVersion,
            fileCount: result.fileCount,
            totalBytes: result.totalBytes,
          },
          null,
          2
        )
      );
    })
    .catch((err) => {
      console.error('Backup failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
