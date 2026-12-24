import { requireChat, requireMember } from '../chats/chats.service.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import * as messages from './messages.repository.js';
import type { LastSeen, Message } from './messages.repository.js';

async function requireMessage(chatId: string, messageId: string): Promise<Message> {
  const message = await messages.findMessage(chatId, messageId);
  if (!message) throw notFound('Message not found');
  return message;
}

async function requireOwnMessage(chatId: string, messageId: string, userId: string): Promise<Message> {
  await requireMember(chatId, userId);
  const message = await requireMessage(chatId, messageId);
  if (message.senderId !== userId) throw forbidden('Only the sender can change this message');
  return message;
}

export async function sendMessage(chatId: string, senderId: string, text: string): Promise<Message> {
  await requireMember(chatId, senderId);
  return messages.insertMessage(chatId, senderId, text);
}

export async function listMessages(chatId: string, limit: number, before?: string): Promise<Message[]> {
  await requireChat(chatId);
  const page = await messages.findMessages(chatId, limit, before);
  if (!page) throw notFound('The "before" message does not exist in this chat');
  return page;
}

export async function markMessageRead(chatId: string, messageId: string, userId: string): Promise<Message> {
  await requireMember(chatId, userId);
  const message = await requireMessage(chatId, messageId);
  if (message.senderId === userId) throw badRequest('The sender cannot mark their own message as read');
  return (await messages.markRead(chatId, messageId, userId)) ?? message;
}

export async function updateLastSeen(chatId: string, userId: string, messageId: string): Promise<LastSeen> {
  await requireMember(chatId, userId);
  const lastSeen = await messages.setLastSeen(chatId, userId, messageId);
  if (!lastSeen) throw notFound('Message not found');
  return lastSeen;
}

export async function editMessage(
  chatId: string,
  messageId: string,
  userId: string,
  text: string,
): Promise<Message> {
  await requireOwnMessage(chatId, messageId, userId);
  if (!(await messages.updateText(chatId, messageId, text))) throw conflict('A deleted message cannot be edited');
  return requireMessage(chatId, messageId);
}

export async function deleteMessage(chatId: string, messageId: string, userId: string): Promise<void> {
  const message = await requireOwnMessage(chatId, messageId, userId);
  if (!message.deletedAt) await messages.softDelete(chatId, messageId);
}
