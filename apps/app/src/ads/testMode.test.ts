import { afterEach, describe, expect, it } from 'vitest';
import { adUnit, useAdsTestMode } from './testMode';

describe('test ads', () => {
  afterEach(() => useAdsTestMode.setState({ on: false }));

  it("uses our unit for players, and Google's test unit for staff and builds without one", () => {
    useAdsTestMode.setState({ on: false });
    expect(adUnit('ca-app-pub-1/2', 'test-unit')).toBe('ca-app-pub-1/2');
    expect(adUnit(undefined, 'test-unit')).toBe('test-unit');
    useAdsTestMode.setState({ on: true });
    expect(adUnit('ca-app-pub-1/2', 'test-unit')).toBe('test-unit');
  });
});
