CREATE TABLE IF NOT EXISTS users (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  email      text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chats (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type       text NOT NULL CHECK (type IN ('direct', 'group')),
  name       text,
  -- "smallerUserId:largerUserId" for a direct chat. The unique constraint is what guarantees
  -- one chat per pair, even when both users open it at the same moment.
  direct_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((type = 'direct') = (direct_key IS NOT NULL)),
  CHECK ((type = 'group') = (name IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS chat_members (
  chat_id   uuid NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role      text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, user_id)
);

-- The primary key covers lookups by chat; this one covers "all chats of a user".
CREATE INDEX IF NOT EXISTS chat_members_user_id_idx ON chat_members (user_id);
