import { Router } from 'express';
import { z } from 'zod';
import { chatParams, messageId, messageParams, userId } from '../validation.js';
import * as service from './messages.service.js';

const text = z.string().trim().min(1).max(4000);

const sendBody = z.object({ senderId: userId, text });
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: messageId.optional(),
});
const readBody = z.object({ userId });
const lastSeenBody = z.object({ userId, messageId });
const editBody = z.object({ userId, text });
const deleteQuery = z.object({ userId });

export const messagesRouter = Router();

messagesRouter.post('/:chatId/message/send', async (req, res) => {
  const { chatId } = chatParams.parse(req.params);
  const body = sendBody.parse(req.body);
  res.status(201).json(await service.sendMessage(chatId, body.senderId, body.text));
});

messagesRouter.get('/:chatId/messages', async (req, res) => {
  const { chatId } = chatParams.parse(req.params);
  const { limit, before } = listQuery.parse(req.query);
  res.json({ messages: await service.listMessages(chatId, limit, before) });
});

messagesRouter.post('/:chatId/message/:messageId/read', async (req, res) => {
  const params = messageParams.parse(req.params);
  const body = readBody.parse(req.body);
  res.json(await service.markMessageRead(params.chatId, params.messageId, body.userId));
});

messagesRouter.post('/:chatId/lastseen', async (req, res) => {
  const { chatId } = chatParams.parse(req.params);
  const body = lastSeenBody.parse(req.body);
  res.json(await service.updateLastSeen(chatId, body.userId, body.messageId));
});

messagesRouter.patch('/:chatId/message/:messageId', async (req, res) => {
  const params = messageParams.parse(req.params);
  const body = editBody.parse(req.body);
  res.json(await service.editMessage(params.chatId, params.messageId, body.userId, body.text));
});

messagesRouter.delete('/:chatId/message/:messageId', async (req, res) => {
  const params = messageParams.parse(req.params);
  const query = deleteQuery.parse(req.query);
  await service.deleteMessage(params.chatId, params.messageId, query.userId);
  res.status(204).end();
});
