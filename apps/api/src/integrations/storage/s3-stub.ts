import type { StorageAdapter, StoreObjectInput, StoredObject } from './types.js';

/**
 * Production S3-compatible object storage adapter stub/interface.
 * Wire `@aws-sdk/client-s3` in production deployments setting STORAGE_DRIVER=s3.
 */
export class S3StorageAdapter implements StorageAdapter {
  public readonly driver = 's3' as const;

  constructor(
    private readonly options: {
      bucket: string;
      region: string;
      endpoint?: string;
    }
  ) {}

  public async putObject(_input: StoreObjectInput): Promise<StoredObject> {
    throw new Error(
      `S3StorageAdapter requires @aws-sdk/client-s3 configured for bucket '${this.options.bucket}'`
    );
  }

  public async getObjectStream(_storageKey: string): Promise<NodeJS.ReadableStream> {
    throw new Error('S3StorageAdapter is not configured for local runtime');
  }

  public async getObjectBuffer(_storageKey: string): Promise<Buffer> {
    throw new Error('S3StorageAdapter is not configured for local runtime');
  }

  public async deleteObject(_storageKey: string): Promise<void> {
    throw new Error('S3StorageAdapter is not configured for local runtime');
  }

  public async exists(_storageKey: string): Promise<boolean> {
    throw new Error('S3StorageAdapter is not configured for local runtime');
  }
}
