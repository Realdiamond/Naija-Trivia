/**
 * The Status pictures' layout, read from the drawn pixels: the Daily's seven squares and their
 * labels stay inside the card, whatever the category names.
 */
import { Resvg } from '@resvg/resvg-js';
import { describe, expect, it } from 'vitest';
import { dailyCard, squareLabel } from '../src/share/cards';
import { renderSvg } from '../src/share/render';

const WIDTH = 1080;
const HEIGHT = 1920;
/** Where the card's content may go: the frame's 64 px margins and the card's 40 px padding off. */
const CONTENT = { left: 64 + 40, right: WIDTH - 64 - 40 };
const GREEN = [0x00, 0x87, 0x51];
const CREAM = [0xff, 0xfd, 0xf7];
const SQUARE = [0x00, 0x6b, 0x40];

const near = (a: ArrayLike<number>, b: number[], by = 14) => b.every((v, i) => Math.abs(a[i]! - v) <= by);

async function draw(labels: string[]) {
  const node = await dailyCard(
    { number: 2, correct: 5, total: 7, seconds: 41, grid: 'GGRGGRG', labels, streak: 3, percentile: 62 },
    'https://sheyyousabi.app/daily/2',
    'sheyyousabi.app',
  );
  const { pixels } = new Resvg(await renderSvg(node, WIDTH, HEIGHT)).render();
  return (x: number, y: number) => pixels.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
}

describe('the Daily Status picture', () => {
  it('keeps the squares and their labels inside the card, even with long names', async () => {
    const at = await draw([
      'Slang & Pidgin',
      'Mixed Naija',
      'Music',
      'Food',
      'Music',
      'Nollywood',
      'Campusclashers',
    ]);
    // The squares' rows: the first run of rows below the score where the square colour shows
    // (the pill under them uses the same green for its text).
    const hasSquare = (y: number) => {
      for (let x = CONTENT.left; x < CONTENT.right; x += 4) if (near(at(x, y), SQUARE, 4)) return true;
      return false;
    };
    let top = 700;
    while (top < 1500 && !hasSquare(top)) top++;
    const rows: number[] = [];
    for (let y = top; hasSquare(y); y++) rows.push(y);
    expect(rows.length).toBeGreaterThan(80);
    // Those rows and the labels under them: only the card's cream and the frame's green outside.
    const outside = [...Array(WIDTH).keys()].filter((x) => x < CONTENT.left || x >= CONTENT.right);
    for (let y = rows[0]!; y <= rows.at(-1)! + 50; y++) {
      for (const x of outside) {
        const pixel = at(x, y);
        expect(near(pixel, CREAM) || near(pixel, GREEN), `pixel ${x},${y} is ${[...pixel]}`).toBe(true);
      }
    }
  });

  it('labels the squares with short names', () => {
    expect(squareLabel('slang', 'Slang & Pidgin')).toBe('Slang');
    expect(squareLabel('nollywood', 'Nollywood')).toBe('Nolly');
    expect(squareLabel('mixed', 'Mixed Naija')).toBe('Mixed');
    // A category added later: its first word.
    expect(squareLabel('campus', 'Campus Clash')).toBe('Campus');
    expect(squareLabel('quiz')).toBe('quiz');
  });
});
