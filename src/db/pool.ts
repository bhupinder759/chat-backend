import { Pool, type PoolClient } from 'pg';
import { config } from '../config.js';

export const pool = new Pool({ connectionString: config.DATABASE_URL });

/** An idle connection dropping (e.g. database restart) must not crash the process. */
pool.on('error', (err) => console.error('Idle PostgreSQL client error', err));

export type Queryable = Pick<PoolClient, 'query'>;

export async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
