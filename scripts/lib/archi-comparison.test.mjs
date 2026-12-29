// The comparison of the views with Archi's images (#388, tests/gui/compare/), as far as it needs no
// browser: how a differing pixel is told, what a view's tolerance lets through, that every view has
// one, and which fonts and language a text may be drawn in. `pnpm compare:archi` compares the views
// themselves.

import { describe, expect, it } from 'vitest';

import { browserEnvironment, wrongFont } from '../../tests/gui/compare/fonts.ts';
import { difference } from '../../tests/gui/compare/pixels.ts';
import { failuresOf, readTolerances, tolerancesOf } from '../../tests/gui/compare/tolerances.ts';
import { allImages } from './archi-images.mjs';

/** @typedef {import('../../tests/gui/compare/pixels.ts').Pixels} Pixels */

/** The colours of the drawings below, by their letter. */
const COLOURS = /** @type {const} */ ({
  '.': [255, 255, 255, 255],
  '#': [0, 0, 0, 255],
  // Near black, within what two renderers differ in, and past it.
  n: [24, 24, 24, 255],
  o: [25, 25, 25, 255],
});

/**
 * A drawing of letters as an image, on a white ground of 12 by 12 pixels.
 * @param {number} left
 * @param {number} top
 * @param {string[]} rows
 * @returns {Pixels}
 */
function image(left, top, ...rows) {
  const size = 12;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (const [y, row] of rows.entries()) {
    for (const [x, letter] of [...row].entries()) {
      const colour = COLOURS[/** @type {keyof typeof COLOURS} */ (letter)];
      data.set(colour, ((top + y) * size + left + x) * 4);
    }
  }
  return { width: size, height: size, data };
}

describe('the pixels in which two images differ', () => {
  it('are none for the same image, and all of a drawing that lies elsewhere', () => {
    const drawing = image(4, 4, '####', '####');
    expect(difference(drawing, drawing)).toEqual({ differing: 0, drawn: 8 });
    expect(difference(drawing, image(4, 8, '####', '####'))).toEqual({ differing: 16, drawn: 16 });
  });

  it('forgive a colour that is 24 away, and a pixel that has its like beside it', () => {
    expect(difference(image(4, 4, '#'), image(4, 4, 'n')).differing).toBe(0);
    expect(difference(image(4, 4, '#'), image(4, 4, 'o')).differing).toBe(1);
    // A line of two pixels wide where the other has one, and a line a pixel lower.
    expect(difference(image(4, 4, '####'), image(4, 4, '####', '####')).differing).toBe(0);
    expect(difference(image(4, 4, '####'), image(4, 5, '####')).differing).toBe(0);
    expect(difference(image(4, 4, '####'), image(4, 6, '####')).differing).toBe(8);
  });

  it('count what only one of the two draws, marked at their place', () => {
    /** @type {[number, number][]} */
    const marked = [];
    const both = ['#.........#', '#.........#', '#.........#'];
    const left = ['#..........', '#..........', '#..........'];
    /** @type {(x: number, y: number) => void} */
    const mark = (x, y) => {
      marked.push([x, y]);
    };
    expect(difference(image(0, 0, ...both), image(0, 0, ...left), mark).differing).toBe(3);
    expect(marked).toEqual([
      [10, 0],
      [10, 1],
      [10, 2],
    ]);
    expect(difference(image(0, 0, ...left), image(0, 0, ...both)).differing).toBe(3);
  });

  it('count what one of them draws beyond the edge of the other', () => {
    const small = { width: 2, height: 1, data: new Uint8ClampedArray(8).fill(255) };
    const wide = image(0, 0, '..........##');
    expect(difference(small, wide)).toEqual({ differing: 2, drawn: 2 });
    expect(difference(wide, small)).toEqual({ differing: 2, drawn: 2 });
  });
});

describe('the tolerances of the views', () => {
  /** @param {number} differing */
  const view = (differing, key = 'model/view') => ({
    ...{ key, name: 'A View', differing, drawn: 1000 },
    ...{ archi: { width: 40, height: 25 }, ours: { width: 40, height: 25 } },
  });
  const tolerances = tolerancesOf([view(100)]);

  it('are those of every view that Archi drew, and of no other', () => {
    const images = Object.entries(allImages()).flatMap(([model, files]) =>
      files.map((file) => `${model}/${file.replace(/\.png$/, '')}`),
    );
    expect(Object.keys(readTolerances().views).sort()).toEqual(images.sort());
  });

  it('are what was measured, with its share of the drawing', () => {
    expect(tolerances).toEqual({
      views: { 'model/view': { name: 'A View', differing: 100, share: '10.00%' } },
    });
  });

  it('let a view through that is 5 pixels away, and none that is further, either way', () => {
    // The margin is a decision (docs/adr/README.md): a larger one lets missing connections through.
    for (const differing of [95, 100, 105]) {
      expect(failuresOf([view(differing)], tolerances)).toEqual([]);
    }
    expect(failuresOf([view(106)], tolerances)).toEqual([
      "model/view (A View): 106 pixels differ from Archi's image, 6 more than the 100 of its tolerance",
    ]);
    expect(failuresOf([view(94)], tolerances)).toEqual([
      "model/view (A View): 94 pixels differ from Archi's image, 6 fewer than the 100 of its tolerance",
    ]);
  });

  it('fail a view without one, and one without a view', () => {
    expect(failuresOf([view(100), view(0, 'model/new')], tolerances)).toEqual([
      'model/new (A View) has no tolerance',
    ]);
    expect(failuresOf([], tolerances)).toEqual([
      'model/view has a tolerance, and no such view was compared',
    ]);
  });
});

describe('the fonts that the texts are drawn in', () => {
  const text = { text: 'Client', font: 'Segoe UI' };

  it('are the one that stands in for the font of the text, and no other beside it', () => {
    expect(wrongFont(text, ['Selawik'])).toBeUndefined();
    expect(wrongFont({ text: 'Client', font: 'Arial' }, ['Liberation Sans'])).toBeUndefined();
    expect(wrongFont(text, ['Liberation Sans'])).toBe(
      '"Client" is in Segoe UI, for which Selawik stands in, and is drawn in Liberation Sans',
    );
    // A character that the font lacks is drawn in another one.
    expect(wrongFont(text, ['Selawik', 'Liberation Sans'])).toContain(
      'is drawn in Selawik and Liberation Sans',
    );
    expect(wrongFont({ text: 'Client', font: 'Verdana' }, ['Selawik'])).toContain(
      'is in Verdana, for which no font stands in',
    );
  });

  it('are named by the browser for every text but an empty one', () => {
    expect(wrongFont(text, [])).toContain('is drawn in no font that the browser names');
    expect(wrongFont({ text: '', font: 'Segoe UI' }, [])).toBeUndefined();
  });

  it('are given to the browser with a language, whatever the machine has', () => {
    const turkish = { LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8', LANGUAGE: 'tr', HOME: '/home' };
    expect(browserEnvironment({ ...turkish, FONTCONFIG_FILE: '/etc/fonts/fonts.conf' })).toEqual({
      LANG: 'tr_TR.UTF-8',
      LC_ALL: 'en_US.UTF-8',
      LANGUAGE: '',
      HOME: '/home',
      FONTCONFIG_FILE: expect.stringMatching(/compare[\\/]fonts\.conf$/),
    });
  });
});
