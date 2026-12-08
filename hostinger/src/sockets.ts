// Stand-in for Cloudflare's `cloudflare:sockets` connect() on Node, so the site's email sender (src/notify/smtp.ts)
// runs unchanged: plain TCP, then STARTTLS (or TLS from the start). Certificates are always checked.
import net from 'node:net';
import tls from 'node:tls';

type Opts = { secureTransport?: 'off' | 'on' | 'starttls'; allowHalfOpen?: boolean };

function wrap(sock: net.Socket, hostname: string) {
  let onData: (b: Buffer) => void, onEnd: () => void, onErr: (e: Error) => void;
  let done = false;
  const readable = new ReadableStream<Uint8Array>({
    start(ctrl) {
      onData = (b) => { ctrl.enqueue(new Uint8Array(b)); if ((ctrl.desiredSize ?? 1) <= 0) sock.pause(); };
      onEnd = () => { if (!done) { done = true; try { ctrl.close(); } catch { /* closed */ } } };
      onErr = (e) => { if (!done) { done = true; try { ctrl.error(e); } catch { /* closed */ } } };
      sock.on('data', onData); sock.on('end', onEnd); sock.on('close', onEnd); sock.on('error', onErr);
    },
    pull() { sock.resume(); },
    cancel() { sock.destroy(); },
  }, { highWaterMark: 64 });
  const writable = new WritableStream<Uint8Array>({
    write(chunk) { return new Promise<void>((res, rej) => { sock.write(chunk, (e) => (e ? rej(e) : res())); }); },
    close() { return new Promise<void>((res) => { sock.end(() => res()); }); },
    abort() { sock.destroy(); },
  });
  const closed = new Promise<void>((res) => sock.once('close', () => res()));
  const opened = new Promise<void>((res, rej) => {
    if (sock instanceof tls.TLSSocket) sock.once('secureConnect', () => res()); else sock.once('connect', () => res());
    sock.once('error', rej);
  });
  opened.catch(() => {});
  return {
    readable, writable, closed, opened,
    async close() { sock.destroy(); },
    /** Upgrades this connection to TLS (STARTTLS). The caller has released its reader/writer first. */
    startTls() {
      sock.off('data', onData); sock.off('end', onEnd); sock.off('close', onEnd); sock.off('error', onErr);
      const t = tls.connect({ socket: sock, servername: hostname, minVersion: 'TLSv1.2', rejectUnauthorized: true });
      t.setTimeout(60_000, () => t.destroy(new Error('mail server timed out')));
      return wrap(t, hostname);
    },
  };
}

export function connect(address: { hostname: string; port: number } | string, opts: Opts = {}) {
  const a = typeof address === 'string' ? { hostname: address.split(':')[0], port: Number(address.split(':')[1]) } : address;
  const sock = opts.secureTransport === 'on'
    ? tls.connect({ host: a.hostname, port: a.port, servername: a.hostname, minVersion: 'TLSv1.2', rejectUnauthorized: true })
    : net.connect({ host: a.hostname, port: a.port });
  sock.setTimeout(60_000, () => sock.destroy(new Error('mail server timed out')));
  return wrap(sock, a.hostname);
}
