import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { AppError, ErrorCodes } from '@ecommerce/shared';
import type { StorageAdapter, StoreObjectInput, StoredObject } from './types.js';

export class LocalDiskStorageAdapter implements StorageAdapter {
  public readonly driver = 'local' as const;
  private readonly rootDir: string;

  constructor(storageRoot: string) {
    this.rootDir = path.resolve(storageRoot);
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  private resolveSafePath(storageKey: string): string {
    const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.includes('..')) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Invalid storage key');
    }
    const target = path.resolve(this.rootDir, normalized);
    if (!target.startsWith(this.rootDir + path.sep) && target !== this.rootDir) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Storage key escapes root directory');
    }
    return target;
  }

  public async putObject(input: StoreObjectInput): Promise<StoredObject> {
    const now = new Date();
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const id = crypto.randomUUID();
    const ext = input.extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
    const storageKey = `${input.category}/${yyyy}/${mm}/${id}.${ext}`;
    const fullPath = this.resolveSafePath(storageKey);

    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, input.buffer);

    return {
      storageKey,
      sizeBytes: input.buffer.length,
    };
  }

  public async getObjectStream(storageKey: string): Promise<NodeJS.ReadableStream> {
    const fullPath = this.resolveSafePath(storageKey);
    try {
      await fsp.access(fullPath, fs.constants.R_OK);
    } catch {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Stored file not found');
    }
    return fs.createReadStream(fullPath);
  }

  public async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(storageKey);
    try {
      return await fsp.readFile(fullPath);
    } catch {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Stored file not found');
    }
  }

  public async deleteObject(storageKey: string): Promise<void> {
    const fullPath = this.resolveSafePath(storageKey);
    try {
      await fsp.unlink(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  public async exists(storageKey: string): Promise<boolean> {
    const fullPath = this.resolveSafePath(storageKey);
    try {
      await fsp.access(fullPath, fs.constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
}
