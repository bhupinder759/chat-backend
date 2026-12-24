import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { pool } from '../src/db/pool.js';
import type { Message } from '../src/messages/messages.repository.js';

export const api = request(createApp());

export async function resetDatabase(): Promise<void> {
  await migrate();
  await pool.query('TRUNCATE users, chats, chat_members CASCADE');
}

export async function createUser(name = 'User'): Promise<string> {
  const res = await api.post('/user').send({ name, email: `${randomUUID()}@example.com` }).expect(201);
  return res.body.id as string;
}

export async function createChat(userAId: string, userBId: string): Promise<string> {
  const res = await api.post('/chat/create').send({ userAId, userBId });
  return res.body.chatId as string;
}

export async function send(chatId: string, senderId: string, text: string): Promise<Message> {
  const res = await api.post(`/chat/${chatId}/message/send`).send({ senderId, text }).expect(201);
  return res.body as Message;
}
