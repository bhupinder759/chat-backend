import { pool, type Queryable } from '../db/pool.js';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
}

/** Returns undefined when the email is already taken. */
export async function insertUser(name: string, email: string): Promise<User | undefined> {
  const { rows } = await pool.query<User>(
    `INSERT INTO users (name, email) VALUES ($1, $2)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, name, email, created_at AS "createdAt"`,
    [name, email],
  );
  return rows[0];
}

/** Which of the given ids do not exist. */
export async function findMissingUserIds(ids: string[], db: Queryable = pool): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>('SELECT id FROM users WHERE id = ANY($1::uuid[])', [ids]);
  const found = new Set(rows.map((row) => row.id));
  return ids.filter((id) => !found.has(id));
}
