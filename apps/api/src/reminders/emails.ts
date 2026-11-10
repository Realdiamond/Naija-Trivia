/**
 * The welcome and "we miss you" emails (the owner's ask of 10 Nov 2026; OK'd mock-up), in the
 * player's language, with a link that stops them. The link carries the player's id and a code
 * only this server can make, so anyone holding the email can stop (or restart) its reminders and
 * nothing else; mail apps get the same link as a one-click unsubscribe.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { emailHeader, type OutgoingEmail } from '../auth/email';

/** The code in a player's stop link. */
export function stopCode(secret: string, userId: string): string {
  return createHmac('sha256', secret).update(`reminder-emails:${userId}`).digest('base64url').slice(0, 24);
}

export function stopCodeOk(secret: string, userId: string, code: string): boolean {
  const expected = Buffer.from(stopCode(secret, userId));
  const given = Buffer.from(code);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** `chidi.okeke@gmail.com` → `chi•••@gmail.com`: enough for a player to know which address. */
export function maskAddress(address: string): string {
  const at = address.lastIndexOf('@');
  if (at < 1) return '•••';
  return `${address.slice(0, Math.min(3, at))}•••${address.slice(at)}`;
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface ReminderTo {
  userId: string;
  email: string;
  username: string | null;
  language: string;
}

interface Links {
  webUrl: string;
  secret: string;
  /** Where replies go (the support inbox), if set. */
  replyTo?: string;
}

interface Body {
  subject: string;
  heading: string;
  paragraphs: string[];
  /** Highlighted lines: [colour, text]. */
  boxes: ['green' | 'orange', string][];
  /** [emoji, bold start, rest]. */
  list: [string, string, string][];
  button: string;
}

function build(to: ReminderTo, links: Links, body: Body): OutgoingEmail {
  const pcm = to.language === 'pcm';
  const web = links.webUrl.replace(/\/+$/, '');
  const query = `u=${encodeURIComponent(to.userId)}&t=${stopCode(links.secret, to.userId)}`;
  const stopPage = `${web}/emails/stop?${query}`;
  const oneClick = `${web}/v1/emails/unsubscribe?${query}`;
  const play = `${web}/daily/play`;
  const footer = pcm
    ? 'You dey get this because you join Shey You Sabi?. We no dey send pass one reminder for one week.'
    : 'You get this because you signed up for Shey You Sabi?. We send at most one reminder a week.';
  const stopWords = 'Stop reminder emails';
  const bg = { green: '#E3F3EA', orange: '#FFF1E3' };
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#FFFDF7;font-family:Arial,Helvetica,sans-serif;color:#14231B">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto">
${emailHeader(web)}
<tr><td style="font-size:22px;font-weight:bold;padding-bottom:8px">${escape(body.heading)}</td></tr>
${body.paragraphs.map((p) => `<tr><td style="font-size:15px;line-height:1.45;padding-bottom:12px">${escape(p)}</td></tr>`).join('\n')}
${
  body.list.length > 0
    ? `<tr><td style="padding-bottom:16px"><table role="presentation" width="100%" style="background:#FFFFFF;border:1px solid #E8E2D2;border-radius:12px">
${body.list
  .map(
    ([emoji, bold, rest], i) =>
      `<tr><td style="padding:10px 14px;font-size:14px;line-height:1.4${i < body.list.length - 1 ? ';border-bottom:1px solid #F3EEE1' : ''}">${emoji} <b>${escape(bold)}</b> ${escape(rest)}</td></tr>`,
  )
  .join('\n')}
</table></td></tr>`
    : ''
}
${body.boxes.map(([colour, text]) => `<tr><td style="padding-bottom:12px"><div style="background:${bg[colour]};border-radius:12px;padding:12px 14px;font-size:14px;line-height:1.4">${escape(text)}</div></td></tr>`).join('\n')}
<tr><td style="padding:4px 0 16px"><a href="${play}" style="display:block;text-align:center;background:#008751;color:#FFFFFF;font-weight:bold;font-size:16px;padding:14px;border-radius:12px;text-decoration:none">${escape(body.button)}</a></td></tr>
<tr><td style="font-size:12px;color:#5A6660;line-height:1.5;border-top:1px solid #E8E2D2;padding-top:12px">${escape(footer)} <a href="${stopPage}" style="color:#006B40">${stopWords}</a></td></tr>
</table>
</body></html>`;
  const text = [
    body.heading,
    '',
    ...body.paragraphs,
    ...body.list.map(([, bold, rest]) => `- ${bold} ${rest}`),
    ...body.boxes.map(([, line]) => line),
    '',
    `${body.button}: ${play}`,
    '',
    `${footer} ${stopWords}: ${stopPage}`,
  ].join('\n');
  return {
    to: to.email,
    subject: body.subject,
    text,
    html,
    ...(links.replyTo ? { replyTo: links.replyTo } : {}),
    headers: {
      'List-Unsubscribe': `<${oneClick}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

export function welcomeEmail(to: ReminderTo, links: Links): OutgoingEmail {
  const name = to.username;
  if (to.language === 'pcm') {
    return build(to, links, {
      subject: name ? `Welcome, ${name}! Shey you sabi? 🇳🇬` : 'Welcome! Shey you sabi? 🇳🇬',
      heading: name ? `You don enter, ${name}! 🎉` : 'You don enter! 🎉',
      paragraphs: [
        'Shey You Sabi? na Naija trivia wey you go play with your own people, for English or Pidgin. Three ways to start:',
      ],
      list: [
        ['📅', 'Play today Daily.', '7 questions, the same one for everybody for Naija.'],
        name
          ? ['⚔️', 'Challenge your padi.', `Send dem your username: ${name}.`]
          : ['⚔️', 'Challenge your padi.', 'Find dem for the Play tab.'],
        ['🎉', 'Open party room', 'for your group chat, reach 20 people.'],
      ],
      boxes: [],
      button: 'Play today Daily',
    });
  }
  return build(to, links, {
    subject: name ? `Welcome to Shey You Sabi?, ${name}! 🇳🇬` : 'Welcome to Shey You Sabi?! 🇳🇬',
    heading: name ? `You're in, ${name}! 🎉` : "You're in! 🎉",
    paragraphs: [
      'Shey You Sabi? is Naija trivia you play with your own people, in English or Pidgin. Three ways to start:',
    ],
    list: [
      ['📅', "Play today's Daily.", '7 questions, the same for everybody in Naija.'],
      name
        ? ['⚔️', 'Duel your padi.', `Send them your username: ${name}.`]
        : ['⚔️', 'Duel your padi.', 'Find them on the Play tab.'],
      ['🎉', 'Start a party room', 'for your group chat, up to 20 players.'],
    ],
    boxes: [],
    button: "Play today's Daily",
  });
}

export interface ComebackFacts {
  /** Whole days since the player was last seen (2 or more). */
  daysAway: number;
  dailyId: number | null;
  bestStreak: number;
  /** Someone waiting on the player in a duel. */
  waitingOpponent: string | null;
}

export function comebackEmail(to: ReminderTo, links: Links, facts: ComebackFacts): OutgoingEmail {
  const name = to.username;
  const pcm = to.language === 'pcm';
  const boxes: Body['boxes'] = [];
  if (facts.bestStreak >= 2) {
    boxes.push([
      'orange',
      pcm
        ? `🔥 Your best streak na ${facts.bestStreak} days. Start new one today.`
        : `🔥 Your best streak is ${facts.bestStreak} days. Start a new one today.`,
    ]);
  }
  if (facts.waitingOpponent) {
    boxes.push([
      'green',
      pcm
        ? `⚔️ ${facts.waitingOpponent} dey wait you for your duel.`
        : `⚔️ ${facts.waitingOpponent} is waiting for you in your duel.`,
    ]);
  }
  const daily =
    facts.dailyId === null
      ? pcm
        ? 'Today Daily don land: 7 questions, like 2 minutes.'
        : "Today's Daily is up: 7 questions, about 2 minutes."
      : pcm
        ? `Today Daily #${facts.dailyId} don land: 7 questions, like 2 minutes.`
        : `Today's Daily #${facts.dailyId} is up: 7 questions, about 2 minutes.`;
  return build(to, links, {
    subject: pcm
      ? name
        ? `${name}, where you dey? Your Daily dey wait 👀`
        : 'Where you dey? Your Daily dey wait 👀'
      : name
        ? `${name}, your Daily is waiting 👀`
        : 'Your Daily is waiting 👀',
    heading: pcm
      ? `We never see you for ${facts.daysAway} days`
      : `We haven't seen you in ${facts.daysAway} days`,
    paragraphs: [daily],
    list: [],
    boxes,
    button: pcm ? 'Play today Daily' : "Play today's Daily",
  });
}
