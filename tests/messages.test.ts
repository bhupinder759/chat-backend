import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { pool } from '../src/db/pool.js';
import { firestore } from '../src/firebase.js';
import { api, createChat, createUser, resetDatabase, send } from './helpers.js';

const UNKNOWN_MESSAGE = 'A'.repeat(20);

let asha: string;
let ravi: string;
let outsider: string;
let chatId: string;

beforeEach(async () => {
  await resetDatabase();
  asha = await createUser('Asha');
  ravi = await createUser('Ravi');
  outsider = await createUser('Outsider');
  chatId = await createChat(asha, ravi);
});
afterAll(async () => {
  await pool.end();
  await firestore.terminate();
});

const texts = (body: { messages: { text: string }[] }) => body.messages.map((m) => m.text);

test('stores a message in Firestore with a server timestamp', async () => {
  const message = await send(chatId, asha, 'Hello');

  expect(message).toMatchObject({ senderId: asha, text: 'Hello', editedAt: null, deletedAt: null, readBy: [] });
  expect(Math.abs(Date.now() - Date.parse(message.createdAt))).toBeLessThan(60_000);

  const doc = await firestore.doc(`chats/${chatId}/messages/${message.messageId}`).get();
  expect(doc.data()).toMatchObject({ senderId: asha, text: 'Hello' });
});

test('only members can send, and the text is validated', async () => {
  const url = `/chat/${chatId}/message/send`;
  await api.post(url).send({ senderId: outsider, text: 'Hi' }).expect(403);
  await api.post(url).send({ senderId: asha, text: '   ' }).expect(400);
  await api.post(url).send({ senderId: asha, text: 'x'.repeat(4001) }).expect(400);
  await api.post(`/chat/${randomUUID()}/message/send`).send({ senderId: asha, text: 'Hi' }).expect(404);
});

test('returns the newest messages in ascending order and pages back without gaps', async () => {
  for (const n of [1, 2, 3, 4, 5]) await send(chatId, n % 2 ? asha : ravi, `m${n}`);

  const all = await api.get(`/chat/${chatId}/messages`).expect(200);
  expect(texts(all.body)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);

  const latest = await api.get(`/chat/${chatId}/messages?limit=2`).expect(200);
  expect(texts(latest.body)).toEqual(['m4', 'm5']);

  const older = await api.get(`/chat/${chatId}/messages?limit=2&before=${latest.body.messages[0].messageId}`);
  expect(texts(older.body)).toEqual(['m2', 'm3']);
});

test('paging works when messages share one timestamp', async () => {
  const sent = await Promise.all(Array.from({ length: 5 }, (_, i) => send(chatId, asha, `m${i}`)));
  const sameTime = new Date();
  const batch = firestore.batch();
  for (const m of sent) batch.update(firestore.doc(`chats/${chatId}/messages/${m.messageId}`), { createdAt: sameTime });
  await batch.commit();

  const seen: string[] = [];
  let before = '';
  for (let page = 0; page < 5; page++) {
    const { body } = await api.get(`/chat/${chatId}/messages?limit=2${before && `&before=${before}`}`).expect(200);
    if (body.messages.length === 0) break;
    seen.push(...texts(body));
    before = body.messages[0].messageId;
  }
  expect(seen.toSorted()).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
});

test('validates the message list query', async () => {
  await api.get(`/chat/${chatId}/messages?limit=0`).expect(400);
  await api.get(`/chat/${chatId}/messages?limit=101`).expect(400);
  await api.get(`/chat/${chatId}/messages?limit=abc`).expect(400);
  await api.get(`/chat/${chatId}/messages?before=${UNKNOWN_MESSAGE}`).expect(404);
  await api.get(`/chat/${randomUUID()}/messages`).expect(404);
});

test('a read receipt is stored once and keeps the first read time', async () => {
  const { messageId } = await send(chatId, asha, 'Hello');
  const url = `/chat/${chatId}/message/${messageId}/read`;

  const first = await api.post(url).send({ userId: ravi }).expect(200);
  const second = await api.post(url).send({ userId: ravi }).expect(200);

  expect(first.body.readBy).toEqual([{ userId: ravi, readAt: expect.any(String) }]);
  expect(second.body.readBy).toEqual(first.body.readBy);
});

test('rejects read receipts from outsiders, from the sender and for unknown messages', async () => {
  const { messageId } = await send(chatId, asha, 'Hello');
  await api.post(`/chat/${chatId}/message/${messageId}/read`).send({ userId: outsider }).expect(403);
  await api.post(`/chat/${chatId}/message/${messageId}/read`).send({ userId: asha }).expect(400);
  await api.post(`/chat/${chatId}/message/${UNKNOWN_MESSAGE}/read`).send({ userId: ravi }).expect(404);
});

test('last seen moves forward and ignores a late request for an older message', async () => {
  const older = await send(chatId, asha, 'older');
  const newer = await send(chatId, asha, 'newer');
  const seen = (messageId: string) => api.post(`/chat/${chatId}/lastseen`).send({ userId: ravi, messageId });

  expect((await seen(older.messageId).expect(200)).body.messageId).toBe(older.messageId);
  expect((await seen(newer.messageId).expect(200)).body.messageId).toBe(newer.messageId);
  expect((await seen(older.messageId).expect(200)).body.messageId).toBe(newer.messageId);

  await seen(UNKNOWN_MESSAGE).expect(404);
  await api.post(`/chat/${chatId}/lastseen`).send({ userId: outsider, messageId: newer.messageId }).expect(403);

  const doc = await firestore.doc(`chats/${chatId}/lastSeen/${ravi}`).get();
  expect(doc.data()).toMatchObject({ messageId: newer.messageId });
});

test('the sender can edit a message, nobody else can', async () => {
  const { messageId } = await send(chatId, asha, 'Helo');
  const url = `/chat/${chatId}/message/${messageId}`;

  const { body } = await api.patch(url).send({ userId: asha, text: 'Hello' }).expect(200);
  expect(body).toMatchObject({ text: 'Hello', editedAt: expect.any(String) });
  await api.patch(url).send({ userId: ravi, text: 'Hacked' }).expect(403);
});

test('delete wipes the text but keeps the entry; a deleted message cannot be edited', async () => {
  const { messageId } = await send(chatId, asha, 'Secret');
  const url = `/chat/${chatId}/message/${messageId}`;

  await api.delete(`${url}?userId=${ravi}`).expect(403);
  await api.delete(`${url}?userId=${asha}`).expect(204);
  await api.delete(`${url}?userId=${asha}`).expect(204);
  await api.patch(url).send({ userId: asha, text: 'Back' }).expect(409);

  const { body } = await api.get(`/chat/${chatId}/messages`).expect(200);
  expect(body.messages).toHaveLength(1);
  expect(body.messages[0]).toMatchObject({ messageId, text: null, deletedAt: expect.any(String) });
});
