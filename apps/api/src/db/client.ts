import type { AppConfig } from '../config/env.js';

export type DbDialect = 'sqlite' | 'postgres';

export type SqlParam = string | number | bigint | boolean | Uint8Array | Buffer | null;

export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint | null;
}

export interface DbExecutor {
  readonly dialect: DbDialect;
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T | undefined>;
  run(sql: string, params?: readonly unknown[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
}

export interface DbClient extends DbExecutor {
  close(): Promise<void>;
  ping(): Promise<boolean>;
}

export async function createDbClient(config: AppConfig): Promise<DbClient> {
  if (config.dbDialect === 'postgres') {
    const { PostgresDbClient } = await import('./pg-client.js');
    return new PostgresDbClient(config.databaseUrl);
  }
  const { SqliteDbClient } = await import('./sqlite-client.js');
  return new SqliteDbClient(config.sqlitePath);
}
