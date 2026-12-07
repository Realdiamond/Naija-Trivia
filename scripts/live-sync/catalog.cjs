// Saves the target database's catalogue next to the data files, for build-full.mjs.
// Usage: node catalog.cjs local [persist folder] | preview | production
const { execFileSync } = require('child_process'); const fs = require('fs');
const env = process.argv[2]; if (!['local', 'preview', 'production'].includes(env)) { console.error('say which database: local, preview or production'); process.exit(1); }
const where = env === 'local' ? ['--local', ...(process.argv[3] ? ['--persist-to', process.argv[3]] : [])] : ['--remote', '--env', env];
const q = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', ...where, '--json', '--command', sql], { cwd: __dirname + '/../..', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }).toString())[0].results;
const save = (f, rows) => { fs.writeFileSync(__dirname + '/' + f, JSON.stringify(rows)); console.log(f, rows.length); };
save('new_services.json', q('SELECT id, slug, name, kind, duration_minutes d, capacity c, legacy_amelia_id l FROM services'));
save('new_events.json', q('SELECT id, slug, name, legacy_amelia_id l, duration_minutes d, capacity c, recurrence r, recurrence_weekday w, recurrence_time t FROM events'));
save('new_avail.json', q('SELECT service_id, weekday, start_time, end_time FROM availability'));
save('new_cohorts.json', q('SELECT c.service_id, s.legacy_amelia_id l, c.start_date, c.start_time FROM cohorts c JOIN services s ON s.id = c.service_id'));
