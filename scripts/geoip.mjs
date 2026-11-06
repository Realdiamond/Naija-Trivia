/**
 * Fetches the free IP location data the API uses to tell where a player connects from (the
 * country, and the state for Nigerian addresses), from DB-IP's Lite databases (CC BY 4.0:
 * "IP Geolocation by DB-IP", https://db-ip.com). Run by the game's Heroku build:
 *
 *   node scripts/geoip.mjs <output dir>
 *
 * Writes country.mmdb (every address's country) and ng-states.json (Nigerian address ranges and
 * their state, taken from the city database). DB-IP publishes a new month on the 1st; this takes
 * the current month, or last month's while the new one is not out yet. If the download fails
 * the build goes on and the API simply records no location.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { gunzipSync, createGunzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const BASE = 'https://download.db-ip.com/free';

/** DB-IP's Nigerian state names ("Rivers State", "FCT", "Akwa Ibom State"), as ISO 3166-2:NG codes. */
const STATES = {
  abia: 'AB',
  adamawa: 'AD',
  'akwa ibom': 'AK',
  anambra: 'AN',
  bauchi: 'BA',
  bayelsa: 'BY',
  benue: 'BE',
  borno: 'BO',
  'cross river': 'CR',
  delta: 'DE',
  ebonyi: 'EB',
  edo: 'ED',
  ekiti: 'EK',
  enugu: 'EN',
  fct: 'FC',
  abuja: 'FC',
  'federal capital territory': 'FC',
  gombe: 'GO',
  imo: 'IM',
  jigawa: 'JI',
  kaduna: 'KD',
  kano: 'KN',
  katsina: 'KT',
  kebbi: 'KE',
  kogi: 'KO',
  kwara: 'KW',
  lagos: 'LA',
  nasarawa: 'NA',
  nassarawa: 'NA',
  niger: 'NI',
  ogun: 'OG',
  ondo: 'ON',
  osun: 'OS',
  oyo: 'OY',
  plateau: 'PL',
  rivers: 'RI',
  sokoto: 'SO',
  taraba: 'TA',
  yobe: 'YO',
  zamfara: 'ZA',
};

export function stateCode(name) {
  const key = name
    .toLowerCase()
    .replace(/\s+state$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return STATES[key] ?? null;
}

/** One line of DB-IP's CSV: fields, some in double quotes (which may hold commas). */
export function csvFields(line) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      fields.push(field);
      field = '';
    } else field += ch;
  }
  fields.push(field);
  return fields;
}

/** An address as a number: IPv4 as a plain number, IPv6 as a 32-digit hex string (sorts as text). */
export function ipKey(ip) {
  if (isIP(ip) === 4) return ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
  const [head, tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::')
    ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]
    : left;
  return groups
    .map((g) => g.padStart(4, '0'))
    .join('')
    .toLowerCase();
}

/**
 * The Nigerian rows of the city CSV as sorted ranges with their state, next ranges of the same
 * state joined: { v4: [[start, end, code]], v6: [[startHex, endHex, code]] }.
 */
export async function nigerianStates(lines) {
  const v4 = [];
  const v6 = [];
  for await (const line of lines) {
    if (!line.includes(',NG,')) continue;
    const [start, end, , country, stateprov] = csvFields(line);
    if (country !== 'NG' || !start || !end || !stateprov) continue;
    const code = stateCode(stateprov);
    if (!code) continue;
    (isIP(start) === 4 ? v4 : v6).push([ipKey(start), ipKey(end), code]);
  }
  const join = (ranges, next) => {
    ranges.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const out = [];
    for (const r of ranges) {
      const last = out[out.length - 1];
      if (last && last[2] === r[2] && next(last[1]) === r[0]) last[1] = r[1];
      else out.push([...r]);
    }
    return out;
  };
  const nextHex = (hex) => (BigInt(`0x${hex}`) + 1n).toString(16).padStart(32, '0');
  return { v4: join(v4, (n) => n + 1), v6: join(v6, nextHex) };
}

function months(now = new Date()) {
  const month = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return [month(now), month(last)];
}

async function fetchMonth(name) {
  for (const month of months()) {
    const res = await fetch(`${BASE}/dbip-${name}-${month}.${name.startsWith('city') ? 'csv' : 'mmdb'}.gz`);
    if (res.ok) return { month, res };
  }
  throw new Error(`DB-IP has no ${name} file for ${months().join(' or ')}`);
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: geoip.mjs <output dir>');
  mkdirSync(out, { recursive: true });

  const country = await fetchMonth('country-lite');
  writeFileSync(path.join(out, 'country.mmdb'), gunzipSync(Buffer.from(await country.res.arrayBuffer())));

  const city = await fetchMonth('city-lite');
  const lines = createInterface({ input: Readable.fromWeb(city.res.body).pipe(createGunzip()) });
  const states = await nigerianStates(lines);
  writeFileSync(
    path.join(out, 'ng-states.json'),
    JSON.stringify({ source: `DB-IP City Lite ${city.month}`, ...states }),
  );
  console.log(
    `IP locations: countries from DB-IP ${country.month}, ${states.v4.length + states.v6.length} Nigerian ranges from ${city.month}.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // The game still works without it: players' locations are just not recorded.
    console.warn(`IP locations not updated: ${error instanceof Error ? error.message : error}`);
  });
}
