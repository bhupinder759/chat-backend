import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { firestore } from './firebase.js';

const server = createApp().listen(config.PORT, (err) => {
  if (err) throw err;
  console.log(`Chat backend listening on http://localhost:${config.PORT}`);
});

function shutdown(): void {
  server.close(async () => {
    await Promise.all([pool.end(), firestore.terminate()]);
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
