// A stand-in mail server for local tests only (never a real server): speaks just enough SMTP for the website.
// Mail port 8798, control port 8797 (GET /__state, POST /__set {"password","spam","down"}, POST /__reset).
// Usage: node tests/e2e/fake-smtp.cjs   (local .dev.vars: SMTP_TEST_SERVER=localhost:8798)
const net = require('net');
const http = require('http');

const state = { password: 'right-mailbox-password', spam: false, down: false, logins: [], messages: [] };

net.createServer((sock) => {
  if (state.down) return sock.destroy();
  let buf = '', mode = 'cmd', user = '', msg = null;
  const say = (s) => sock.write(s + '\r\n');
  say('220 fake-smtp ready');
  sock.on('data', (d) => {
    buf += d.toString('utf8');
    for (;;) {
      if (mode === 'data') {
        const end = buf.indexOf('\r\n.\r\n');
        if (end < 0) return;
        msg.data = buf.slice(0, end); buf = buf.slice(end + 5); mode = 'cmd';
        if (state.spam) say('554 5.7.1 Message rejected: spam (DATA END)');
        else { state.messages.push(msg); say('250 2.0.0 queued'); }
        continue;
      }
      const i = buf.indexOf('\r\n');
      if (i < 0) return;
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (mode === 'user') { user = Buffer.from(line, 'base64').toString(); mode = 'pass'; say('334 UGFzc3dvcmQ6'); continue; }
      if (mode === 'pass') {
        const pass = Buffer.from(line, 'base64').toString();
        state.logins.push({ user, ok: pass === state.password });
        mode = 'cmd';
        if (pass === state.password) say('235 2.7.0 Authentication successful'); else say('535 5.7.8 Error: authentication failed');
        continue;
      }
      const cmd = line.split(' ')[0].toUpperCase();
      if (cmd === 'EHLO') { sock.write('250-fake-smtp\r\n250 AUTH LOGIN\r\n'); }
      else if (cmd === 'AUTH') { mode = 'user'; say('334 VXNlcm5hbWU6'); }
      else if (cmd === 'MAIL') { msg = { from: /<(.*)>/.exec(line)?.[1], to: [], data: '' }; say('250 OK'); }
      else if (cmd === 'RCPT') { msg.to.push(/<(.*)>/.exec(line)?.[1]); say('250 OK'); }
      else if (cmd === 'DATA') { mode = 'data'; say('354 go ahead'); }
      else if (cmd === 'QUIT') { say('221 bye'); sock.end(); }
      else say('502 not here');
    }
  });
  sock.on('error', () => {});
}).listen(8798, '127.0.0.1');

http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    if (req.url === '/__set') Object.assign(state, JSON.parse(body || '{}'));
    if (req.url === '/__reset') { state.messages = []; state.logins = []; state.spam = false; state.down = false; }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(state));
  });
}).listen(8797, '127.0.0.1');
console.log('fake smtp on 8798, control on 8797');
