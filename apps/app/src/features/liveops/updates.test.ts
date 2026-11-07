import { describe, expect, it } from 'vitest';
import { updateNeed } from './updates';

describe('asking for an update', () => {
  const versions = { latest: '0.3.0', min: '0.2.0' };

  it('asks first below the oldest version that works, and offers it below the newest', () => {
    expect(updateNeed('0.1.0', versions)).toBe('required');
    expect(updateNeed('0.2.0', versions)).toBe('available');
    expect(updateNeed('0.2.9', versions)).toBe('available');
    expect(updateNeed('0.3.0', versions)).toBeNull();
    expect(updateNeed('0.10.0', versions)).toBeNull();
  });

  it('stays quiet when staff set nothing, on the web, or for a version it cannot read', () => {
    expect(updateNeed('0.1.0', { latest: null, min: null })).toBeNull();
    expect(updateNeed('0.1.0', null)).toBeNull();
    expect(updateNeed('dev', versions)).toBeNull();
  });
});
