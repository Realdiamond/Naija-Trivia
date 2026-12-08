// Minimal SMTP client for Cloudflare Workers: port 587 + STARTTLS + AUTH LOGIN (Hostinger).
// The password comes from the admin (stored encrypted) or a Worker secret (SMTP_PASSWORD), and is never logged.
import { connect } from 'cloudflare:sockets';
import { dotStuff } from './mime';

export type SmtpConfig = { host: string; port: number; user: string; pass: string; heloName: string; plainLocal?: boolean };
/** Developer machines only: the stand-in mail server (tests/e2e/fake-smtp.cjs) speaks without TLS. Never for a real server. */
const plainOk = (cfg: SmtpConfig) => !!cfg.plainLocal && (cfg.host === '127.0.0.1' || cfg.host === 'localhost');

class Conn {
  private buf = '';
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  constructor(private sock: { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }) {
    this.reader = sock.readable.getReader();
    this.writer = sock.writable.getWriter();
  }
  /** Before switching to TLS nothing may be left unread: leftover plain-text data could be injected by someone on the network. */
  release() { if (this.buf.length) throw new Error('SMTP unexpected data before TLS'); this.reader.releaseLock(); this.writer.releaseLock(); }
  async reply(): Promise<{ code: number; text: string }> {
    const dec = new TextDecoder();
    for (;;) {
      // a reply is complete when a line has "NNN " (space after code)
      const lines = this.buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) {
          const text = lines.slice(0, i + 1).join('\n');
          this.buf = lines.slice(i + 1).join('\r\n');
          return { code: Number(lines[i].slice(0, 3)), text };
        }
      }
      const { value, done } = await this.reader.read();
      if (done) throw new Error('SMTP connection closed');
      this.buf += dec.decode(value, { stream: true });
      if (this.buf.length > 64_000) throw new Error('SMTP reply too long');
    }
  }
  async send(line: string) { await this.writer.write(new TextEncoder().encode(line + '\r\n')); }
  async cmd(line: string, expect: number[], redact = false): Promise<string> {
    await this.send(line);
    const r = await this.reply();
    if (!expect.includes(r.code)) throw new Error(`SMTP ${redact ? '(auth)' : line.split(' ')[0]} → ${r.code} ${r.text.slice(0, 200)}`);
    return r.text;
  }
}

const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('SMTP timeout')), ms))]);

/** Connects, switches to TLS and logs in. Everything after STARTTLS, including the password, is encrypted. */
async function login(cfg: SmtpConfig) {
  const plain = plainOk(cfg);
  const socket = connect({ hostname: cfg.host, port: cfg.port }, { secureTransport: plain ? 'off' : 'starttls', allowHalfOpen: false });
  let c = new Conn(socket);
  const r = await c.reply();
  if (r.code !== 220) throw new Error(`SMTP greeting ${r.code}`);
  await c.cmd(`EHLO ${cfg.heloName}`, [250]);
  let tls: { close(): Promise<void> } = socket;
  if (!plain) {
    await c.cmd('STARTTLS', [220]);
    c.release();
    const t = socket.startTls();
    tls = t;
    c = new Conn(t);
    await c.cmd(`EHLO ${cfg.heloName}`, [250]);
  }
  await c.cmd('AUTH LOGIN', [334]);
  await c.cmd(btoa(cfg.user), [334], true);
  await c.cmd(btoa(cfg.pass), [235], true);
  return { c, tls };
}

/** bcc: an extra recipient that is not written in the email itself (the studio's copy of customer emails). */
export async function smtpSend(cfg: SmtpConfig, from: string, to: string, mime: string, bcc?: string): Promise<void> {
  await withTimeout((async () => {
    const { c, tls } = await login(cfg);
    await c.cmd(`MAIL FROM:<${from}>`, [250]);
    await c.cmd(`RCPT TO:<${to}>`, [250, 251]);
    if (bcc) { await c.send(`RCPT TO:<${bcc}>`); await c.reply(); } // a refused copy never blocks the customer's email
    await c.cmd('DATA', [354]);
    await c.send(dotStuff(mime));
    await c.cmd('.', [250]);
    await c.send('QUIT').catch(() => {});
    await tls.close().catch(() => {});
  })(), 25_000);
}

/** Only checks that the mailbox login works (nothing is sent). Used before saving a new password in the admin. */
export async function smtpCheck(cfg: SmtpConfig): Promise<void> {
  await withTimeout((async () => {
    const { c, tls } = await login(cfg);
    await c.send('QUIT').catch(() => {});
    await tls.close().catch(() => {});
  })(), 20_000);
}
