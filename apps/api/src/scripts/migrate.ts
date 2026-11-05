import { createPool } from '../db';
import { migrate } from '../migrate';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
// A one-off job: two connections are plenty and leave the rest to the app (Essential-0 has 20).
const pool = createPool(url, 2);
try {
  const applied = await migrate(pool);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
} finally {
  await pool.end();
}
