import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { pool } from '../src/db/pool.js';
import { api, createChat, createUser, resetDatabase } from './helpers.js';

let asha: string;
let ravi: string;

beforeEach(async () => {
  await resetDatabase();
  asha = await createUser('Asha');
  ravi = await createUser('Ravi');
});
afterAll(() => pool.end());

test('creates a chat, then returns the same one in either user order', async () => {
  const first = await api.post('/chat/create').send({ userAId: asha, userBId: ravi }).expect(201);
  const again = await api.post('/chat/create').send({ userAId: asha, userBId: ravi }).expect(200);
  const swapped = await api.post('/chat/create').send({ userAId: ravi, userBId: asha }).expect(200);

  expect(first.body).toEqual({ chatId: expect.any(String) });
  expect(again.body.chatId).toBe(first.body.chatId);
  expect(swapped.body.chatId).toBe(first.body.chatId);
});

test('20 simultaneous requests for one pair create exactly one chat', async () => {
  const ids = await Promise.all(
    Array.from({ length: 20 }, (_, i) => (i % 2 ? createChat(asha, ravi) : createChat(ravi, asha))),
  );

  expect(ids[0]).toEqual(expect.any(String));
  expect(new Set(ids).size).toBe(1);
  const { rows } = await pool.query('SELECT (SELECT count(*) FROM chats)::int AS chats, (SELECT count(*) FROM chat_members)::int AS members');
  expect(rows[0]).toEqual({ chats: 1, members: 2 });
});

test('rejects bad input when creating a chat', async () => {
  await api.post('/chat/create').send({ userAId: asha, userBId: asha }).expect(400);
  await api.post('/chat/create').send({ userAId: asha, userBId: 'not-a-uuid' }).expect(400);
  await api.post('/chat/create').send({ userAId: asha }).expect(400);
  await api.post('/chat/create').send().expect(400);
  await api.post('/chat/create').send({ userAId: asha, userBId: randomUUID() }).expect(404);
  await api.post('/chat/create').type('json').send('{"userAId":').expect(400);
});

test('lists only the chats of that user, with member ids', async () => {
  const meera = await createUser('Meera');
  const withRavi = await createChat(asha, ravi);
  await createChat(ravi, meera);

  const { body } = await api.get(`/user/${asha}/chats`).expect(200);

  expect(body.chats).toHaveLength(1);
  expect(body.chats[0]).toMatchObject({ chatId: withRavi, type: 'direct' });
  expect(body.chats[0].memberIds.toSorted()).toEqual([asha, ravi].toSorted());
});

test('a user without chats gets an empty list; an unknown user gets 404', async () => {
  const { body } = await api.get(`/user/${asha}/chats`).expect(200);
  expect(body).toEqual({ chats: [] });
  await api.get(`/user/${randomUUID()}/chats`).expect(404);
});

test('an email can be registered once', async () => {
  await api.post('/user').send({ name: 'A', email: 'same@example.com' }).expect(201);
  await api.post('/user').send({ name: 'B', email: 'SAME@example.com' }).expect(409);
});

test('unknown routes return a JSON 404', async () => {
  const { body } = await api.get('/nope').expect(404);
  expect(body).toEqual({ error: 'Route not found' });
});
