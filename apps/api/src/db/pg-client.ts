import pg from 'pg';
import type { DbClient, DbDialect, DbExecutor, RunResult } from './client.js';

const { Pool } = pg;

function convertPlaceholders(sql: string): string {
  let idx = 0;
  let out = '';
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && !inDouble) {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingle && !inDouble) {
      idx += 1;
      out += `$${idx}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function normalizePgParams(params?: readonly unknown[]): unknown[] {
  if (!params || params.length === 0) return [];
  return params.map((v) => {
    if (v === undefined) return null;
    if (v instanceof Date) return v.toISOString();
    return v;
  });
}

class PgExecutor implements DbExecutor {
  public readonly dialect: DbDialect = 'postgres';
  private savepointSeq = 0;

  constructor(
    private readonly client: pg.Pool | pg.PoolClient,
    private readonly poolRef: pg.Pool | null = null
  ) {}

  public async query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<T[]> {
    const res = await this.client.query(convertPlaceholders(sql), normalizePgParams(params));
    return res.rows as T[];
  }

  public async get<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<T | undefined> {
    const res = await this.client.query(convertPlaceholders(sql), normalizePgParams(params));
    return res.rows[0] as T | undefined;
  }

  public async run(sql: string, params?: readonly unknown[]): Promise<RunResult> {
    const res = await this.client.query(convertPlaceholders(sql), normalizePgParams(params));
    const firstRow = res.rows?.[0] as { id?: number | bigint } | undefined;
    return {
      changes: res.rowCount ?? 0,
      lastInsertRowid: firstRow?.id ?? null,
    };
  }

  public async exec(sql: string): Promise<void> {
    await this.client.query(sql);
  }

  public async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    if (this.poolRef) {
      const conn = await this.poolRef.connect();
      const txExec = new PgExecutor(conn, null);
      try {
        await conn.query('BEGIN');
        const result = await fn(txExec);
        await conn.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await conn.query('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      } finally {
        conn.release();
      }
    }

    const sp = `sp_${++this.savepointSeq}`;
    await this.client.query(`SAVEPOINT ${sp}`);
    try {
      const result = await fn(this);
      await this.client.query(`RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (err) {
      await this.client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
      await this.client.query(`RELEASE SAVEPOINT ${sp}`);
      throw err;
    }
  }
}

export class PostgresDbClient extends PgExecutor implements DbClient {
  private readonly pool: pg.Pool;

  constructor(databaseUrl: string) {
    const pool = new Pool({ connectionString: databaseUrl });
    super(pool, pool);
    this.pool = pool;
  }

  public async ping(): Promise<boolean> {
    const row = await this.get<{ ok: number }>('SELECT 1 AS ok');
    return row?.ok === 1;
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }
}
