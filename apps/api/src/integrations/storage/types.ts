import type { FileCategory } from '@ecommerce/shared';

export interface StoreObjectInput {
  category: FileCategory;
  extension: string;
  buffer: Buffer;
}

export interface StoredObject {
  storageKey: string;
  sizeBytes: number;
}

export interface StorageAdapter {
  readonly driver: 'local' | 's3';
  putObject(input: StoreObjectInput): Promise<StoredObject>;
  getObjectStream(storageKey: string): Promise<NodeJS.ReadableStream>;
  getObjectBuffer(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}
