import { pool, type Queryable } from '../db/pool.js';

export type ChatType = 'direct' | 'group';
export type MemberRole = 'admin' | 'member';

export interface ChatSummary {
  chatId: string;
  type: ChatType;
  name: string | null;
  memberIds: string[];
  createdAt: Date;
}

/** Inserts the direct chat, or returns undefined when this pair already has one. */
export async function insertDirectChat(directKey: string, db: Queryable): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO chats (type, direct_key) VALUES ('direct', $1)
     ON CONFLICT (direct_key) DO NOTHING
     RETURNING id`,
    [directKey],
  );
  return rows[0]?.id;
}

export async function findDirectChatId(directKey: string, db: Queryable = pool): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string }>('SELECT id FROM chats WHERE direct_key = $1', [directKey]);
  return rows[0]?.id;
}

export async function insertGroupChat(name: string, db: Queryable): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO chats (type, name) VALUES ('group', $1) RETURNING id`,
    [name],
  );
  return rows[0]!.id;
}

export async function renameChat(chatId: string, name: string): Promise<void> {
  await pool.query('UPDATE chats SET name = $2 WHERE id = $1', [chatId, name]);
}

export async function insertMembers(
  chatId: string,
  userIds: string[],
  role: MemberRole,
  db: Queryable,
): Promise<void> {
  await db.query(
    `INSERT INTO chat_members (chat_id, user_id, role)
     SELECT $1, unnest($2::uuid[]), $3
     ON CONFLICT DO NOTHING`,
    [chatId, userIds, role],
  );
}

export async function deleteMember(chatId: string, userId: string, db: Queryable): Promise<boolean> {
  const { rowCount } = await db.query('DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2', [
    chatId,
    userId,
  ]);
  return rowCount === 1;
}

/** Makes the longest-standing member an admin if the group has none left. */
export async function ensureGroupHasAdmin(chatId: string, db: Queryable): Promise<void> {
  await db.query(
    `UPDATE chat_members SET role = 'admin'
     WHERE chat_id = $1
       AND NOT EXISTS (SELECT 1 FROM chat_members WHERE chat_id = $1 AND role = 'admin')
       AND user_id = (SELECT user_id FROM chat_members WHERE chat_id = $1 ORDER BY joined_at, user_id LIMIT 1)`,
    [chatId],
  );
}

/** Row lock: membership changes of one group run one after another. */
export async function lockChat(chatId: string, db: Queryable): Promise<void> {
  await db.query('SELECT 1 FROM chats WHERE id = $1 FOR UPDATE', [chatId]);
}

export async function countMembers(chatId: string, db: Queryable): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM chat_members WHERE chat_id = $1',
    [chatId],
  );
  return rows[0]!.count;
}

/** The chat's type and this user's role in it. Role is null when the user is not a member. */
export async function findMembership(
  chatId: string,
  userId: string,
  db: Queryable = pool,
): Promise<{ type: ChatType; role: MemberRole | null } | undefined> {
  const { rows } = await db.query<{ type: ChatType; role: MemberRole | null }>(
    `SELECT c.type, m.role
     FROM chats c
     LEFT JOIN chat_members m ON m.chat_id = c.id AND m.user_id = $2
     WHERE c.id = $1`,
    [chatId, userId],
  );
  return rows[0];
}

export async function chatExists(chatId: string): Promise<boolean> {
  const { rowCount } = await pool.query('SELECT 1 FROM chats WHERE id = $1', [chatId]);
  return rowCount === 1;
}

const CHAT_SUMMARY = `
  SELECT c.id AS "chatId", c.type, c.name, c.created_at AS "createdAt",
         (SELECT coalesce(array_agg(m.user_id::text ORDER BY m.joined_at, m.user_id), '{}')
          FROM chat_members m WHERE m.chat_id = c.id) AS "memberIds"
  FROM chats c`;

export async function findChat(chatId: string, db: Queryable = pool): Promise<ChatSummary | undefined> {
  const { rows } = await db.query<ChatSummary>(`${CHAT_SUMMARY} WHERE c.id = $1`, [chatId]);
  return rows[0];
}

export async function findChatsOfUser(userId: string): Promise<ChatSummary[]> {
  const { rows } = await pool.query<ChatSummary>(
    `${CHAT_SUMMARY}
     JOIN chat_members me ON me.chat_id = c.id AND me.user_id = $1
     ORDER BY c.created_at DESC, c.id`,
    [userId],
  );
  return rows;
}
