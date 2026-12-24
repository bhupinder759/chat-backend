import { pool, withTransaction, type Queryable } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { findMissingUserIds } from '../users/users.repository.js';
import * as chats from './chats.repository.js';
import type { ChatSummary, ChatType, MemberRole } from './chats.repository.js';

export const MAX_GROUP_MEMBERS = 100;

async function requireUsers(ids: string[], db: Queryable = pool): Promise<void> {
  const missing = await findMissingUserIds(ids, db);
  if (missing.length > 0) throw notFound(`User not found: ${missing.join(', ')}`);
}

/** Every operation done by a user inside a chat goes through this check first. */
export async function requireMember(
  chatId: string,
  userId: string,
  db: Queryable = pool,
): Promise<{ type: ChatType; role: MemberRole }> {
  const membership = await chats.findMembership(chatId, userId, db);
  if (!membership) throw notFound('Chat not found');
  if (!membership.role) throw forbidden('User is not a member of this chat');
  return { type: membership.type, role: membership.role };
}

export async function requireChat(chatId: string): Promise<void> {
  if (!(await chats.chatExists(chatId))) throw notFound('Chat not found');
}

async function requireGroup(chatId: string, userId: string, db: Queryable = pool): Promise<MemberRole> {
  const { type, role } = await requireMember(chatId, userId, db);
  if (type !== 'group') throw badRequest('This action is only available for group chats');
  return role;
}

async function requireGroupAdmin(chatId: string, userId: string, db: Queryable = pool): Promise<void> {
  if ((await requireGroup(chatId, userId, db)) !== 'admin') {
    throw forbidden('Only a group admin can do this');
  }
}

async function getChat(chatId: string): Promise<ChatSummary> {
  const chat = await chats.findChat(chatId);
  if (!chat) throw notFound('Chat not found');
  return chat;
}

export async function createOrGetDirectChat(
  userAId: string,
  userBId: string,
): Promise<{ chatId: string; created: boolean }> {
  if (userAId === userBId) throw badRequest('userAId and userBId must be different users');
  await requireUsers([userAId, userBId]);

  // Sorted, so (A, B) and (B, A) give the same key.
  const directKey = [userAId, userBId].sort().join(':');
  const existing = await chats.findDirectChatId(directKey);
  if (existing) return { chatId: existing, created: false };

  return withTransaction(async (db) => {
    const chatId = await chats.insertDirectChat(directKey, db);
    if (!chatId) {
      // Another request created it between our lookup and our insert.
      const winner = await chats.findDirectChatId(directKey, db);
      if (!winner) throw new Error(`Direct chat ${directKey} disappeared after a conflict`);
      return { chatId: winner, created: false };
    }
    await chats.insertMembers(chatId, [userAId, userBId], 'member', db);
    return { chatId, created: true };
  });
}

export async function createGroup(name: string, createdBy: string, memberIds: string[]): Promise<ChatSummary> {
  const others = [...new Set(memberIds)].filter((id) => id !== createdBy);
  if (others.length === 0) throw badRequest('A group needs at least one member besides its creator');
  if (others.length + 1 > MAX_GROUP_MEMBERS) {
    throw badRequest(`A group can have at most ${MAX_GROUP_MEMBERS} members`);
  }
  await requireUsers([createdBy, ...others]);

  const chatId = await withTransaction(async (db) => {
    const id = await chats.insertGroupChat(name, db);
    await chats.insertMembers(id, [createdBy], 'admin', db);
    await chats.insertMembers(id, others, 'member', db);
    return id;
  });
  return getChat(chatId);
}

export async function renameGroup(chatId: string, requestedBy: string, name: string): Promise<ChatSummary> {
  await requireGroupAdmin(chatId, requestedBy);
  await chats.renameChat(chatId, name);
  return getChat(chatId);
}

export async function addGroupMembers(
  chatId: string,
  requestedBy: string,
  userIds: string[],
): Promise<ChatSummary> {
  const uniqueIds = [...new Set(userIds)];
  await withTransaction(async (db) => {
    await chats.lockChat(chatId, db);
    await requireGroupAdmin(chatId, requestedBy, db);
    await requireUsers(uniqueIds, db);
    await chats.insertMembers(chatId, uniqueIds, 'member', db);
    if ((await chats.countMembers(chatId, db)) > MAX_GROUP_MEMBERS) {
      throw badRequest(`A group can have at most ${MAX_GROUP_MEMBERS} members`);
    }
  });
  return getChat(chatId);
}

/** Admins can remove anyone; every member can remove themselves (leave). */
export async function removeGroupMember(chatId: string, requestedBy: string, userId: string): Promise<void> {
  await withTransaction(async (db) => {
    await chats.lockChat(chatId, db);
    if (requestedBy === userId) await requireGroup(chatId, requestedBy, db);
    else await requireGroupAdmin(chatId, requestedBy, db);

    if (!(await chats.deleteMember(chatId, userId, db))) {
      throw notFound('User is not a member of this chat');
    }
    await chats.ensureGroupHasAdmin(chatId, db);
  });
}

export async function listUserChats(userId: string): Promise<ChatSummary[]> {
  await requireUsers([userId]);
  return chats.findChatsOfUser(userId);
}
