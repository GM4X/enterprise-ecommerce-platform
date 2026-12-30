import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { DbClient, DbDialect, DbExecutor, RunResult } from './client.js';

function normalizeParam(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return JSON.stringify(value);
}

function normalizeParams(params?: readonly unknown[]): SQLInputValue[] {
  if (!params || params.length === 0) return [];
  return params.map(normalizeParam);
}

class AsyncFifoMutex {
  private queue: Array<() => void> = [];
  private locked = false;

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }
    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next();
    } else {
      this.locked = false;
    }
  }
}

export class SqliteDbClient implements DbClient {
  public readonly dialect: DbDialect = 'sqlite';
  private readonly db: DatabaseSync;
  private readonly txMutex = new AsyncFifoMutex();
  private savepointSeq = 0;

  constructor(sqlitePath: string) {
    if (sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
    }
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  public async query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...normalizeParams(params));
    return rows as unknown as T[];
  }

  public async get<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<T | undefined> {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...normalizeParams(params));
    return row as unknown as T | undefined;
  }

  public async run(sql: string, params?: readonly unknown[]): Promise<RunResult> {
    const stmt = this.db.prepare(sql);
    const res = stmt.run(...normalizeParams(params));
    return {
      changes: Number(res.changes ?? 0),
      lastInsertRowid: res.lastInsertRowid ?? null,
    };
  }

  public async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  public async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const release = await this.txMutex.acquire();
    try {
      this.db.exec('BEGIN IMMEDIATE;');
      const txExecutor = this.createTxExecutor();
      try {
        const result = await fn(txExecutor);
        this.db.exec('COMMIT;');
        return result;
      } catch (err) {
        try {
          this.db.exec('ROLLBACK;');
        } catch {
          // ignore rollback error if connection already rolled back
        }
        throw err;
      }
    } finally {
      release();
    }
  }

  private createTxExecutor(): DbExecutor {
    const self = this;
    return {
      dialect: 'sqlite',
      query: (sql, params) => self.query(sql, params),
      get: (sql, params) => self.get(sql, params),
      run: (sql, params) => self.run(sql, params),
      exec: (sql) => self.exec(sql),
      async transaction<T>(innerFn: (tx: DbExecutor) => Promise<T>): Promise<T> {
        const sp = `sp_${++self.savepointSeq}`;
        self.db.exec(`SAVEPOINT ${sp};`);
        try {
          const res = await innerFn(this);
          self.db.exec(`RELEASE SAVEPOINT ${sp};`);
          return res;
        } catch (err) {
          self.db.exec(`ROLLBACK TO SAVEPOINT ${sp};`);
          self.db.exec(`RELEASE SAVEPOINT ${sp};`);
          throw err;
        }
      },
    };
  }

  public async ping(): Promise<boolean> {
    const row = await this.get<{ ok: number }>('SELECT 1 AS ok');
    return row?.ok === 1;
  }

  public async close(): Promise<void> {
    this.db.close();
  }
}
