import { describe, expect, it } from 'vitest';
import { actionsLayout } from './tiles';

describe("Home's action tiles", () => {
  it('go four across only where "Challenge" fits whole', () => {
    expect(actionsLayout(1024, 1)).toBe('wide');
    expect(actionsLayout(440, 1)).toBe('wide');
  });

  it('go two by two, words beside the icon, on most phones', () => {
    for (const width of [360, 393, 412]) expect(actionsLayout(width, 1), String(width)).toBe('beside');
    // Bigger text on a 412 dp phone still fits beside the icon; on a 360 dp one it does not.
    expect(actionsLayout(412, 1.3)).toBe('beside');
    expect(actionsLayout(360, 1.3)).toBe('under');
  });

  it('put the icon above the words on the smallest phones', () => {
    expect(actionsLayout(320, 1)).toBe('under');
  });
});
