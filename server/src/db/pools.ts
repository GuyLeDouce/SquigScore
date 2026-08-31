import pg from 'pg';
import type { Config } from '../config/env.js';
export type Pools = { app: pg.Pool; source?: pg.Pool };
export function createPools(c: Config): Pools {
  if (!c.DATABASE_URL) throw new Error('DATABASE_URL is required for database operations');
  const ssl = (enabled:boolean) => enabled ? { rejectUnauthorized: false } : undefined;
  const app = new pg.Pool({ connectionString:c.DATABASE_URL,max:c.DB_POOL_MAX,ssl:ssl(c.PGSSL),application_name:'ugly-collector-score' });
  const source = c.sourceDatabaseUrl ? new pg.Pool({ connectionString:c.sourceDatabaseUrl,max:c.SOURCE_DB_POOL_MAX,ssl:ssl(c.SOURCE_DB_SSL),application_name:'ugly-collector-score-readonly' }) : undefined;
  if (source) source.on('connect',(client)=>{ void client.query("SET default_transaction_read_only = on; SET statement_timeout = '10000ms';"); });
  return {app,source};
}
export async function transaction<T>(pool:pg.Pool, fn:(c:pg.PoolClient)=>Promise<T>) { const c=await pool.connect(); try { await c.query('BEGIN'); const result=await fn(c); await c.query('COMMIT'); return result; } catch(e){ await c.query('ROLLBACK'); throw e; } finally { c.release(); } }
