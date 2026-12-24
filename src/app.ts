import express from 'express';
import { chatsRouter } from './chats/chats.routes.js';
import { errorHandler, notFound } from './errors.js';
import { messagesRouter } from './messages/messages.routes.js';
import { usersRouter } from './users/users.routes.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/user', usersRouter);
  app.use('/chat', chatsRouter);
  app.use('/chat', messagesRouter);

  app.use(() => {
    throw notFound('Route not found');
  });
  app.use(errorHandler);
  return app;
}
