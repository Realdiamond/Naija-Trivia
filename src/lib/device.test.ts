import { describe, expect, it } from 'vitest';
import { deviceLabel } from './device';

describe('deviceLabel', () => {
  it('names common browsers', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome on Android');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge on Windows');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox on Mac');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36')).toBe('Samsung Internet on Android');
    expect(deviceLabel('curl/8.5.0')).toBe('A script or program');
    expect(deviceLabel('')).toBe('Unknown device');
    expect(deviceLabel(null)).toBe('Unknown device');
  });
});

import { safePath } from './watch';
describe('safePath', () => {
  it('hides order links and token-like segments, keeps normal paths', () => {
    expect(safePath('/order/abc123')).toBe('/order/:id');
    expect(safePath('/admin/calendar/connect/9f8e7d6c5b4a39281706f5e4d3c2b1a0')).toBe('/admin/calendar/connect/:token');
    expect(safePath('/classes/wheel-throwing-for-beginners')).toBe('/classes/wheel-throwing-for-beginners');
    expect(safePath('/admin/bookings/123')).toBe('/admin/bookings/123');
  });
});
