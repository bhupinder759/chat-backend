import { migrate } from '../src/db/migrate.js';
import { pool } from '../src/db/pool.js';

await migrate();
console.log('Database schema is up to date');
await pool.end();
