import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../src/ids';
import { playerNumbers } from '../src/scripts/player-numbers';
import { createTestApp } from './helpers';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

// The test database is shared with other files, so this compares counts before and after. The
// players join in a month no other test uses (segments.test.ts counts joins in its own window).
const JOINED = '2027-07-15T12:00:00Z';

async function player(status: string, extra: { deleted?: boolean } = {}): Promise<string> {
  const id = newId('u');
  await t.pool.query(`INSERT INTO users (id, status, created_at, deleted_at) VALUES ($1, $2, $3, $4)`, [
    id,
    status,
    JOINED,
    extra.deleted ? JOINED : null,
  ]);
  return id;
}

describe('player numbers', () => {
  it('counts real players only: no bots, deleted accounts or staff members’ own accounts', async () => {
    const before = await playerNumbers(t.pool);

    await player('guest');
    await player('active');
    await player('bot');
    await player('active', { deleted: true });
    const staffPlayer = await player('active');
    await t.pool.query(
      `INSERT INTO admin_users (id, email, name, status, player_id) VALUES ($1, $2, 'Numbers', 'active', $3)`,
      [newId('adm'), `numbers-${staffPlayer}@sheyyousabi.app`, staffPlayer],
    );

    const after = await playerNumbers(t.pool);
    expect(after.players - before.players).toBe(2);
    expect(after.accounts - before.accounts).toBe(1);
    expect(after.guests - before.guests).toBe(1);
    expect(after.first_player_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof after.questions_live).toBe('number');
  });
});
