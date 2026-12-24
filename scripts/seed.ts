import { pool } from '../src/db/pool.js';

// Fixed ids, so the README and Postman examples work as they are.
const users = [
  ['11111111-1111-4111-8111-111111111111', 'Asha', 'asha@example.com'],
  ['22222222-2222-4222-8222-222222222222', 'Ravi', 'ravi@example.com'],
  ['33333333-3333-4333-8333-333333333333', 'Meera', 'meera@example.com'],
];

for (const user of users) {
  await pool.query('INSERT INTO users (id, name, email) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', user);
}
console.table(users.map(([id, name, email]) => ({ id, name, email })));
await pool.end();
