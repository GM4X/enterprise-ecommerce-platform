import type { AppConfig } from '../../config/env.js';
import { LocalDiskStorageAdapter } from './local-disk.js';
import { S3StorageAdapter } from './s3-stub.js';
import type { StorageAdapter } from './types.js';

export * from './types.js';
export * from './local-disk.js';
export * from './s3-stub.js';
export * from './db-storage.js';

export function createStorageAdapter(config: AppConfig): StorageAdapter {
  if (config.storageDriver === 's3') {
    return new S3StorageAdapter({
      bucket: process.env.S3_BUCKET ?? 'ecommerce-uploads',
      region: process.env.S3_REGION ?? 'us-east-1',
      endpoint: process.env.S3_ENDPOINT,
    });
  }
  return new LocalDiskStorageAdapter(config.storageRoot);
}
