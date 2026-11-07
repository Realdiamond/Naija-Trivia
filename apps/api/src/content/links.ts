/**
 * Does a question's source link open? (the owner's ask of 7 Nov 2026: some links in the bank
 * didn't work.) The question robot's links are checked before they are taken, and the bank's
 * links are checked in the background so reviewers see which ones are broken.
 *
 * The server opens addresses it didn't choose, so it only goes to the public internet: http or
 * https, never a private, loopback or link-local address (checked again at every redirect), a few
 * redirects at most, and a short timeout. It reads the status line, never the page.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** ok: it opens. broken: the page is gone (404, 410) or the site doesn't exist. unsure: the site
 *  turned the check away (403, 429, 5xx) or didn't answer in time; a person should try it. */
export type LinkStatus = 'ok' | 'broken' | 'unsure';

export interface LinkResult {
  status: LinkStatus;
  /** In words, for the robot and the console, e.g. "the page answers 404". */
  detail: string;
}

export type LinkChecker = (url: string) => Promise<LinkResult>;

const TIMEOUT_MS = 6_000;
const MAX_REDIRECTS = 4;
const USER_AGENT = 'Mozilla/5.0 (compatible; SheyYouSabiLinkCheck/1.0; +https://sheyyousabi.app)';

/** Every source in a cell: slang rows cite two pages as "url1 | url2". */
export const linksIn = (cell: string): string[] =>
  cell
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

function privateV4(ip: string): boolean {
  const [a = 0, b = 0] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

/** Not on the public internet: never opened. */
export function privateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return privateV4(ip);
  const v6 = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return privateV4(mapped[1]!);
  return (
    v6 === '::' ||
    v6 === '::1' ||
    v6.startsWith('fc') ||
    v6.startsWith('fd') ||
    v6.startsWith('fe8') ||
    v6.startsWith('fe9') ||
    v6.startsWith('fea') ||
    v6.startsWith('feb') ||
    v6.startsWith('ff')
  );
}

type Resolve = (host: string) => Promise<string[]>;
const resolveAll: Resolve = async (host) =>
  isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);

export function makeLinkChecker(options: { fetchImpl?: typeof fetch; resolve?: Resolve } = {}): LinkChecker {
  const fetchImpl = options.fetchImpl ?? fetch;
  const resolve = options.resolve ?? resolveAll;
  return async (raw) => {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return { status: 'broken', detail: 'it is not a web address' };
    }
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return { status: 'broken', detail: 'it is not a web address' };
      }
      let addresses: string[];
      try {
        const host = url.hostname.replace(/^\[|\]$/g, '');
        // An address typed as numbers is checked as it is, whatever the name lookup says.
        addresses = isIP(host) ? [host] : await resolve(host);
      } catch {
        return { status: 'broken', detail: `the site ${url.hostname} doesn't exist` };
      }
      if (addresses.length === 0 || addresses.some(privateAddress)) {
        return { status: 'broken', detail: 'it is not a public web address' };
      }
      let res: Response;
      try {
        res = await fetchImpl(url, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*' },
        });
      } catch {
        return { status: 'unsure', detail: "the site didn't answer in time" };
      }
      // Only the status matters: don't download the page.
      await res.body?.cancel().catch(() => undefined);
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        url = new URL(location, url);
        continue;
      }
      if (res.ok) return { status: 'ok', detail: 'it opens' };
      if (res.status === 404 || res.status === 410) {
        return { status: 'broken', detail: `the page answers ${res.status} (not found)` };
      }
      return { status: 'unsure', detail: `the site turned the check away (${res.status})` };
    }
    return { status: 'unsure', detail: 'it redirects too many times' };
  };
}

/** Every link in a cell, checked; the first that doesn't open decides. */
export async function checkSources(check: LinkChecker, cell: string): Promise<LinkResult> {
  const links = linksIn(cell);
  if (links.length === 0) return { status: 'broken', detail: 'there is no source link' };
  const results = await Promise.all(links.map(check));
  return (
    results.find((r) => r.status === 'broken') ?? results.find((r) => r.status === 'unsure') ?? results[0]!
  );
}
