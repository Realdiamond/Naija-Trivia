import { describe, expect, it } from 'vitest';
import { explainError, smtpServer } from './mailbox';

describe('explainError', () => {
  it('names a wrong password', () => {
    expect(explainError('SMTP (auth) → 535 5.7.8 Error: authentication failed')!.text).toMatch(/refused the email password/);
    expect(explainError('SMTP (auth) → 535 x')!.retry).toBe(false);
  });
  it('names the spam filter (the old site\'s "DATA END command failed")', () => {
    expect(explainError('SMTP . → 554 5.7.1 rejected')!.text).toMatch(/spam filter/);
    expect(explainError('data not accepted. SMTP server error: DATA END command failed')!.text).toMatch(/spam filter/);
  });
  it('names a refused address, sending limits and an unreachable server', () => {
    expect(explainError('SMTP RCPT → 550 no such user')!.text).toMatch(/address was refused/);
    expect(explainError('SMTP MAIL → 451 4.7.1 rate limit')!.retry).toBe(true);
    expect(explainError('SMTP timeout')!.text).toMatch(/could not be reached/);
  });
  it('is empty when nothing went wrong', () => {
    expect(explainError(null)).toBeNull();
  });
});

describe('smtpServer', () => {
  const email = { smtp_host: 'smtp.hostinger.com', smtp_port: 587 };
  it('uses Hostinger with TLS on preview and production, whatever the test setting says', () => {
    for (const ENVIRONMENT of ['production', 'preview', undefined]) {
      expect(smtpServer({ ENVIRONMENT, SMTP_TEST_SERVER: 'localhost:2525' } as any, email)).toEqual({ host: 'smtp.hostinger.com', port: 587, plainLocal: false });
    }
  });
  it('only uses the stand-in server on a developer machine, and only on localhost', () => {
    expect(smtpServer({ ENVIRONMENT: 'development', SMTP_TEST_SERVER: 'localhost:2525' } as any, email)).toEqual({ host: '127.0.0.1', port: 2525, plainLocal: true });
    expect(smtpServer({ ENVIRONMENT: 'development', SMTP_TEST_SERVER: 'evil.example.com:25' } as any, email).plainLocal).toBe(false);
  });
});
