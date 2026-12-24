import { z } from 'zod';

export const userId = z.uuid();
export const chatParams = z.object({ chatId: z.uuid() });
/** Firestore auto-generated ids are 20 letters and digits. */
export const messageId = z.string().regex(/^[A-Za-z0-9]{20}$/, 'Invalid message id');
export const messageParams = chatParams.extend({ messageId });
