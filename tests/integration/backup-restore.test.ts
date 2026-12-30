import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as tar from 'tar';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBackup } from '../../apps/api/src/cli/backup.js';
import { restoreBackup } from '../../apps/api/src/cli/restore.js';
import { SEED_IDS } from '../../apps/api/src/db/seed.js';
import { createTestContext, type TestContext } from '../helpers/test-env.js';

describe('Integration: Backup & Restore CLI (VACUUM INTO, Tar Archive, SHA-256 Manifest & Tamper Rejection)', () => {
  let ctx: TestContext;
  let workDir: string;
  let samplePngBytes: Buffer;
  let sampleStorageKey: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecom-backup-test-'));

    // Store an uploaded file + place a real order so DB + storage both contain realistic state
    samplePngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xaa, 0xbb, 0xcc]);
    const stored = await ctx.storage.putObject({
      category: 'receipt',
      extension: 'png',
      buffer: samplePngBytes,
    });
    sampleStorageKey = stored.storageKey;

    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/place-order',
      payload: {
        branchId: SEED_IDS.branches.main,
        fulfillmentType: 'branch_pickup',
        paymentMethodCode: 'cod',
        guestName: 'Backup Test Buyer',
        guestPhone: '+967770001122',
        items: [{ variantId: '60000000-0000-4000-8000-000000000005', qty: 1 }],
      },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
    await fsp.rm(workDir, { recursive: true, force: true });
  });

  it('creates a consistent .tar.gz backup and restores DB schema, rows, and uploaded files into a clean target', async () => {
    const archivePath = path.join(workDir, 'snapshot-ok.tar.gz');
    const backup = await createBackup({
      dbPath: ctx.sqlitePath,
      storageRoot: ctx.storageRoot,
      outPath: archivePath,
      dialect: 'sqlite',
    });

    expect(fs.existsSync(archivePath)).toBe(true);
    expect(backup.manifest.formatVersion).toBe(1);
    expect(backup.manifest.dialect).toBe('sqlite');
    expect(backup.manifest.appliedMigrations).toHaveLength(5);
    expect(backup.manifest.files.some((f) => f.archivePath === 'db/database.sqlite')).toBe(true);
    expect(
      backup.manifest.files.some(
        (f) => f.archivePath === `uploads/${sampleStorageKey.replace(/\\/g, '/')}`
      )
    ).toBe(true);

    const targetDbPath = path.join(workDir, 'restored', 'restored.sqlite');
    const targetStorageRoot = path.join(workDir, 'restored', 'uploads');

    const restored = await restoreBackup({
      archivePath,
      targetDbPath,
      targetStorageRoot,
      dialect: 'sqlite',
    });

    expect(restored.restoredDbPath).toBe(path.resolve(targetDbPath));
    expect(restored.appliedMigrationsCount).toBe(5);
    expect(restored.tableCount).toBeGreaterThanOrEqual(25);
    expect(restored.restoredFilesCount).toBe(backup.fileCount);

    // Inspect restored SQLite database directly
    const rdb = new DatabaseSync(targetDbPath, { readOnly: true });
    try {
      const ordersCount = rdb.prepare('SELECT COUNT(*) AS cnt FROM orders').get() as { cnt: number };
      const usersCount = rdb.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
      const orderRow = rdb
        .prepare("SELECT guest_name FROM orders WHERE guest_name = 'Backup Test Buyer'")
        .get() as { guest_name?: string } | undefined;

      expect(ordersCount.cnt).toBeGreaterThanOrEqual(1);
      expect(usersCount.cnt).toBeGreaterThanOrEqual(10);
      expect(orderRow?.guest_name).toBe('Backup Test Buyer');
    } finally {
      rdb.close();
    }

    // Verify restored upload file bytes
    const restoredUploadPath = path.join(targetStorageRoot, sampleStorageKey);
    expect(fs.existsSync(restoredUploadPath)).toBe(true);
    expect(fs.readFileSync(restoredUploadPath).equals(samplePngBytes)).toBe(true);
  });

  it('rejects tampered backup payload or manifest checksum BEFORE overwriting target DB or uploads', async () => {
    const cleanArchive = path.join(workDir, 'snapshot-clean-for-tamper.tar.gz');
    await createBackup({
      dbPath: ctx.sqlitePath,
      storageRoot: ctx.storageRoot,
      outPath: cleanArchive,
      dialect: 'sqlite',
    });

    // Prepare sentinel target DB and uploads that must NOT be overwritten on tamper failure
    const sentinelDir = path.join(workDir, 'sentinel-target');
    const sentinelDbPath = path.join(sentinelDir, 'sentinel.sqlite');
    const sentinelStorageRoot = path.join(sentinelDir, 'uploads');
    const sentinelFilePath = path.join(sentinelStorageRoot, 'keep-me.txt');
    fs.mkdirSync(sentinelStorageRoot, { recursive: true });
    fs.writeFileSync(sentinelDbPath, 'SENTINEL-DB-BYTES', 'utf8');
    fs.writeFileSync(sentinelFilePath, 'SENTINEL-UPLOAD-BYTES', 'utf8');

    // Case A: Tamper an upload file inside the archive without updating manifest.json
    const extractA = path.join(workDir, 'tamper-a');
    fs.mkdirSync(extractA, { recursive: true });
    await tar.extract({ file: cleanArchive, cwd: extractA, strict: true });

    const extractedUpload = path.join(extractA, 'uploads', sampleStorageKey);
    const tamperedBytes = Buffer.from(fs.readFileSync(extractedUpload));
    tamperedBytes[tamperedBytes.length - 1] = (tamperedBytes[tamperedBytes.length - 1]! ^ 0xff) & 0xff;
    fs.writeFileSync(extractedUpload, tamperedBytes);

    const tamperedArchiveA = path.join(workDir, 'tampered-file.tar.gz');
    await tar.create(
      { gzip: true, file: tamperedArchiveA, cwd: extractA, portable: true },
      ['manifest.json', 'db', 'uploads']
    );

    await expect(
      restoreBackup({
        archivePath: tamperedArchiveA,
        targetDbPath: sentinelDbPath,
        targetStorageRoot: sentinelStorageRoot,
      })
    ).rejects.toThrow(/SHA-256 checksum mismatch/i);

    // Confirm sentinel target was untouched
    expect(fs.readFileSync(sentinelDbPath, 'utf8')).toBe('SENTINEL-DB-BYTES');
    expect(fs.readFileSync(sentinelFilePath, 'utf8')).toBe('SENTINEL-UPLOAD-BYTES');

    // Case B: Tamper manifest.json expected hash for db/database.sqlite
    const extractB = path.join(workDir, 'tamper-b');
    fs.mkdirSync(extractB, { recursive: true });
    await tar.extract({ file: cleanArchive, cwd: extractB, strict: true });

    const manifestPath = path.join(extractB, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      files: Array<{ archivePath: string; sha256: string; sizeBytes: number }>;
    };
    const dbEntry = manifest.files.find((f) => f.archivePath === 'db/database.sqlite')!;
    dbEntry.sha256 = crypto.createHash('sha256').update('forged').digest('hex');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    const tamperedArchiveB = path.join(workDir, 'tampered-manifest.tar.gz');
    await tar.create(
      { gzip: true, file: tamperedArchiveB, cwd: extractB, portable: true },
      ['manifest.json', 'db', 'uploads']
    );

    await expect(
      restoreBackup({
        archivePath: tamperedArchiveB,
        targetDbPath: sentinelDbPath,
        targetStorageRoot: sentinelStorageRoot,
      })
    ).rejects.toThrow(/SHA-256 checksum mismatch/i);

    // Confirm sentinel target remains untouched
    expect(fs.readFileSync(sentinelDbPath, 'utf8')).toBe('SENTINEL-DB-BYTES');
    expect(fs.readFileSync(sentinelFilePath, 'utf8')).toBe('SENTINEL-UPLOAD-BYTES');
  });
});
