import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createIpLocator, isLocalIp, loadIpLocator, plainIp } from '../src/geo/ipLocation';

const locate = createIpLocator({
  country: (ip) => (ip.startsWith('102.') || ip.startsWith('2c0f:') ? 'NG' : ip === '8.8.8.8' ? 'US' : null),
  states: {
    // 102.89.32.0–102.89.47.255 is Lagos, 102.90.0.0–102.90.0.255 the FCT.
    v4: [
      [1717116928, 1717121023, 'LA'],
      [1717174272, 1717174527, 'FC'],
    ],
    v6: [['2c0ff5c0000000000000000000000000', '2c0ff5c0ffffffffffffffffffffffff', 'RI']],
  },
});

describe('where an IP address is', () => {
  it('gives the country, and the state for a Nigerian address in a known range', () => {
    expect(locate('102.89.32.10')).toEqual({ country: 'NG', state: 'LA' });
    expect(locate('102.90.0.200')).toEqual({ country: 'NG', state: 'FC' });
    expect(locate('102.95.1.1')).toEqual({ country: 'NG', state: null });
    expect(locate('2c0f:f5c0::1')).toEqual({ country: 'NG', state: 'RI' });
    expect(locate('8.8.8.8')).toEqual({ country: 'US', state: null });
  });

  it('reads an IPv4 address inside IPv6, and finds nothing for local addresses', () => {
    expect(plainIp('::ffff:102.89.32.10')).toBe('102.89.32.10');
    expect(locate('::ffff:102.89.32.10')).toEqual({ country: 'NG', state: 'LA' });
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '192.168.0.4',
      '172.20.0.1',
      '100.64.0.1',
      '::1',
      'fe80::1',
      'fd00::1',
    ])
      expect(isLocalIp(ip), ip).toBe(true);
    expect(locate('192.168.0.4')).toEqual({ country: null, state: null });
    expect(isLocalIp('102.89.32.10')).toBe(false);
  });

  it('finds nothing, without failing, when the files are not there', () => {
    const none = loadIpLocator(path.join(mkdtempSync(path.join(tmpdir(), 'geo-')), 'missing'));
    expect(none('102.89.32.10')).toEqual({ country: null, state: null });
  });
});
