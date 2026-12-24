import { afterAll, beforeEach, expect, test } from 'vitest';
import { pool } from '../src/db/pool.js';
import { firestore } from '../src/firebase.js';
import { api, createChat, createUser, resetDatabase, send } from './helpers.js';

let admin: string;
let ravi: string;
let meera: string;
let chatId: string;

beforeEach(async () => {
  await resetDatabase();
  [admin, ravi, meera] = [await createUser('Admin'), await createUser('Ravi'), await createUser('Meera')];
  const res = await api
    .post('/chat/group/create')
    .send({ name: 'Team', createdBy: admin, memberIds: [ravi, ravi, admin] })
    .expect(201);
  expect(res.body).toMatchObject({ type: 'group', name: 'Team' });
  expect(res.body.memberIds.toSorted()).toEqual([admin, ravi].toSorted());
  chatId = res.body.chatId;
});
afterAll(async () => {
  await pool.end();
  await firestore.terminate();
});

test('a group needs someone besides its creator', async () => {
  await api.post('/chat/group/create').send({ name: 'Solo', createdBy: admin, memberIds: [admin] }).expect(400);
});

test('group messages collect read receipts from several members', async () => {
  await api.post(`/chat/${chatId}/members`).send({ requestedBy: admin, userIds: [meera] }).expect(200);
  const { messageId } = await send(chatId, admin, 'Hi team');

  await Promise.all(
    [ravi, meera].map((userId) => api.post(`/chat/${chatId}/message/${messageId}/read`).send({ userId }).expect(200)),
  );

  const { body } = await api.get(`/chat/${chatId}/messages`);
  const readers = body.messages[0].readBy.map((r: { userId: string }) => r.userId);
  expect(readers.toSorted()).toEqual([ravi, meera].toSorted());
});

test('only an admin can rename the group or change its members', async () => {
  await api.patch(`/chat/${chatId}`).send({ requestedBy: ravi, name: 'Mine' }).expect(403);
  await api.post(`/chat/${chatId}/members`).send({ requestedBy: ravi, userIds: [meera] }).expect(403);
  await api.delete(`/chat/${chatId}/members/${admin}?requestedBy=${ravi}`).expect(403);

  const { body } = await api.patch(`/chat/${chatId}`).send({ requestedBy: admin, name: 'New' }).expect(200);
  expect(body.name).toBe('New');
});

test('a removed member loses access', async () => {
  await api.delete(`/chat/${chatId}/members/${ravi}?requestedBy=${admin}`).expect(204);
  await api.post(`/chat/${chatId}/message/send`).send({ senderId: ravi, text: 'Hi' }).expect(403);
  expect((await api.get(`/user/${ravi}/chats`)).body.chats).toEqual([]);
});

test('when the only admin leaves, the next member becomes admin', async () => {
  await api.delete(`/chat/${chatId}/members/${admin}?requestedBy=${admin}`).expect(204);
  await api.patch(`/chat/${chatId}`).send({ requestedBy: ravi, name: 'Ravi runs this' }).expect(200);
});

test('group actions are refused on a direct chat', async () => {
  const direct = await createChat(admin, ravi);
  await api.post(`/chat/${direct}/members`).send({ requestedBy: admin, userIds: [meera] }).expect(400);
  await api.delete(`/chat/${direct}/members/${admin}?requestedBy=${admin}`).expect(400);
});
