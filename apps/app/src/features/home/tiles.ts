/**
 * How Home lays out its four action tiles (Challenge, Party room, Random opponent, Practice) so
 * their longest word, "Challenge", always fits: Android breaks a word that does not
 * ("Challeng-e"). It draws it about 75 px wide at the label size, wider than a browser does; 78
 * leaves room, and bigger text (the phone's font size) needs more.
 *   wide    four across (large phones, tablets, computers)
 *   beside  two by two, the words beside the icon (most phones, 360 to 412 dp)
 *   under   two by two, the icon above the words (the smallest phones, 320 dp)
 */
export type TilesLayout = 'wide' | 'beside' | 'under';

const WORD = 78;
/** The screen's padding, 20 px a side. */
const SCREEN = 40;
const GAP = 10;

export function actionsLayout(width: number, fontScale: number): TilesLayout {
  const word = WORD * fontScale;
  const row = width - SCREEN;
  // A wide tile: its share of the row, less 6 px padding and 1 px border a side.
  if ((row - 3 * GAP) / 4 - 14 >= word) return 'wide';
  // Beside: a half, less 12 px padding and 1 px border a side, the 28 px icon and a 10 px gap.
  if ((row - GAP) / 2 - 26 - 38 >= word) return 'beside';
  return 'under';
}
