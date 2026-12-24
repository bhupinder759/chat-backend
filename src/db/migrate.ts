import { readFile } from 'node:fs/promises';
import { pool } from './pool.js';

/** Applies db/schema.sql. Every statement is IF NOT EXISTS, so it is safe to run again. */
export async function migrate(): Promise<void> {
  const sql = await readFile(new URL('../../db/schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}
