// Builds a MIME email (text + HTML, optional .ics). Pure functions so they can be unit-tested.

export type Mail = {
  from: { name: string; address: string };
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  ics?: { filename: string; content: string };
};

/** Header values must never contain line breaks (prevents header injection). */
export const headerSafe = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const wrap76 = (s: string) => s.replace(/.{1,76}/g, '$&\r\n').trimEnd();
/** RFC 2047 encoded-word for non-ASCII header text. */
export const encodeWord = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

export function htmlToText(html: string): string {
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h\d|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();
}

/** The one email-address rule used by every form and by the mailer (so an address accepted at checkout can always be emailed). */
export const isEmail = (a: string) => a.length <= 254 && /^[^\s@<>",;:\\()\[\]]+@[^\s@<>",;:\\()\[\]]+\.[^\s@<>",;:\\()\[\]]{2,}$/.test(a);

export function buildMime(m: Mail, opts: { messageId: string; date?: Date }): string {
  if (!isEmail(m.to) || !isEmail(m.from.address) || (m.replyTo && !isEmail(m.replyTo))) throw new Error('bad address');
  const boundary = `b_${crypto.randomUUID().replace(/-/g, '')}`;
  const alt = `a_${crypto.randomUUID().replace(/-/g, '')}`;
  const headers = [
    `From: ${encodeWord(headerSafe(m.from.name))} <${m.from.address}>`,
    `To: ${m.to}`,
    ...(m.replyTo ? [`Reply-To: ${m.replyTo}`] : []),
    `Subject: ${encodeWord(headerSafe(m.subject))}`,
    `Date: ${(opts.date ?? new Date()).toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${headerSafe(opts.messageId)}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];
  const text = m.text ?? htmlToText(m.html);
  const parts = [
    `--${boundary}`, `Content-Type: multipart/alternative; boundary="${alt}"`, '',
    `--${alt}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(text)),
    `--${alt}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(m.html)),
    `--${alt}--`,
  ];
  if (m.ics) {
    const fn = headerSafe(m.ics.filename).replace(/[^\w.-]/g, '_');
    parts.push(`--${boundary}`, `Content-Type: text/calendar; charset=UTF-8; method=PUBLISH; name="${fn}"`, `Content-Disposition: attachment; filename="${fn}"`,
      'Content-Transfer-Encoding: base64', '', wrap76(b64(m.ics.content)));
  }
  parts.push(`--${boundary}--`, '');
  return [...headers, '', ...parts].join('\r\n');
}

/** SMTP DATA: lines starting with "." get an extra "." (dot-stuffing). */
export const dotStuff = (s: string) => s.replace(/\r\n\./g, '\r\n..').replace(/^\./, '..');

// ------------------------------------------------------------------ calendar file
const icsText = (s: string) => headerSafe(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
const icsFold = (line: string) => line.match(/.{1,73}/g)!.join('\r\n ');
export function buildIcs(ev: { uid: string; title: string; date: string; start: string; end: string; tz: string; location: string; description: string; weeks?: number }): string {
  const dt = (d: string, t: string) => `${d.replace(/-/g, '')}T${t.replace(':', '')}00`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pottery by Tolu//Bookings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${headerSafe(ev.uid)}`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`,
    `DTSTART;TZID=${ev.tz}:${dt(ev.date, ev.start)}`, `DTEND;TZID=${ev.tz}:${dt(ev.date, ev.end)}`,
    ...(ev.weeks && ev.weeks > 1 ? [`RRULE:FREQ=WEEKLY;COUNT=${ev.weeks}`] : []),
    `SUMMARY:${icsText(ev.title)}`, `LOCATION:${icsText(ev.location)}`, `DESCRIPTION:${icsText(ev.description)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
