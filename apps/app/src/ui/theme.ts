/** Design tokens (doc 05 §7) as used by the screen designs in docs/design. */
export const colors = {
  primary: '#008751',
  primaryInk: '#006B40',
  primaryTint: '#E3F3EA',
  accent: '#FF7A00',
  gold: '#FFB547',
  accentTint: '#FFF1E3',
  accentInk: '#A84300',
  bg: '#FFFDF7',
  surface: '#FFFFFF',
  sand: '#F3EEE1',
  ink: '#14231B',
  inkSoft: '#3F4A44',
  muted: '#5A6660',
  border: '#E8E2D2',
  borderStrong: '#D9D1BE',
  /** The outline of a text box or picker at rest: 3.5:1 on white, so the field itself is seen (WCAG 1.4.11). */
  inputBorder: '#858B80',
  correct: '#1DB954',
  correctInk: '#0B6B33',
  correctTint: '#E6F7EC',
  wrong: '#E5383B',
  wrongInk: '#B3191C',
  wrongTint: '#FDE8E8',
  night: '#0E1A14',
  white: '#FFFFFF',
} as const;

export interface CategoryLook {
  color: string;
  tint: string;
  name: string;
  short: string;
  emoji: string;
  blurb: string;
}

/**
 * Category colours (doc 05 §7); a dot or band, never behind text. These six are tuned by hand; a
 * category staff add later on the console takes its look from the server (rememberCategories).
 */
export const categoryColors: Record<string, CategoryLook> = {
  slang: {
    color: '#8E44AD',
    tint: '#F2E8F7',
    name: 'Slang & Pidgin',
    short: 'Slang',
    emoji: '💬',
    blurb: 'Pidgin, slang, street talk',
  },
  nollywood: {
    color: '#E67E22',
    tint: '#FCEBDB',
    name: 'Nollywood',
    short: 'Nolly',
    emoji: '🎬',
    blurb: 'Films, stars, famous lines',
  },
  music: {
    color: '#2980B9',
    tint: '#E4EEF8',
    name: 'Music',
    short: 'Music',
    emoji: '🎵',
    blurb: 'Afrobeats, hooks, legends',
  },
  food: {
    color: '#C0392B',
    tint: '#FBE6E3',
    name: 'Food',
    short: 'Food',
    emoji: '🍲',
    blurb: 'Swallow, soups, street food',
  },
  sport: {
    color: '#B8860B',
    tint: '#F8EFD6',
    name: 'Sport',
    short: 'Sport',
    emoji: '⚽',
    blurb: 'Football, athletes, big moments',
  },
  mixed: {
    color: '#16A085',
    tint: '#DFF3EE',
    name: 'Mixed Naija',
    short: 'Mixed',
    emoji: '⭐',
    blurb: 'History, places, a bit of everything',
  },
};

/** Categories the server lists that the app has no tuned look for: added on the console. */
const fromServer = new Map<string, CategoryLook>();

/** A light wash of a colour for behind its dot: 88% of the way to white. */
export function tintOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (shift: number) => Math.round(((n >> shift) & 255) + (255 - ((n >> shift) & 255)) * 0.88);
  return `#${[16, 8, 0].map((s) => channel(s).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/**
 * Takes the server's categories (`/v1/categories`, read at start-up and by the party screen), so
 * one added on the console shows with its own name, emoji and colour wherever categories show.
 */
export function rememberCategories(
  list: ReadonlyArray<{ id: string; name_en: string; emoji: string | null; color_hex: string | null }>,
): void {
  for (const c of list) {
    if (categoryColors[c.id]) continue;
    const color =
      c.color_hex && /^#[0-9A-Fa-f]{6}$/.test(c.color_hex) ? c.color_hex.toUpperCase() : colors.muted;
    fromServer.set(c.id, {
      color,
      tint: tintOf(color),
      name: c.name_en,
      short: c.name_en.split(/[\s&]+/)[0] || c.name_en,
      emoji: c.emoji || '⭐',
      blurb: '',
    });
  }
}

export const category = (id: string | null | undefined): CategoryLook =>
  categoryColors[id ?? ''] ??
  fromServer.get(id ?? '') ?? {
    color: colors.muted,
    tint: colors.sand,
    name: id ?? '',
    short: id ?? '',
    emoji: '❓',
    blurb: '',
  };

export const fonts = {
  regular: 'Nunito_400Regular',
  semibold: 'Nunito_600SemiBold',
  bold: 'Nunito_700Bold',
  heavy: 'Nunito_800ExtraBold',
  display: 'Baloo2_800ExtraBold',
} as const;

export const radius = { card: 16, button: 12, pill: 999 } as const;

/** Phone-width column, centred on bigger screens (TRD FR-WEB-4). */
/** WhatsApp's own green, for its logo on share buttons. */
export const WHATSAPP_GREEN = '#25D366';

export const CONTENT_MAX_WIDTH = 480;
