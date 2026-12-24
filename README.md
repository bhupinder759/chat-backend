# Chat Backend

A chat backend in **Node.js + TypeScript (strict)**. Users, chats and members are stored in **PostgreSQL**. Messages, read receipts and last seen markers are stored in **Firebase Firestore**.

It covers all six APIs of the task and both bonus items (group chats, message edit and delete).

## Run it

You need Node.js 22+ and Docker. No Firebase account is needed: Docker Compose starts PostgreSQL and a local Firestore emulator.

```bash
cp .env.example .env
docker compose up -d --wait
npm install
npm run db:migrate
npm run db:seed      # adds 3 users and prints their ids
npm run dev          # http://localhost:3000
```

Run the tests (they use the same two containers, with a separate test database):

```bash
npm test
```

To try the APIs, import `postman_collection.json` into Postman and run the requests in order. The chat and message ids are filled in for you.

### Use a real Firebase project

1. Create a project in the Firebase console and add a Firestore database in production mode.
2. Project settings > Service accounts > Generate new private key. Save it as `service-account.json` (git-ignored).
3. In `.env`, remove `FIRESTORE_EMULATOR_HOST` and set `FIREBASE_PROJECT_ID` and `GOOGLE_APPLICATION_CREDENTIALS=./service-account.json`.

## APIs

| Method | Path | Input | Result |
|---|---|---|---|
| POST | `/chat/create` | `userAId`, `userBId` | `{ chatId }`: 201 if new, 200 if it already existed |
| POST | `/chat/:chatId/message/send` | `senderId`, `text` | The stored message |
| GET | `/chat/:chatId/messages?limit=50` | optional `before=<messageId>` | The newest messages, oldest first |
| POST | `/chat/:chatId/message/:messageId/read` | `userId` | The message with its `readBy` list |
| POST | `/chat/:chatId/lastseen` | `userId`, `messageId` | The user's current marker |
| GET | `/user/:userId/chats` | | Chats with member ids, from PostgreSQL |

Bonus:

| Method | Path | Input | Who |
|---|---|---|---|
| PATCH | `/chat/:chatId/message/:messageId` | `userId`, `text` | Sender |
| DELETE | `/chat/:chatId/message/:messageId?userId=` | | Sender |
| POST | `/chat/group/create` | `name`, `createdBy`, `memberIds` | Creator becomes admin |
| PATCH | `/chat/:chatId` | `requestedBy`, `name` | Admin |
| POST | `/chat/:chatId/members` | `requestedBy`, `userIds` | Admin |
| DELETE | `/chat/:chatId/members/:userId?requestedBy=` | | Admin, or a member leaving |

`POST /user` (`name`, `email`) is a small extra, so you can create users without the seed script.

Errors are JSON, `{ "error": "..." }`, with status 400 (bad input), 403 (not a member or not allowed), 404 or 409.

```bash
curl -X POST localhost:3000/chat/create -H 'content-type: application/json' \
  -d '{"userAId":"11111111-1111-4111-8111-111111111111","userBId":"22222222-2222-4222-8222-222222222222"}'
```

## Data model

```
PostgreSQL                                  Firestore
users         id, name, email               chats/{chatId}/messages/{messageId}
chats         id, type, name, direct_key      senderId, text, createdAt, editedAt, deletedAt,
chat_members  chat_id, user_id, role          readBy: { userId: time }
                                            chats/{chatId}/lastSeen/{userId}
                                              messageId, messageCreatedAt, updatedAt
```

## Design decisions

- **One chat per pair.** The two user ids are sorted and joined into `direct_key`, which has a unique constraint. If both users open the chat at the same moment, the database lets one insert win and the other request returns the same chat.
- **Ordering.** Messages use Firestore's server timestamp, so order does not depend on the clock of an API server or a phone.
- **Paging.** `limit` returns the newest messages. Pass the oldest `messageId` you have as `before` to get the page before it.
- **Read receipts.** Kept in a map on the message, so listing messages needs no extra reads. The first read time is kept if a client sends the same receipt again. Groups are limited to 100 members, which keeps this map small.
- **Last seen only moves forward.** A delayed request for an older message is ignored. This check and the write run in one Firestore transaction.
- **Deleting is soft.** The text is wiped but the entry stays, so clients can show "message deleted".
- **Groups always have an admin.** If the last admin leaves, the longest-standing member becomes admin.

## Not included

- **Authentication.** The task passes user ids in the request, so the API trusts them. In production I would take the user from a verified token (for example Firebase Auth) and also check membership when reading messages.
- **Real-time delivery.** Clients poll `GET /messages`. WebSockets or Firestore listeners would be the next step.
- **Migrations tool.** `db/schema.sql` is safe to run again, which is enough for one version of the schema.

## Project structure

```
db/schema.sql       PostgreSQL tables
src/users           create user, list a user's chats
src/chats           direct chats and groups (routes > service > repository)
src/messages        messages, read receipts, last seen (Firestore)
tests               API tests against real PostgreSQL and the Firestore emulator
```
