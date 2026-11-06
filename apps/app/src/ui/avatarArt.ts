/**
 * The avatars (PRD F2): Naija characters drawn as plain shapes on a 56 × 56 disc, so every phone
 * draws them the same, with no image files. Each is a person (a skin tone, hair, maybe a beard)
 * in an outfit and maybe something on their head. The first six ids are the original starter
 * avatars, so players who chose one keep it. Pure data: Avatar.tsx draws it with react-native-svg.
 */

export type Shape =
  | {
      el: 'circle';
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      stroke?: string;
      sw?: number;
      op?: number;
    }
  | {
      el: 'ellipse';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      fill?: string;
      stroke?: string;
      sw?: number;
      op?: number;
    }
  | { el: 'path'; d: string; fill?: string; stroke?: string; sw?: number; op?: number }
  /** Shapes drawn only inside the path d (a pattern on a shirt). */
  | { el: 'clip'; d: string; children: Shape[] };

const SKIN = {
  deep: '#4A2A17',
  dark: '#663A1E',
  brown: '#83502C',
  tan: '#A36A40',
  light: '#C58C5E',
} as const;
type Skin = keyof typeof SKIN;

const INK = '#1F130B';
const HAIR = '#17100B';
const GREY = '#D9D4CC';
const WHITE = '#FFFFFF';
const GOLD = '#F2B233';

/** A colour mixed toward black (amount 0..1). */
function darken(hex: string, amount: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  const f = 1 - amount;
  const r = Math.round(((n >> 16) & 255) * f);
  const g = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

type Outfit =
  | 'tee'
  | 'jersey'
  | 'agbada'
  | 'kaftan'
  | 'ankara'
  | 'buba'
  | 'nysc'
  | 'vest'
  | 'danfo'
  | 'hoodie'
  | 'gown'
  | 'apron'
  | 'isiagu'
  | 'riga'
  | 'abaya'
  | 'wrapper';
type Hair = 'lowcut' | 'fade' | 'afro' | 'braids' | 'knots' | 'bun' | 'locs' | 'none';
type Hat =
  | 'gele'
  | 'fila'
  | 'hula'
  | 'redcap'
  | 'nyscCap'
  | 'danfoCap'
  | 'helmet'
  | 'hijab'
  | 'mortarboard'
  | 'headphones'
  | 'bucket'
  | 'beret'
  | 'scarf';
type Extra = 'beard' | 'glasses' | 'shades' | 'earrings' | 'coral' | 'mustache';

type Spec = {
  id: string;
  name: string;
  /** The disc behind the person. */
  bg: string;
  skin: Skin;
  hair: Hair;
  hairColor?: string;
  outfit: Outfit;
  /** The outfit's main colour, and a second one for trims and patterns. */
  color: string;
  accent: string;
  hat?: Hat;
  hatColor?: string;
  hatAccent?: string;
  extras?: Extra[];
};

const SPECS: Spec[] = [
  // The six starter avatars (their ids are saved on players' profiles).
  {
    id: 'av_ankara_purple',
    name: 'Ankara',
    bg: '#8E44AD',
    skin: 'brown',
    hair: 'fade',
    outfit: 'ankara',
    color: '#F28C28',
    accent: '#1F5F8B',
  },
  {
    id: 'av_agbada_green',
    name: 'Agbada',
    bg: '#008751',
    skin: 'dark',
    hair: 'lowcut',
    outfit: 'agbada',
    color: '#F7F1E3',
    accent: GOLD,
    hat: 'fila',
    hatColor: '#F7F1E3',
    hatAccent: GOLD,
  },
  {
    id: 'av_kaftan_blue',
    name: 'Kaftan',
    bg: '#1F5F8B',
    skin: 'deep',
    hair: 'lowcut',
    outfit: 'kaftan',
    color: '#EFE6D2',
    accent: '#8A6A2F',
    extras: ['beard'],
  },
  {
    id: 'av_gele_red',
    name: 'Gele',
    bg: '#C0392B',
    skin: 'brown',
    hair: 'none',
    outfit: 'buba',
    color: GOLD,
    accent: '#FFF1C9',
    hat: 'gele',
    hatColor: GOLD,
    hatAccent: '#B97F0E',
    extras: ['earrings'],
  },
  {
    id: 'av_buba_brown',
    name: 'Buba',
    bg: '#7A5A1E',
    skin: 'tan',
    hair: 'braids',
    outfit: 'buba',
    color: '#0F8C8C',
    accent: '#BFF0EC',
    extras: ['earrings'],
  },
  {
    id: 'av_jersey_black',
    name: 'Jersey',
    bg: '#14231B',
    skin: 'dark',
    hair: 'fade',
    outfit: 'jersey',
    color: '#0B8F4B',
    accent: WHITE,
  },
  // More Naija people.
  {
    id: 'av_corper_khaki',
    name: 'Corper',
    bg: '#2E7D32',
    skin: 'tan',
    hair: 'lowcut',
    outfit: 'nysc',
    color: '#C2A46A',
    accent: '#8E7440',
    hat: 'nyscCap',
    hatColor: '#C2A46A',
    hatAccent: '#8E7440',
  },
  {
    id: 'av_okada_rider',
    name: 'Okada rider',
    bg: '#127C7A',
    skin: 'deep',
    hair: 'none',
    outfit: 'vest',
    color: '#FF7A00',
    accent: '#E8E8E8',
    hat: 'helmet',
    hatColor: '#C0392B',
    hatAccent: '#2B2B2B',
  },
  {
    id: 'av_danfo_conductor',
    name: 'Danfo conductor',
    bg: '#3949AB',
    skin: 'brown',
    hair: 'lowcut',
    outfit: 'danfo',
    color: '#F6C21C',
    accent: '#1B1B1B',
    hat: 'danfoCap',
    hatColor: '#F6C21C',
    hatAccent: '#1B1B1B',
  },
  {
    id: 'av_braids_pink',
    name: 'Braids',
    bg: '#D65A95',
    skin: 'dark',
    hair: 'braids',
    outfit: 'tee',
    color: '#FFE1EC',
    accent: '#D65A95',
    extras: ['earrings'],
  },
  {
    id: 'av_afro_gold',
    name: 'Afro',
    bg: '#5E35B1',
    skin: 'brown',
    hair: 'afro',
    outfit: 'tee',
    color: GOLD,
    accent: '#B97F0E',
  },
  {
    id: 'av_hijab_teal',
    name: 'Hijab',
    bg: '#E9A23B',
    skin: 'tan',
    hair: 'none',
    outfit: 'abaya',
    color: '#147A73',
    accent: '#0E5C56',
    hat: 'hijab',
    hatColor: '#147A73',
    hatAccent: '#0E5C56',
  },
  {
    id: 'av_hula_white',
    name: 'Hula cap',
    bg: '#A84300',
    skin: 'tan',
    hair: 'none',
    outfit: 'riga',
    color: '#FAF7EF',
    accent: '#1E7D4F',
    hat: 'hula',
    hatColor: '#FAF7EF',
    hatAccent: '#1E7D4F',
    extras: ['mustache'],
  },
  {
    id: 'av_chief_redcap',
    name: 'Chief',
    bg: '#C9A227',
    skin: 'deep',
    hair: 'none',
    outfit: 'isiagu',
    color: '#1C1C1C',
    accent: GOLD,
    hat: 'redcap',
    hatColor: '#C62828',
    hatAccent: '#8E1B1B',
    extras: ['beard'],
  },
  {
    id: 'av_coral_beads',
    name: 'Coral beads',
    bg: '#1B5E20',
    skin: 'brown',
    hair: 'bun',
    outfit: 'wrapper',
    color: '#FAF7EF',
    accent: '#C62828',
    extras: ['coral', 'earrings'],
  },
  {
    id: 'av_graduate',
    name: 'Graduate',
    bg: '#00838F',
    skin: 'light',
    hair: 'lowcut',
    outfit: 'gown',
    color: '#1E1E24',
    accent: GOLD,
    hat: 'mortarboard',
    hatColor: '#1E1E24',
    hatAccent: GOLD,
    extras: ['glasses'],
  },
  {
    id: 'av_mama_put',
    name: 'Mama Put',
    bg: '#EF6C00',
    skin: 'dark',
    hair: 'none',
    outfit: 'apron',
    color: '#2E7D32',
    accent: WHITE,
    hat: 'scarf',
    hatColor: '#6A1B9A',
    hatAccent: '#F2B233',
    extras: ['earrings'],
  },
  {
    id: 'av_dj_headphones',
    name: 'DJ',
    bg: '#263238',
    skin: 'brown',
    hair: 'fade',
    outfit: 'hoodie',
    color: '#FF7A00',
    accent: '#B85500',
    hat: 'headphones',
    hatColor: '#111111',
    hatAccent: '#FF7A00',
  },
  {
    id: 'av_baba_fila',
    name: 'Baba',
    bg: '#6D4C41',
    skin: 'dark',
    hair: 'lowcut',
    hairColor: GREY,
    outfit: 'kaftan',
    color: '#3E5C8A',
    accent: '#C9D6EA',
    hat: 'fila',
    hatColor: '#3E5C8A',
    hatAccent: '#C9D6EA',
    extras: ['beard', 'glasses'],
  },
  {
    id: 'av_owambe_gele',
    name: 'Owambe',
    bg: '#00695C',
    skin: 'deep',
    hair: 'none',
    outfit: 'buba',
    color: '#E91E63',
    accent: '#FFD1E0',
    hat: 'gele',
    hatColor: '#E91E63',
    hatAccent: '#A3134A',
    extras: ['earrings'],
  },
  {
    id: 'av_bantu_knots',
    name: 'Bantu knots',
    bg: '#00897B',
    skin: 'light',
    hair: 'knots',
    outfit: 'ankara',
    color: '#7B1FA2',
    accent: GOLD,
    extras: ['earrings'],
  },
  {
    id: 'av_bucket_hat',
    name: 'Bucket hat',
    bg: '#F06292',
    skin: 'tan',
    hair: 'none',
    outfit: 'tee',
    color: '#212121',
    accent: '#F06292',
    hat: 'bucket',
    hatColor: '#FFE082',
    hatAccent: '#C9A227',
  },
  {
    id: 'av_striker_white',
    name: 'Striker',
    bg: '#0B8F4B',
    skin: 'deep',
    hair: 'locs',
    outfit: 'jersey',
    color: WHITE,
    accent: '#0B8F4B',
  },
  {
    id: 'av_nollywood_beret',
    name: 'Nollywood',
    bg: '#6A1B9A',
    skin: 'tan',
    hair: 'lowcut',
    outfit: 'tee',
    color: '#1E1E24',
    accent: GOLD,
    hat: 'beret',
    hatColor: '#C62828',
    hatAccent: '#8E1B1B',
    extras: ['shades', 'mustache'],
  },
];

// ---------- The person ----------

const BODY = 'M4 60C4 47.5 14 41.2 28 41.2S52 47.5 52 60Z';
const WIDE = 'M0 60C1 46.5 13 40.6 28 40.6S55 46.5 56 60Z';
const NECK = 'M23.6 32h8.8v9.2c0 2.6-8.8 2.6-8.8 0Z';
const HEAD = { cx: 28, cy: 24.5, rx: 9.6, ry: 10.8 };

function face(skin: string, spec: Spec): Shape[] {
  const shapes: Shape[] = [
    { el: 'ellipse', cx: 18.6, cy: 25.6, rx: 1.9, ry: 2.6, fill: skin },
    { el: 'ellipse', cx: 37.4, cy: 25.6, rx: 1.9, ry: 2.6, fill: skin },
    { el: 'ellipse', ...HEAD, fill: skin },
    // Cheeks, eyes, brows and a smile.
    { el: 'circle', cx: 22.7, cy: 28.4, r: 1.7, fill: '#E2673F', op: 0.22 },
    { el: 'circle', cx: 33.3, cy: 28.4, r: 1.7, fill: '#E2673F', op: 0.22 },
    { el: 'circle', cx: 24.6, cy: 25.2, r: 1.25, fill: INK },
    { el: 'circle', cx: 31.4, cy: 25.2, r: 1.25, fill: INK },
    { el: 'path', d: 'M22.9 22.2q1.7-1.1 3.4-.2M29.7 22q1.7-.9 3.4.2', stroke: INK, sw: 0.9 },
    { el: 'path', d: 'M25 29.3q3 2.7 6 0', stroke: '#3A1A0E', sw: 1.3 },
  ];
  if (spec.extras?.includes('earrings'))
    shapes.push(
      { el: 'circle', cx: 18.6, cy: 29.4, r: 1.3, fill: GOLD },
      { el: 'circle', cx: 37.4, cy: 29.4, r: 1.3, fill: GOLD },
    );
  return shapes;
}

function hairBack(spec: Spec): Shape[] {
  const c = spec.hairColor ?? HAIR;
  switch (spec.hair) {
    case 'afro':
      return [{ el: 'circle', cx: 28, cy: 19.5, r: 14.2, fill: c }];
    case 'braids':
      return [
        {
          el: 'path',
          d: 'M17.2 22C16 30 15.5 38 16.5 46h6.2c-1-6-1.4-12-.9-20ZM38.8 22c1.2 8 1.7 16 .7 24h-6.2c1-6 1.4-12 .9-20Z',
          fill: c,
        },
        {
          el: 'path',
          d: 'M18.3 28v15M20.6 28v16M35.4 28v16M37.7 28v15',
          stroke: darken(c === HAIR ? '#5A4636' : c, 0.1),
          sw: 0.6,
          op: 0.6,
        },
        { el: 'circle', cx: 18.4, cy: 45.6, r: 1.4, fill: GOLD },
        { el: 'circle', cx: 21.2, cy: 46.2, r: 1.4, fill: spec.accent },
        { el: 'circle', cx: 34.8, cy: 46.2, r: 1.4, fill: spec.accent },
        { el: 'circle', cx: 37.6, cy: 45.6, r: 1.4, fill: GOLD },
      ];
    case 'locs':
      return [
        {
          el: 'path',
          d: 'M17.4 20.5c-1.3 5-1.1 10 .4 14.5l3-1c-1-4-1.2-8-.6-12.5ZM38.6 20.5c1.3 5 1.1 10-.4 14.5l-3-1c1-4 1.2-8 .6-12.5Z',
          fill: c,
        },
      ];
    default:
      return [];
  }
}

function hairFront(spec: Spec): Shape[] {
  const c = spec.hairColor ?? HAIR;
  switch (spec.hair) {
    case 'lowcut':
      return [
        {
          el: 'path',
          d: 'M18.5 23.2C18.3 16.2 22.6 13.6 28 13.6s9.7 2.6 9.5 9.6c-1.9-3.3-5.4-4.6-9.5-4.6s-7.6 1.3-9.5 4.6Z',
          fill: c,
        },
      ];
    case 'fade':
      return [
        {
          el: 'path',
          d: 'M18.5 23.6C18 15 22.3 11.4 28 11.4s10 3.6 9.5 12.2c-1.6-3.6-5.2-5-9.5-5s-7.9 1.4-9.5 5Z',
          fill: c,
        },
        { el: 'path', d: 'M23 12.6q5-1.6 10 0', stroke: '#3B2C20', sw: 0.8, op: 0.8 },
      ];
    case 'afro':
      return [
        {
          el: 'path',
          d: 'M18.6 22.4c.8-3.8 4.6-5.6 9.4-5.6s8.6 1.8 9.4 5.6c.6-4.8-3-9-9.4-9s-10 4.2-9.4 9Z',
          fill: c,
        },
      ];
    case 'braids':
    case 'locs':
      return [
        {
          el: 'path',
          d: 'M18.3 24C18 15.8 22.4 13 28 13s10 2.8 9.7 11c-1.8-4-5.5-5.6-9.7-5.6s-7.9 1.6-9.7 5.6Z',
          fill: c,
        },
      ];
    case 'knots':
      return [
        {
          el: 'path',
          d: 'M18.5 23.2C18.3 16.2 22.6 13.6 28 13.6s9.7 2.6 9.5 9.6c-1.9-3.3-5.4-4.6-9.5-4.6s-7.6 1.3-9.5 4.6Z',
          fill: c,
        },
        { el: 'circle', cx: 21, cy: 13.6, r: 3, fill: c },
        { el: 'circle', cx: 28, cy: 10.6, r: 3.2, fill: c },
        { el: 'circle', cx: 35, cy: 13.6, r: 3, fill: c },
      ];
    case 'bun':
      return [
        { el: 'circle', cx: 28, cy: 11, r: 4.6, fill: c },
        {
          el: 'path',
          d: 'M18.5 23.2C18.3 16.2 22.6 13.6 28 13.6s9.7 2.6 9.5 9.6c-1.9-3.3-5.4-4.6-9.5-4.6s-7.6 1.3-9.5 4.6Z',
          fill: c,
        },
      ];
    default:
      return [];
  }
}

function beard(spec: Spec): Shape[] {
  const c = spec.hairColor ?? HAIR;
  const shapes: Shape[] = [];
  if (spec.extras?.includes('beard'))
    shapes.push({
      el: 'path',
      d: 'M18.8 25.6c.3 7.4 4.4 10.6 9.2 10.6s8.9-3.2 9.2-10.6c-1.4 3.8-3.6 4.4-5 4.4-1.2-1.2-2.6-1.6-4.2-1.6s-3 .4-4.2 1.6c-1.4 0-3.6-.6-5-4.4Z',
      fill: c,
    });
  if (spec.extras?.includes('beard') || spec.extras?.includes('mustache'))
    shapes.push({
      el: 'path',
      d: 'M24.4 29.1c1.3-1.4 2.4-1.5 3.6-.8 1.2-.7 2.3-.6 3.6.8-1.4.4-2.4.5-3.6-.1-1.2.6-2.2.5-3.6.1Z',
      fill: c,
    });
  return shapes;
}

function eyewear(spec: Spec): Shape[] {
  if (spec.extras?.includes('glasses'))
    return [
      { el: 'circle', cx: 24.6, cy: 25.2, r: 2.9, stroke: '#2A2A2A', sw: 1 },
      { el: 'circle', cx: 31.4, cy: 25.2, r: 2.9, stroke: '#2A2A2A', sw: 1 },
      { el: 'path', d: 'M27.5 25h1', stroke: '#2A2A2A', sw: 1 },
    ];
  if (spec.extras?.includes('shades'))
    return [
      {
        el: 'path',
        d: 'M21 23.2h6.2v2.6c0 1.6-1.2 2.6-3.1 2.6S21 27.4 21 25.8ZM28.8 23.2H35v2.6c0 1.6-1.2 2.6-3.1 2.6s-3.1-1-3.1-2.6Z',
        fill: '#111111',
      },
      { el: 'path', d: 'M27.2 23.8h1.6', stroke: '#111111', sw: 1 },
      { el: 'path', d: 'M22 24.2l2 0', stroke: WHITE, sw: 0.7, op: 0.5 },
    ];
  return [];
}

// ---------- What they wear ----------

function outfit(spec: Spec): Shape[] {
  const { color: c, accent: a } = spec;
  const dark = darken(c, 0.18);
  switch (spec.outfit) {
    case 'tee':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'path', d: 'M22.6 41.6q5.4 4.6 10.8 0', stroke: darken(c, 0.2), sw: 1.4 },
      ];
    case 'jersey':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'path', d: 'M23 41.4l5 5 5-5', stroke: a, sw: 1.8 },
        { el: 'path', d: 'M9.5 50c2.5-3.2 5-5 7.6-6M46.5 50c-2.5-3.2-5-5-7.6-6', stroke: a, sw: 1.8 },
        { el: 'circle', cx: 36.4, cy: 49.6, r: 1.9, fill: a },
        { el: 'path', d: 'M26.2 52.4h3.6', stroke: a, sw: 1.4, op: 0.9 },
      ];
    case 'agbada':
      return [
        { el: 'path', d: WIDE, fill: c },
        {
          el: 'path',
          d: 'M7 60c3-8 6.5-12 10-14.2M49 60c-3-8-6.5-12-10-14.2',
          stroke: darken(c, 0.12),
          sw: 1,
        },
        { el: 'path', d: 'M22.4 41.4c1 5.6 3 9.6 5.6 12.2 2.6-2.6 4.6-6.6 5.6-12.2', stroke: a, sw: 1.6 },
        { el: 'circle', cx: 28, cy: 56.2, r: 1.3, fill: a },
        { el: 'circle', cx: 24.4, cy: 47.4, r: 0.9, fill: a },
        { el: 'circle', cx: 31.6, cy: 47.4, r: 0.9, fill: a },
      ];
    case 'kaftan':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'path', d: 'M23.4 41.6q4.6 3.6 9.2 0', stroke: a, sw: 1.4 },
        { el: 'path', d: 'M28 44.6V60', stroke: a, sw: 1.3 },
        { el: 'path', d: 'M28 46.4l1.6 1.6-1.6 1.6-1.6-1.6ZM28 51.4l1.6 1.6-1.6 1.6-1.6-1.6Z', fill: a },
      ];
    case 'ankara':
      return [
        { el: 'path', d: BODY, fill: c },
        {
          el: 'clip',
          d: BODY,
          children: [
            ...[8, 18, 28, 38, 48].map((x, i): Shape => ({
              el: 'circle',
              cx: x,
              cy: i % 2 ? 51 : 56.5,
              r: 3.4,
              fill: a,
            })),
            ...[13, 23, 33, 43].map((x, i): Shape => ({
              el: 'circle',
              cx: x,
              cy: i % 2 ? 56.5 : 47,
              r: 2,
              fill: WHITE,
              op: 0.9,
            })),
            ...[8, 18, 28, 38, 48].map((x, i): Shape => ({
              el: 'circle',
              cx: x,
              cy: i % 2 ? 51 : 56.5,
              r: 1.3,
              fill: GOLD,
            })),
          ],
        },
        { el: 'path', d: 'M22.6 41.6q5.4 4.6 10.8 0', stroke: dark, sw: 1.4 },
      ];
    case 'buba':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'path', d: 'M21.4 41.8q6.6 6 13.2 0', stroke: dark, sw: 1.4 },
        ...[12, 20, 36, 44].map((x): Shape => ({ el: 'circle', cx: x, cy: 52, r: 1, fill: a, op: 0.9 })),
        ...[16, 40].map((x): Shape => ({ el: 'circle', cx: x, cy: 56.6, r: 1, fill: a, op: 0.9 })),
        { el: 'path', d: 'M6 57.4h44', stroke: dark, sw: 1.2, op: 0.6 },
      ];
    case 'nysc':
      return [
        { el: 'path', d: BODY, fill: c },
        {
          el: 'path',
          d: 'M22.2 41.4l3.8 5.8 2-4.6 2 4.6 3.8-5.8',
          fill: darken(c, 0.12),
          stroke: a,
          sw: 0.8,
        },
        { el: 'path', d: 'M28 47v13', stroke: a, sw: 0.9 },
        { el: 'path', d: 'M17.4 49.6h6.2v5h-6.2ZM32.4 49.6h6.2v5h-6.2Z', stroke: a, sw: 0.9 },
        { el: 'path', d: 'M10.6 45.6l5.6-2.2M45.4 45.6l-5.6-2.2', stroke: a, sw: 1.6 },
        { el: 'circle', cx: 28, cy: 49, r: 0.8, fill: a },
        { el: 'circle', cx: 28, cy: 53.4, r: 0.8, fill: a },
      ];
    case 'vest':
      return [
        { el: 'path', d: BODY, fill: '#2F3B45' },
        {
          el: 'path',
          d: 'M9 60c.6-8 3.4-13.4 9-16l5.2 6.6V60ZM47 60c-.6-8-3.4-13.4-9-16l-5.2 6.6V60Z',
          fill: c,
        },
        { el: 'path', d: 'M10 53.4h12.8M33.2 53.4H46', stroke: a, sw: 2 },
        { el: 'path', d: 'M10.4 57.6h12.4M33.2 57.6h12.4', stroke: a, sw: 2 },
      ];
    case 'danfo':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'clip', d: BODY, children: [{ el: 'path', d: 'M0 49.6h56v4.4H0Z', fill: a }] },
        { el: 'path', d: 'M22.6 41.6q5.4 4.6 10.8 0', stroke: dark, sw: 1.4 },
        // A towel over the shoulder.
        { el: 'path', d: 'M38.4 42.4c2.6.6 4.8 1.8 6.6 3.6l-3.6 9.6-4.6-1.4Z', fill: WHITE, op: 0.95 },
      ];
    case 'hoodie':
      return [
        { el: 'path', d: 'M15.6 44c1.4-5.4 6.4-7.4 12.4-7.4s11 2 12.4 7.4Z', fill: dark },
        { el: 'path', d: BODY, fill: c },
        { el: 'path', d: 'M21.4 41.6q6.6 5.4 13.2 0', stroke: a, sw: 1.6 },
        { el: 'path', d: 'M25.6 44.6v6M30.4 44.6v6', stroke: WHITE, sw: 1.1 },
      ];
    case 'gown':
      return [
        { el: 'path', d: WIDE, fill: c },
        { el: 'path', d: 'M21.6 41.4l3.6 18.6h-4.4ZM34.4 41.4l-3.6 18.6h4.4Z', fill: a },
        { el: 'path', d: 'M23.4 41.6l4.6 4.6 4.6-4.6', fill: WHITE },
      ];
    case 'apron':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'path', d: 'M19.4 45.6h17.2V60H19.4Z', fill: a },
        { el: 'path', d: 'M20 45.8l2.4-4.4M36 45.8l-2.4-4.4', stroke: a, sw: 1.4 },
        { el: 'path', d: 'M22.4 52.4h11.2', stroke: darken(c, 0.05), sw: 1, op: 0.7 },
      ];
    case 'isiagu':
      return [
        { el: 'path', d: BODY, fill: c },
        {
          el: 'clip',
          d: BODY,
          children: (
            [
              [10, 50],
              [18, 46],
              [38, 46],
              [46, 50],
              [14, 56.6],
              [24, 53],
              [32, 53],
              [42, 56.6],
              [28, 58.6],
            ] as const
          ).flatMap(([x, y]): Shape[] => [
            { el: 'circle', cx: x, cy: y, r: 2.1, fill: a },
            { el: 'circle', cx: x, cy: y, r: 0.9, fill: c },
          ]),
        },
        { el: 'path', d: 'M22.6 41.6q5.4 4.6 10.8 0', stroke: a, sw: 1.2 },
      ];
    case 'riga':
      return [
        { el: 'path', d: WIDE, fill: c },
        { el: 'path', d: 'M22 41.4c0 5 2.4 8.4 6 10.2 3.6-1.8 6-5.2 6-10.2', stroke: a, sw: 1.5 },
        { el: 'path', d: 'M24.6 45.4c1 2 2 3 3.4 3.8 1.4-.8 2.4-1.8 3.4-3.8', stroke: a, sw: 1 },
        { el: 'circle', cx: 28, cy: 55.4, r: 1.2, fill: a },
        {
          el: 'path',
          d: 'M8.6 60c2.6-7.6 5.6-11.4 9.4-13.6M47.4 60c-2.6-7.6-5.6-11.4-9.4-13.6',
          stroke: darken(c, 0.1),
          sw: 1,
        },
      ];
    case 'abaya':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'path', d: 'M28 46v14', stroke: a, sw: 1 },
      ];
    case 'wrapper':
      return [
        { el: 'path', d: BODY, fill: c },
        { el: 'clip', d: BODY, children: [{ el: 'path', d: 'M0 51h56v2.6H0ZM0 56h56v1.6H0Z', fill: a }] },
        { el: 'path', d: 'M21.6 41.8q6.4 5.4 12.8 0', stroke: darken(c, 0.15), sw: 1.2 },
      ];
  }
}

function coral(spec: Spec): Shape[] {
  if (!spec.extras?.includes('coral')) return [];
  const beads: Shape[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = Math.PI * (0.12 + (0.76 * i) / 8);
    beads.push({
      el: 'circle',
      cx: 28 - 8.4 * Math.cos(t),
      cy: 40.4 + 5.4 * Math.sin(t),
      r: 1.35,
      fill: '#D84315',
    });
  }
  for (let i = 0; i <= 6; i++) {
    const t = Math.PI * (0.16 + (0.68 * i) / 6);
    beads.push({
      el: 'circle',
      cx: 28 - 6 * Math.cos(t),
      cy: 41.4 + 2.8 * Math.sin(t),
      r: 1.05,
      fill: '#EF6C00',
    });
  }
  return beads;
}

// ---------- What is on their head ----------

function hatBack(spec: Spec): Shape[] {
  const c = spec.hatColor ?? spec.color;
  if (spec.hat === 'hijab')
    return [
      {
        el: 'path',
        d: 'M16.4 26C16.4 14.4 21.4 11 28 11s11.6 3.4 11.6 15c0 7 1 10.6 6.4 15.4H10c5.4-4.8 6.4-8.4 6.4-15.4Z',
        fill: c,
      },
    ];
  if (spec.hat === 'scarf') return [{ el: 'path', d: 'M17.6 25.4c-.4 3.4.4 6.6 2 8.4l1-8Z', fill: c }];
  return [];
}

function hat(spec: Spec): Shape[] {
  const c = spec.hatColor ?? spec.color;
  const a = spec.hatAccent ?? spec.accent;
  switch (spec.hat) {
    case 'gele':
      return [
        {
          el: 'path',
          d: 'M14.4 17.6C9.6 9 17.4 2.6 24 6.2c2-3 6-3 8 0 6.6-3.6 14.4 2.8 9.6 11.4-4.4-4-22.8-4-27.2 0Z',
          fill: c,
        },
        {
          el: 'path',
          d: 'M17.4 21.6c-.6-3.2.4-5.6 3.2-6.8 4.6-1.8 10.2-1.8 14.8 0 2.8 1.2 3.8 3.6 3.2 6.8-5.6-3-15.6-3-21.2 0Z',
          fill: darken(c, 0.08),
        },
        {
          el: 'path',
          d: 'M16.8 13.6c3-2.6 6.8-3.6 11.2-3.6s8.2 1 11.2 3.6M20.4 8.4c2.4.4 4.6 1.6 6.4 3.4M35.6 8.4c-2.4.4-4.6 1.6-6.4 3.4',
          stroke: a,
          sw: 1,
        },
        { el: 'path', d: 'M19.6 18.6c5-1.6 11.8-1.6 16.8 0', stroke: a, sw: 1, op: 0.8 },
      ];
    case 'fila':
      return [
        {
          el: 'path',
          d: 'M18.4 20.4C17.8 12.6 22.4 9.4 28.6 9.4c6.2 0 9.8 3.4 9 11-5.6-2.2-13.6-2.2-19.2 0Z',
          fill: c,
        },
        // The folded side ("abeti aja", the dog-ear cap).
        {
          el: 'path',
          d: 'M30.6 9.6c4.4.2 7.4 2.8 7.2 7.6l-.6 3c-1.4-4.6-3.4-7.8-6.6-10.6Z',
          fill: darken(c, 0.14),
        },
        { el: 'path', d: 'M18.6 19.6c5.6-2 13.4-2 19 0', stroke: a, sw: 1.2 },
        { el: 'path', d: 'M22 15.4h1.6M26.2 14.2h1.6M30.4 14.4h1.6', stroke: a, sw: 1, op: 0.9 },
      ];
    case 'hula':
      return [
        {
          el: 'path',
          d: 'M18.8 20.4c-.2-8 2.4-11.8 9.2-11.8s9.4 3.8 9.2 11.8c-5.6-1.8-12.8-1.8-18.4 0Z',
          fill: c,
        },
        {
          el: 'path',
          d: 'M19.2 17.6c5.4-1.4 12.2-1.4 17.6 0M19.6 14c5.2-1.4 11.6-1.4 16.8 0',
          stroke: a,
          sw: 1,
        },
        {
          el: 'path',
          d: 'M22 11.6l1.4 1.4-1.4 1.4-1.4-1.4ZM28 10.6l1.4 1.4-1.4 1.4-1.4-1.4ZM34 11.6l1.4 1.4-1.4 1.4-1.4-1.4Z',
          fill: a,
        },
      ];
    case 'redcap':
      return [
        {
          el: 'path',
          d: 'M18.2 20.8c-.6-7.4 3.6-11.2 9.8-11.2s10.4 3.8 9.8 11.2c-5.8-2.2-13.8-2.2-19.6 0Z',
          fill: c,
        },
        { el: 'path', d: 'M18.6 19.8c5.8-2 13-2 18.8 0', stroke: a, sw: 1.1 },
        // A feather.
        { el: 'path', d: 'M35.6 13.6c3-4.4 6.6-5.4 8.6-4.6-1 3-3.8 5.4-8.6 6.2Z', fill: WHITE },
        { el: 'path', d: 'M36 14.6l6-4.8', stroke: '#9E9E9E', sw: 0.6 },
      ];
    case 'nyscCap':
    case 'danfoCap':
      return [
        { el: 'path', d: 'M18.4 20.6c0-7 4.2-10.2 9.6-10.2s9.6 3.2 9.6 10.2Z', fill: c },
        {
          el: 'path',
          d: 'M17.2 20.2c6.6-1.4 15.6-1 24.6 1.6-2.6 1.8-7.4 2.2-13.2 1.8-4.2-.3-8.6-1-11.4-1.6Z',
          fill: spec.hat === 'danfoCap' ? a : darken(c, 0.16),
        },
        ...(spec.hat === 'danfoCap'
          ? [{ el: 'path', d: 'M19.2 16.8c5.6-1.4 12-1.4 17.6 0', stroke: a, sw: 1.8 } as Shape]
          : [{ el: 'circle', cx: 28, cy: 15.6, r: 1.8, fill: '#2E7D32', stroke: WHITE, sw: 0.6 } as Shape]),
        { el: 'circle', cx: 28, cy: 10.6, r: 0.9, fill: darken(c, 0.2) },
      ];
    case 'helmet':
      return [
        {
          el: 'path',
          d: 'M15.6 30.6C14.8 16.6 20.6 10.2 28 10.2s13.2 6.4 12.4 20.4c0 3-1.6 4.4-3.8 4.2V24.4c-3.6-2.6-13.6-2.6-17.2 0v10.4c-2.2.2-3.8-1.2-3.8-4.2Z',
          fill: c,
        },
        { el: 'path', d: 'M19.4 24.4c3.8-3 13.4-3 17.2 0l.2-3.6c-4-3.4-13.6-3.4-17.6 0Z', fill: a, op: 0.9 },
        { el: 'path', d: 'M22 13.4q6-3 12 0', stroke: WHITE, sw: 1.6, op: 0.55 },
        { el: 'path', d: 'M28 10.4v7', stroke: darken(c, 0.25), sw: 1.4 },
      ];
    case 'hijab':
      return [
        {
          el: 'path',
          d: 'M18.4 22.4c0-7 4-10 9.6-10s9.6 3 9.6 10c-2.6-3.4-5.8-4.6-9.6-4.6s-7 1.2-9.6 4.6Z',
          fill: darken(c, 0.06),
        },
      ];
    case 'mortarboard':
      return [
        { el: 'path', d: 'M20.2 15.6v4.6c4.6 2 11 2 15.6 0v-4.6Z', fill: c },
        { el: 'path', d: 'M12.8 14.2 28 8.2l15.2 6L28 20.2Z', fill: c, stroke: darken(c, 0.4), sw: 0.6 },
        { el: 'path', d: 'M28 14.2l9.6 1.6v6.8', stroke: a, sw: 1 },
        { el: 'path', d: 'M36.8 22.4h1.6v3.2h-1.6Z', fill: a },
      ];
    case 'headphones':
      return [
        { el: 'path', d: 'M16.6 26.4C15.6 13.6 21 9.6 28 9.6s12.4 4 11.4 16.8', stroke: c, sw: 2.6 },
        { el: 'path', d: 'M14.4 23.4h5.2v8.6h-5.2ZM36.4 23.4h5.2v8.6h-5.2Z', fill: c },
        { el: 'path', d: 'M15.6 25.6h2.8v4.2h-2.8ZM37.6 25.6h2.8v4.2h-2.8Z', fill: a },
      ];
    case 'bucket':
      return [
        { el: 'path', d: 'M19 19.6c0-6.6 3.6-9.6 9-9.6s9 3 9 9.6Z', fill: c },
        { el: 'path', d: 'M14.2 21c3.4-3 24.2-3 27.6 0-3.4 2.4-24.2 2.4-27.6 0Z', fill: darken(c, 0.1) },
        { el: 'path', d: 'M19.4 17.4c5.6-1.2 11.6-1.2 17.2 0', stroke: a, sw: 1.2 },
      ];
    case 'beret':
      return [
        {
          el: 'path',
          d: 'M16.6 19.8c-2-6 7.4-9.8 14.6-9.2 7.6.6 11.4 4.6 8 9-5.8-2-16.2-2-22.6.2Z',
          fill: c,
        },
        { el: 'circle', cx: 30.4, cy: 10.6, r: 1.2, fill: a },
      ];
    case 'scarf':
      return [
        { el: 'path', d: 'M18 22.4c-.4-7.6 3.8-11 10-11s10.4 3.4 10 11c-5.4-2.8-14.6-2.8-20 0Z', fill: c },
        {
          el: 'path',
          d: 'M25.4 11.4c-2.6-3.6-.2-6 2.6-4.2 2.8-1.8 5.2.6 2.6 4.2-1.8-.8-3.4-.8-5.2 0Z',
          fill: darken(c, 0.12),
        },
        {
          el: 'path',
          d: 'M19.8 18.6c5-2 11.4-2 16.4 0M21.4 14.8c4.4-1.6 8.8-1.6 13.2 0',
          stroke: a,
          sw: 1,
          op: 0.9,
        },
      ];
    default:
      return [];
  }
}

// ---------- Putting one together ----------

function draw(spec: Spec): Shape[] {
  const skin = SKIN[spec.skin];
  const hijab = spec.hat === 'hijab';
  return [
    ...hairBack(spec),
    ...hatBack(spec),
    { el: 'path', d: NECK, fill: darken(skin, 0.12) },
    ...outfit(spec),
    ...coral(spec),
    ...(hijab
      ? [{ el: 'path', d: 'M20 37c2.4 3 5 4.4 8 4.4s5.6-1.4 8-4.4l2 4H18Z', fill: spec.hatColor } as Shape]
      : []),
    ...face(skin, spec),
    ...beard(spec),
    ...hairFront(spec),
    ...eyewear(spec),
    ...hat(spec),
  ];
}

/** Each person a little bigger than the 56 × 56 drawing, so faces read on small rows. */
export const ART_TRANSFORM = 'matrix(1.1 0 0 1.1 -2.8 -3)';

export const AVATARS = SPECS.map(({ id, name, bg }) => ({ id, name, color: bg }));

const BY_ID = new Map(SPECS.map((spec) => [spec.id, spec]));
const CACHE = new Map<string, Shape[]>();

/** The shapes of an avatar, or null for an id that is not ours (an old or unknown one). */
export function avatarShapes(id: string | null | undefined): Shape[] | null {
  const spec = id ? BY_ID.get(id) : undefined;
  if (!spec) return null;
  let shapes = CACHE.get(spec.id);
  if (!shapes) {
    shapes = draw(spec);
    CACHE.set(spec.id, shapes);
  }
  return shapes;
}
