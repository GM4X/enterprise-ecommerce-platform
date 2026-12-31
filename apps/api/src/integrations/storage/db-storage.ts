import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient } from '../../db/client.js';
import type { StorageAdapter, StoredObject, StoreObjectInput } from './types.js';

/**
 * Database-backed StorageAdapter storing file blobs in `file_blobs` (SQLite or PostgreSQL).
 * Ideal for serverless deployments (e.g., Vercel + Neon PostgreSQL) where local disk is ephemeral.
 */
export class DbStorageAdapter implements StorageAdapter {
  public readonly driver = 'local' as const;

  constructor(private readonly db: DbClient) {}

  public async putObject(input: StoreObjectInput): Promise<StoredObject> {
    const ext = input.extension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
    const id = crypto.randomUUID();
    const storageKey = `${input.category}/${id}.${ext}`;
    const dataBase64 = input.buffer.toString('base64');

    await this.db.run(
      `INSERT INTO file_blobs (storage_key, data_base64, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT (storage_key) DO UPDATE SET data_base64 = EXCLUDED.data_base64`,
      [storageKey, dataBase64, nowIso()]
    );

    return {
      storageKey,
      sizeBytes: input.buffer.length,
    };
  }

  public async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const row = await this.db.get<{ data_base64: string }>(
      'SELECT data_base64 FROM file_blobs WHERE storage_key = ?',
      [storageKey]
    );
    if (!row) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Stored object not found');
    }
    return Buffer.from(row.data_base64, 'base64');
  }

  public async getObjectStream(storageKey: string): Promise<NodeJS.ReadableStream> {
    const buf = await this.getObjectBuffer(storageKey);
    return Readable.from(buf);
  }

  public async deleteObject(storageKey: string): Promise<void> {
    await this.db.run('DELETE FROM file_blobs WHERE storage_key = ?', [storageKey]);
  }

  public async exists(storageKey: string): Promise<boolean> {
    const row = await this.db.get<{ storage_key: string }>(
      'SELECT storage_key FROM file_blobs WHERE storage_key = ?',
      [storageKey]
    );
    return Boolean(row);
  }
}
