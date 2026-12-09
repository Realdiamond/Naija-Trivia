import { describe, expect, it } from 'vitest';
import { sdkUrl, squareTestBase } from './square';

describe('test stand-in for Square', () => {
  const dev = { ENVIRONMENT: 'development', SQUARE_ENV: 'sandbox', SQUARE_TEST_BASE: 'http://localhost:8796' } as any;
  it('is used on a developer machine', () => {
    expect(squareTestBase(dev)).toBe('http://localhost:8796');
    expect(sdkUrl(dev)).toBe('http://localhost:8796/sdk.js');
  });
  it('is never used on preview or production, or for other hosts', () => {
    expect(squareTestBase({ ...dev, ENVIRONMENT: 'preview' })).toBeNull();
    expect(squareTestBase({ ...dev, ENVIRONMENT: 'production' })).toBeNull();
    expect(squareTestBase({ ...dev, SQUARE_ENV: 'production' })).toBeNull();
    expect(squareTestBase({ ...dev, SQUARE_TEST_BASE: 'http://evil.example.com:80' })).toBeNull();
    expect(squareTestBase({ ...dev, SQUARE_TEST_BASE: 'http://localhost:8796/x' })).toBeNull();
    expect(sdkUrl({ ...dev, ENVIRONMENT: 'production', SQUARE_ENV: 'production' })).toBe('https://web.squarecdn.com/v1/square.js');
    expect(sdkUrl({ ...dev, ENVIRONMENT: 'preview' })).toBe('https://sandbox.web.squarecdn.com/v1/square.js');
  });
});
