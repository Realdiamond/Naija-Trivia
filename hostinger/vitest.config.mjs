// Unit tests for the Hostinger pieces: `npm test` here (MariaDB tests also need PBT_TEST_DB, see test/d1.mariadb.test.ts).
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [{ name: 'sql-text', transform(_code, id) { if (id.endsWith('.sql')) return { code: `export default ${JSON.stringify(readFileSync(id, 'utf8'))};`, map: null }; } }],
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
