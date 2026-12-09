import { describe, expect, it } from 'vitest';
import { checkApplePayFile } from './applepay';

describe('checkApplePayFile', () => {
  const real = '7B227073704964223A2239373943394538343346343131343044463144313833333344384634433045423239423742303045' + '0A';
  it('accepts the plain-text file exactly as given (a byte-order mark is dropped)', () => {
    expect(checkApplePayFile(real)).toEqual({ ok: true, file: real });
    expect(checkApplePayFile('﻿' + real)).toEqual({ ok: true, file: real });
  });
  it('refuses empty, short, huge, HTML or binary files', () => {
    for (const bad of ['', '   ', 'abc', 'A'.repeat(20001), '<script>alert(1)</script>' + real, real + '\u0000', 'café'.repeat(20)]) {
      expect(checkApplePayFile(bad).ok).toBe(false);
    }
  });
});
