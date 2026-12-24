import { Router } from 'express';
import { z } from 'zod';
import { chatParams, userId } from '../validation.js';
import * as service from './chats.service.js';

const groupName = z.string().trim().min(1).max(100);
const userIdList = z.array(userId).min(1).max(service.MAX_GROUP_MEMBERS);

const createChatBody = z.object({ userAId: userId, userBId: userId });
const createGroupBody = z.object({ name: groupName, createdBy: userId, memberIds: userIdList });
const renameGroupBody = z.object({ requestedBy: userId, name: groupName });
const addMembersBody = z.object({ requestedBy: userId, userIds: userIdList });
const memberParams = chatParams.extend({ userId });
const requestedByQuery = z.object({ requestedBy: userId });

export const chatsRouter = Router();

chatsRouter.post('/create', async (req, res) => {
  const { userAId, userBId } = createChatBody.parse(req.body);
  const { chatId, created } = await service.createOrGetDirectChat(userAId, userBId);
  res.status(created ? 201 : 200).json({ chatId });
});

chatsRouter.post('/group/create', async (req, res) => {
  const { name, createdBy, memberIds } = createGroupBody.parse(req.body);
  res.status(201).json(await service.createGroup(name, createdBy, memberIds));
});

chatsRouter.patch('/:chatId', async (req, res) => {
  const { chatId } = chatParams.parse(req.params);
  const { requestedBy, name } = renameGroupBody.parse(req.body);
  res.json(await service.renameGroup(chatId, requestedBy, name));
});

chatsRouter.post('/:chatId/members', async (req, res) => {
  const { chatId } = chatParams.parse(req.params);
  const { requestedBy, userIds } = addMembersBody.parse(req.body);
  res.json(await service.addGroupMembers(chatId, requestedBy, userIds));
});

chatsRouter.delete('/:chatId/members/:userId', async (req, res) => {
  const params = memberParams.parse(req.params);
  const { requestedBy } = requestedByQuery.parse(req.query);
  await service.removeGroupMember(params.chatId, requestedBy, params.userId);
  res.status(204).end();
});
