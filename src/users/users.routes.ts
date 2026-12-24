import { Router } from 'express';
import { z } from 'zod';
import { listUserChats } from '../chats/chats.service.js';
import { conflict } from '../errors.js';
import { userId } from '../validation.js';
import { insertUser } from './users.repository.js';

const createUserBody = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().toLowerCase(),
});

export const usersRouter = Router();

usersRouter.post('/', async (req, res) => {
  const { name, email } = createUserBody.parse(req.body);
  const user = await insertUser(name, email);
  if (!user) throw conflict('Email is already registered');
  res.status(201).json(user);
});

usersRouter.get('/:userId/chats', async (req, res) => {
  const params = z.object({ userId }).parse(req.params);
  res.json({ chats: await listUserChats(params.userId) });
});
