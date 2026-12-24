import {
  FieldPath,
  FieldValue,
  type CollectionReference,
  type DocumentSnapshot,
  type Timestamp,
} from 'firebase-admin/firestore';
import { firestore } from '../firebase.js';

/*
 * Firestore layout:
 *   chats/{chatId}/messages/{messageId}  -> MessageDoc (read receipts live in its readBy map)
 *   chats/{chatId}/lastSeen/{userId}     -> LastSeenDoc
 */
interface MessageDoc {
  senderId: string;
  text: string | null;
  createdAt: Timestamp;
  editedAt: Timestamp | null;
  deletedAt: Timestamp | null;
  readBy: Record<string, Timestamp>;
}

interface LastSeenDoc {
  messageId: string;
  messageCreatedAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Message {
  messageId: string;
  senderId: string;
  /** null once the message is deleted. */
  text: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  readBy: { userId: string; readAt: string }[];
}

export interface LastSeen {
  userId: string;
  messageId: string;
  updatedAt: string;
}

const messagesOf = (chatId: string) =>
  firestore.collection('chats').doc(chatId).collection('messages') as CollectionReference<MessageDoc>;

const lastSeenOf = (chatId: string) =>
  firestore.collection('chats').doc(chatId).collection('lastSeen') as CollectionReference<LastSeenDoc>;

const iso = (timestamp: Timestamp) => timestamp.toDate().toISOString();

function toMessage(snapshot: DocumentSnapshot<MessageDoc>): Message | undefined {
  const doc = snapshot.data();
  if (!doc) return undefined;
  return {
    messageId: snapshot.id,
    senderId: doc.senderId,
    text: doc.text,
    createdAt: iso(doc.createdAt),
    editedAt: doc.editedAt && iso(doc.editedAt),
    deletedAt: doc.deletedAt && iso(doc.deletedAt),
    readBy: Object.entries(doc.readBy).map(([userId, readAt]) => ({ userId, readAt: iso(readAt) })),
  };
}

export async function findMessage(chatId: string, messageId: string): Promise<Message | undefined> {
  return toMessage(await messagesOf(chatId).doc(messageId).get());
}

export async function insertMessage(chatId: string, senderId: string, text: string): Promise<Message> {
  const ref = messagesOf(chatId).doc();
  // Server timestamp: order must not depend on the clocks of several API servers.
  await ref.create({
    senderId,
    text,
    createdAt: FieldValue.serverTimestamp(),
    editedAt: null,
    deletedAt: null,
    readBy: {},
  });
  return (await findMessage(chatId, ref.id))!;
}

/**
 * The newest `limit` messages, oldest first. With `before`, the page just older than that message.
 * Returns undefined when the `before` message does not exist.
 */
export async function findMessages(
  chatId: string,
  limit: number,
  before?: string,
): Promise<Message[] | undefined> {
  let query = messagesOf(chatId).orderBy('createdAt').limitToLast(limit);
  if (before) {
    const cursor = await messagesOf(chatId).doc(before).get();
    if (!cursor.exists) return undefined;
    // A snapshot cursor also compares document ids, so messages with equal timestamps are never skipped.
    query = query.endBefore(cursor);
  }
  const { docs } = await query.get();
  return docs.map((doc) => toMessage(doc)!);
}

/** Keeps the first read time: marking the same message again changes nothing. */
export async function markRead(chatId: string, messageId: string, userId: string): Promise<Message | undefined> {
  const ref = messagesOf(chatId).doc(messageId);
  await firestore.runTransaction(async (tx) => {
    const doc = (await tx.get(ref)).data();
    if (!doc || doc.readBy[userId]) return;
    tx.update(ref, new FieldPath('readBy', userId), FieldValue.serverTimestamp());
  });
  return findMessage(chatId, messageId);
}

/** Moves the marker forward only: a late request for an older message is ignored. */
export async function setLastSeen(
  chatId: string,
  userId: string,
  messageId: string,
): Promise<LastSeen | undefined> {
  const ref = lastSeenOf(chatId).doc(userId);
  const found = await firestore.runTransaction(async (tx) => {
    const message = (await tx.get(messagesOf(chatId).doc(messageId))).data();
    if (!message) return false;
    const seen = (await tx.get(ref)).data();
    if (!seen || seen.messageCreatedAt.valueOf() < message.createdAt.valueOf()) {
      tx.set(ref, { messageId, messageCreatedAt: message.createdAt, updatedAt: FieldValue.serverTimestamp() });
    }
    return true;
  });
  if (!found) return undefined;
  const doc = (await ref.get()).data()!;
  return { userId, messageId: doc.messageId, updatedAt: iso(doc.updatedAt) };
}

/** Returns false when the message was deleted in the meantime. */
export async function updateText(chatId: string, messageId: string, text: string): Promise<boolean> {
  const ref = messagesOf(chatId).doc(messageId);
  return firestore.runTransaction(async (tx) => {
    const doc = (await tx.get(ref)).data();
    if (!doc || doc.deletedAt) return false;
    tx.update(ref, { text, editedAt: FieldValue.serverTimestamp() });
    return true;
  });
}

/** Soft delete: the text is wiped, the entry stays so ordering, receipts and markers keep working. */
export async function softDelete(chatId: string, messageId: string): Promise<void> {
  await messagesOf(chatId).doc(messageId).update({ text: null, deletedAt: FieldValue.serverTimestamp() });
}
