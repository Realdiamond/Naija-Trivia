/**
 * What each push says (doc 05 §4), in English or Pidgin by the player's language (FR-NOT-3),
 * and where tapping it goes in the app. The queue keeps the facts (`params`); the words are
 * chosen when the push goes out, so they follow a change of language.
 */
export type PushType =
  | 'your_turn'
  | 'duel_expiring'
  | 'duel_result'
  | 'friend_joined'
  | 'daily_live'
  | 'streak_warning'
  | 'comeback'
  | 'league_recap'
  | 'party_invite'
  | 'content_correction'
  /** To staff phones (step 2.9b), not players. */
  | 'staff_alert';

export type PushParams =
  | {
      type: 'your_turn';
      duel_id: string;
      /** challenge: round 1 is open and the duel waits on you; turn: a round opened for you;
       *  tiebreak: one question decides it. */
      kind: 'challenge' | 'turn' | 'tiebreak';
      opponent: string | null;
      /** The round that opened (from 8 Nov 2026; older queued pushes have none). */
      round?: number;
    }
  | { type: 'duel_expiring'; duel_id: string; opponent: string | null; hours: number; cancelled: boolean }
  | {
      type: 'duel_result';
      duel_id: string;
      opponent: string | null;
      result: 'win' | 'loss' | 'draw';
      forfeit: boolean;
      you: number;
      them: number;
    }
  | { type: 'friend_joined'; kind: 'request' | 'accepted'; user_id: string; name: string | null }
  | { type: 'daily_live'; daily_id: number; streak: number }
  /** 19:00 WAT: a streak of 2 days or more ends at midnight unless today's Daily is played. */
  | { type: 'streak_warning'; daily_id: number; streak: number }
  /** 18:00 WAT, once each time a player has been away 2 days (the owner's ask of 10 Nov 2026). */
  | { type: 'comeback'; daily_id: number | null }
  | {
      /** A question was corrected and this player's games were re-scored (FR-CON-7, step 2.6b-2). */
      type: 'content_correction';
      /** Points gained, over every game. */
      points: number;
      games: number;
      /** A duel whose result changed for this player, or the one game when there is only one. */
      duel_id: string | null;
      daily_id: number | null;
      result: 'won' | 'lost' | null;
      opponent: string | null;
    };

/** Android notification channels: players can switch each one off in the phone's settings. */
export type PushChannel = 'duels' | 'friends' | 'daily' | 'staff';

export interface RenderedPush {
  type: PushType;
  title: string;
  body: string;
  /** The app path to open, e.g. /duel/d_123. */
  url: string;
  channel: PushChannel;
  /** Ids for the app, e.g. { duel_id }. */
  data: Record<string, string>;
}

/** Turn pushes are what a duel needs to go on; every other kind counts toward the daily cap. */
export const TURN_TYPES: ReadonlySet<PushType> = new Set(['your_turn', 'duel_expiring']);
/** FR-NOT-2: at most this many other pushes per player per WAT day. */
export const DAILY_CAP = 4;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function renderPush(p: PushParams, language: string): RenderedPush {
  const pcm = language === 'pcm';
  switch (p.type) {
    case 'your_turn': {
      const name = p.opponent ?? (pcm ? 'your person' : 'your opponent');
      const words = {
        challenge: pcm
          ? [`${cap(name)} don challenge you! 🔥`, 'Na your turn. Show say you sabi pass am.']
          : [`${cap(name)} challenged you`, 'Your turn: play your rounds and show who sabi pass.'],
        turn: p.round
          ? pcm
            ? [`Na your turn vs ${name}! 🔥`, `Round ${p.round} don open. Oya, come show am say you sabi.`]
            : [`Your turn vs ${name}`, `Round ${p.round} is open. Your move.`]
          : pcm
            ? [`${cap(name)} don play, na your turn! 🔥`, 'Oya, come show am say you sabi.']
            : [`Your turn vs ${name}`, `${cap(name)} has played. Your move.`],
        tiebreak: pcm
          ? [`Una draw with ${name}! 😮`, 'One question go settle am. Answer now.']
          : [`It's a tie with ${name}!`, 'One question decides it. Answer now.'],
      }[p.kind];
      return duelPush(p.type, p.duel_id, words);
    }
    case 'duel_expiring': {
      const name = p.opponent ?? 'your opponent';
      const outcome = pcm
        ? p.cancelled
          ? 'the duel go cancel'
          : `${name} go win am`
        : p.cancelled
          ? 'the duel is cancelled'
          : `${name} wins the duel`;
      const hours = `${p.hours} ${p.hours === 1 ? 'hour' : 'hours'}`;
      return duelPush(
        p.type,
        p.duel_id,
        pcm
          ? [
              `Oya o! ${hours} remain for your duel with ${name}`,
              `Play your round before time finish, or ${outcome}.`,
            ]
          : [`${hours} left vs ${name}`, `Play your round before time runs out, or ${outcome}.`],
      );
    }
    case 'duel_result': {
      const name = p.opponent ?? (pcm ? 'your person' : 'your opponent');
      const score = `${p.you.toLocaleString('en-NG')} to ${p.them.toLocaleString('en-NG')}`;
      let words: [string, string];
      if (p.result === 'draw') {
        words = pcm
          ? ['Una draw! 🤝', `Nobody sabi pass. Rematch ${name}?`]
          : [`Draw with ${name}`, `${score}. Rematch?`];
      } else if (p.result === 'win') {
        words = p.forfeit
          ? pcm
            ? [`${cap(name)} no play on time. You win am! 👑`, 'Start another duel?']
            : [`${cap(name)} ran out of time. You win!`, 'Start another duel?']
          : pcm
            ? ['Na you get am today 👑', `You beat ${name}, ${score}.`]
            : [`You beat ${name}! 👑`, `${score}. See how you did.`];
      } else {
        words = p.forfeit
          ? pcm
            ? [`Your time don finish for the duel with ${name}`, 'Start another one?']
            : [`Your time ran out vs ${name}`, 'The duel went to them. Start another one?']
          : pcm
            ? [`${cap(name)} win this one`, `No vex, next one na your own 💪 ${score}.`]
            : [`${cap(name)} won this one`, `${score}. Rematch?`];
      }
      return duelPush(p.type, p.duel_id, words);
    }
    case 'friend_joined': {
      const name = p.name ?? (pcm ? 'Somebody' : 'Someone');
      const [title, body] =
        p.kind === 'request'
          ? pcm
            ? [`${name} wan be your friend`, 'Accept am, then challenge am.']
            : [`${name} wants to be your friend`, 'Accept, then challenge them.']
          : pcm
            ? [`${name} don accept your friend request`, 'Oya, challenge am!']
            : [`${name} accepted your friend request`, 'Challenge them now.'];
      return { type: p.type, title, body, url: '/friends', channel: 'friends', data: { user_id: p.user_id } };
    }
    case 'content_correction': {
      const name = p.opponent ?? (pcm ? 'your person' : 'your opponent');
      const plus = `+${p.points.toLocaleString('en-NG')}`;
      let words: [string, string];
      if (p.result === 'won') {
        words = pcm
          ? [
              `You don win the duel with ${name}! 🎉`,
              `One question get correction, and the points now fall your side (${plus}).`,
            ]
          : [
              `You won your duel vs ${name}! 🎉`,
              `A question was corrected and the points now go your way (${plus}).`,
            ];
      } else if (p.result === 'lost') {
        words = pcm
          ? [
              `Your duel with ${name} don change`,
              `One question get correction, and ${name} now get more points. No vex.`,
            ]
          : [
              `Your duel vs ${name} changed`,
              `A question was corrected and ${name} now has more points. Sorry about that.`,
            ];
      } else if (p.games === 1 && p.duel_id) {
        words = pcm
          ? [
              `${plus} points for your duel with ${name}`,
              'One question get correction: your answer correct after all.',
            ]
          : [
              `${plus} points in your duel vs ${name}`,
              'A question was corrected: your answer was right after all.',
            ];
      } else if (p.games === 1 && p.daily_id !== null) {
        words = pcm
          ? [
              `${plus} points for Daily #${p.daily_id}`,
              'One question get correction: your answer correct after all.',
            ]
          : [
              `${plus} points in Daily #${p.daily_id}`,
              'A question was corrected: your answer was right after all.',
            ];
      } else {
        words = pcm
          ? [`${plus} points from one correction`, `Your answer correct after all, for ${p.games} games.`]
          : [
              `${plus} points from a corrected question`,
              `Your answer was right after all, in ${p.games} games.`,
            ];
      }
      if (p.duel_id) return duelPush(p.type, p.duel_id, words);
      return {
        type: p.type,
        title: words[0],
        body: words[1],
        url: '/home',
        channel: p.daily_id !== null && p.games === 1 ? 'daily' : 'duels',
        data: p.daily_id !== null ? { daily_id: String(p.daily_id) } : {},
      };
    }
    case 'daily_live': {
      const [title, body] = pcm
        ? [
            'Daily don land! Show say you sabi 🇳🇬',
            p.streak > 0 ? `Your ${p.streak}-day streak dey wait.` : '7 questions. How far you fit go?',
          ]
        : [
            `Daily #${p.daily_id} is live`,
            p.streak > 0 ? `Keep your ${p.streak}-day streak going.` : '7 questions. How far can you go?',
          ];
      return {
        type: p.type,
        title,
        body,
        url: '/daily/play',
        channel: 'daily',
        data: { daily_id: String(p.daily_id) },
      };
    }
    case 'streak_warning': {
      const [title, body] = pcm
        ? [`Your ${p.streak}-day streak go cut for midnight o 🔥`, 'Play today Daily make e no cut.']
        : [`Your ${p.streak}-day streak ends at midnight 🔥`, "Play today's Daily to keep it."];
      return {
        type: p.type,
        title,
        body,
        url: '/daily/play',
        channel: 'daily',
        data: { daily_id: String(p.daily_id) },
      };
    }
    case 'comeback': {
      const [title, body] = pcm
        ? ['Where you dey? 👀', 'Today Daily don land. Come show say you still sabi.']
        : ['Your Daily misses you 👀', "Today's 7 questions are up. 2 minutes: see how far you go."];
      return {
        type: p.type,
        title,
        body,
        url: p.daily_id === null ? '/home' : '/daily/play',
        channel: 'daily',
        data: p.daily_id === null ? {} : { daily_id: String(p.daily_id) },
      };
    }
  }
}

function duelPush(type: PushType, duelId: string, [title, body]: [string, string] | string[]): RenderedPush {
  return {
    type,
    title: title!,
    body: body!,
    url: `/duel/${duelId}`,
    channel: 'duels',
    data: { duel_id: duelId },
  };
}

/** Emoji and the joiners that go with them. */
const EMOJI = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\uFE0F|\u200D/gu;
const plain = (text: string) =>
  text
    .replace(EMOJI, '')
    .replace(/\s+([!?.,])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

/**
 * What a website notification says (the owner's ask of 11 Nov 2026): Chrome on Android reads each
 * one and flags wording that looks urgent or like clickbait as "Possible spam", so the browser
 * gets a plain version: what it is about and where to go, no emoji, no "or else". The app keeps
 * the words above.
 */
export function webCopy(p: PushParams, language: string): { title: string; body: string } {
  const pcm = language === 'pcm';
  switch (p.type) {
    case 'duel_expiring': {
      const name = p.opponent ?? (pcm ? 'your person' : 'your opponent');
      const hours = `${p.hours} ${p.hours === 1 ? 'hour' : 'hours'}`;
      return pcm
        ? {
            title: `Your duel with ${name}`,
            body: `Your round go close in ${hours}. Open Shey You Sabi? play am.`,
          }
        : {
            title: `Your duel with ${name}`,
            body: `Your round closes in ${hours}. Open Shey You Sabi? to play it.`,
          };
    }
    case 'comeback':
      return pcm
        ? {
            title: 'Today Daily don ready',
            body: 'Open Shey You Sabi? play today 7 questions. E go take like 2 minutes.',
          }
        : {
            title: "Today's Daily is ready",
            body: "Open Shey You Sabi? to play today's 7 questions. About 2 minutes.",
          };
    case 'streak_warning':
      return pcm
        ? {
            title: `Keep your ${p.streak}-day Daily streak`,
            body: 'Play today Daily before midnight make e no cut.',
          }
        : {
            title: `Keep your ${p.streak}-day Daily streak`,
            body: "Play today's Daily before midnight to keep it.",
          };
    case 'daily_live':
      return pcm
        ? {
            title: `Daily #${p.daily_id} don ready`,
            body:
              p.streak > 0
                ? `Play today 7 questions make your ${p.streak}-day streak no cut.`
                : 'Open Shey You Sabi? play today 7 questions.',
          }
        : {
            title: `Daily #${p.daily_id} is ready`,
            body:
              p.streak > 0
                ? `Play today's 7 questions to keep your ${p.streak}-day streak.`
                : "Open Shey You Sabi? to play today's 7 questions.",
          };
    default: {
      const shown = renderPush(p, language);
      return { title: plain(shown.title), body: plain(shown.body) };
    }
  }
}
