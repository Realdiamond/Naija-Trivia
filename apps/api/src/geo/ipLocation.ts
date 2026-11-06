/**
 * Where an IP address is, roughly: its country (DB-IP Country Lite) and, for Nigerian addresses,
 * the state (from DB-IP City Lite). Both are looked up here on the server; addresses are never
 * sent anywhere. The files come from scripts/geoip.mjs at build time; without them every lookup
 * is empty and the game works the same. Data: "IP Geolocation by DB-IP" (https://db-ip.com,
 * CC BY 4.0). Mobile networks route many Nigerian phones through Lagos or Abuja, so the state
 * is a hint, not a fact; the country is much surer.
 */
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import { Reader, type CountryResponse } from 'maxmind';
import type { FastifyBaseLogger } from 'fastify';

export interface IpLocation {
  /** ISO 3166-1, e.g. 'NG'. */
  country: string | null;
  /** For Nigerian addresses, the state as ISO 3166-2:NG (e.g. 'LA', 'FC'). */
  state: string | null;
}

export type LocateIp = (ip: string) => IpLocation;

/** Nigerian address ranges and their state: IPv4 as numbers, IPv6 as 32-digit hex. */
export interface NigerianStates {
  v4: Array<[number, number, string]>;
  v6: Array<[string, string, string]>;
}

const NOWHERE: IpLocation = { country: null, state: null };

/** An IPv4-mapped IPv6 address (::ffff:1.2.3.4) as the IPv4 address it carries. */
export function plainIp(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return mapped ? mapped[1]! : ip;
}

/** Loopback, private and link-local addresses: nowhere on the map. */
export function isLocalIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    );
  }
  return true;
}

function v4Key(ip: string): number {
  return ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
}

function v6Key(ip: string): string {
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::')
    ? [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right]
    : left;
  return groups.map((g) => g.padStart(4, '0')).join('');
}

/** The range holding key, by binary search over ranges sorted by start. */
function find<K extends number | string>(ranges: Array<[K, K, string]>, key: K): string | null {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [start, end, code] = ranges[mid]!;
    if (key < start) hi = mid - 1;
    else if (key > end) lo = mid + 1;
    else return code;
  }
  return null;
}

export function createIpLocator(sources: {
  country: (ip: string) => string | null;
  states: NigerianStates;
}): LocateIp {
  return (raw) => {
    const ip = plainIp(raw);
    if (isLocalIp(ip)) return NOWHERE;
    const country = sources.country(ip);
    const state =
      country === 'NG'
        ? isIP(ip) === 4
          ? find(sources.states.v4, v4Key(ip))
          : find(sources.states.v6, v6Key(ip))
        : null;
    return { country, state };
  };
}

/** The locator from GEOIP_DIR's files, or one that finds nothing when they are missing. */
export function loadIpLocator(dir: string, log?: FastifyBaseLogger): LocateIp {
  const countryFile = path.join(dir, 'country.mmdb');
  const statesFile = path.join(dir, 'ng-states.json');
  if (!existsSync(countryFile)) {
    log?.warn({ dir }, 'No IP location files: player locations are not recorded');
    return () => NOWHERE;
  }
  try {
    const reader = new Reader<CountryResponse>(readFileSync(countryFile));
    const states: NigerianStates = existsSync(statesFile)
      ? (JSON.parse(readFileSync(statesFile, 'utf8')) as NigerianStates)
      : { v4: [], v6: [] };
    return createIpLocator({
      country: (ip) => {
        try {
          return reader.get(ip)?.country?.iso_code ?? null;
        } catch {
          return null;
        }
      },
      states,
    });
  } catch (error) {
    log?.warn({ err: error, dir }, 'IP location files could not be read: player locations are not recorded');
    return () => NOWHERE;
  }
}
