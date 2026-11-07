/**
 * Source links (the owner's ask of 7 Nov 2026): the checker says whether a link opens, and never
 * goes anywhere but the public internet, even when a site redirects.
 */
import { describe, expect, it } from 'vitest';
import { checkSources, makeLinkChecker, privateAddress } from '../src/content/links';

const answer = (status: number, location?: string) =>
  new Response(null, { status, headers: location ? { location } : {} });

function checker(pages: Record<string, () => Response>, hosts: Record<string, string[]> = {}) {
  const asked: string[] = [];
  const check = makeLinkChecker({
    resolve: async (host) => {
      const found = hosts[host] ?? ['93.184.216.34'];
      if (found.length === 0) throw new Error('ENOTFOUND');
      return found;
    },
    fetchImpl: (async (url: URL) => {
      asked.push(String(url));
      const page = pages[String(url)];
      if (!page) throw new Error('timeout');
      return page();
    }) as unknown as typeof fetch,
  });
  return { check, asked };
}

describe('source links', () => {
  it('opens, is gone, or turns the check away', async () => {
    const { check } = checker({
      'https://en.wikipedia.org/wiki/Egusi': () => answer(200),
      'https://en.wikipedia.org/wiki/Nothing_here': () => answer(404),
      'https://guardian.ng/a': () => answer(403),
      'https://old.example.com/': () => answer(301, 'https://en.wikipedia.org/wiki/Egusi'),
    });
    expect(await check('https://en.wikipedia.org/wiki/Egusi')).toEqual({ status: 'ok', detail: 'it opens' });
    expect(await check('https://en.wikipedia.org/wiki/Nothing_here')).toEqual({
      status: 'broken',
      detail: 'the page answers 404 (not found)',
    });
    expect((await check('https://guardian.ng/a')).status).toBe('unsure');
    expect((await check('https://old.example.com/')).status).toBe('ok');
    expect((await check('https://slow.example.com/')).detail).toBe("the site didn't answer in time");
    expect(await check('not a link')).toEqual({ status: 'broken', detail: 'it is not a web address' });
    expect((await check('ftp://example.com/file')).status).toBe('broken');
  });

  it('never opens a private or local address, not even through a redirect', async () => {
    const { check, asked } = checker(
      { 'https://trick.example.com/': () => answer(302, 'http://169.254.169.254/latest/meta-data') },
      { 'inside.example.com': ['10.0.0.5'], 'gone.example.com': [] },
    );
    expect(await check('http://127.0.0.1:3000/admin')).toEqual({
      status: 'broken',
      detail: 'it is not a public web address',
    });
    expect((await check('https://inside.example.com/')).detail).toBe('it is not a public web address');
    expect((await check('https://trick.example.com/')).detail).toBe('it is not a public web address');
    expect((await check('https://gone.example.com/')).detail).toBe("the site gone.example.com doesn't exist");
    // Only the public first hop was ever asked for.
    expect(asked).toEqual(['https://trick.example.com/']);
    for (const ip of [
      '10.1.2.3',
      '172.20.0.1',
      '192.168.1.1',
      '127.0.0.1',
      '::1',
      'fd00::1',
      '::ffff:10.0.0.1',
    ]) {
      expect(privateAddress(ip), ip).toBe(true);
    }
    expect(privateAddress('8.8.8.8')).toBe(false);
  });

  it('checks every link in a cell: slang cites two pages', async () => {
    const { check } = checker({
      'https://a.example.com/': () => answer(200),
      'https://b.example.com/': () => answer(404),
    });
    expect((await checkSources(check, 'https://a.example.com/ | https://b.example.com/')).status).toBe(
      'broken',
    );
    expect((await checkSources(check, 'https://a.example.com/')).status).toBe('ok');
    expect(await checkSources(check, '')).toEqual({ status: 'broken', detail: 'there is no source link' });
  });
});
