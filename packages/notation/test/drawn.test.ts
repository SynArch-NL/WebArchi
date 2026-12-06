// The drawings of the notation against their frozen files (issue #293): a change to one point of
// a figure, to one icon, to an end of a connection, or to the order in which a view paints fails
// here, in `pnpm check`, without a browser and without a font. The files are in
// `fixtures/drawn/`, with their index; `drawn/drawings.ts` makes them and says what their form
// leaves out. A drawing that changed on purpose is frozen again by
// `node packages/notation/test/drawn/freeze-drawings.ts`, never by a test run.

import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { ELEMENT_TYPES, RELATIONSHIP_TYPES } from '@webarchi/core';

import { drawScene, type SvgElement } from '../src/index.ts';
import { iconOf } from '../src/icons.ts';
import { demoScenes, drawnFixtures, fixtureText, viewDocument } from './drawn/drawings.ts';

const FROZEN = new URL('./fixtures/drawn/', import.meta.url);
const UPDATE = 'node packages/notation/test/drawn/freeze-drawings.ts';

/** A frozen file's text, with the line ends of the repository whatever the checkout wrote. */
function frozen(path: string): string | undefined {
  try {
    return readFileSync(new URL(path, FROZEN), 'utf8').replaceAll('\r\n', '\n');
  } catch {
    return undefined;
  }
}

const drawn = drawnFixtures();

describe('the drawings against their frozen files', () => {
  it.each([...drawn.keys()])('draws %s as it is frozen', (path) => {
    const expected = frozen(path);
    expect(
      expected,
      `fixtures/drawn/${path} is missing; freeze it deliberately with: ${UPDATE}`,
    ).toBeDefined();
    expect(
      drawn.get(path),
      `the drawing differs from fixtures/drawn/${path}; if the change is meant, look at the ` +
        `new drawing and freeze it with: ${UPDATE}`,
    ).toBe(expected);
  });

  it('has no frozen file that nothing draws any more', () => {
    const files = readdirSync(FROZEN, { recursive: true, encoding: 'utf8' })
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => path.endsWith('.svg'));
    expect(files.filter((path) => !drawn.has(path))).toEqual([]);
  });

  it('names every frozen file in the index, with what a review found', () => {
    const index = frozen('README.md') ?? '';
    const rows = new Map(
      [...index.matchAll(/^\| `([^`]+\.svg)` \|(.*)\|$/gmu)].map((row) => [row[1], row[2]]),
    );
    expect([...drawn.keys()].filter((path) => !rows.has(path))).toEqual([]);
    expect([...rows.keys()].filter((path) => path !== undefined && !drawn.has(path))).toEqual([]);
    // Every row says what the review of the drawing found: as Archi draws it, as the pinned
    // Archi source draws it, or what deviates, with the issue that holds the work.
    for (const [path, row] of rows) {
      expect(row, path).toMatch(
        /\| (as Archi|as the pinned source: \S|deviates \(#\d+\): \S|no reference: \S)/u,
      );
    }
  });
});

describe('what the frozen files hold', () => {
  it('covers every element class, with two figures and an icon for all but the junction', () => {
    expect(ELEMENT_TYPES).toHaveLength(61);
    for (const elementClass of ELEMENT_TYPES) {
      const text = drawn.get(`elements/${elementClass}.svg`) ?? '';
      if (elementClass === 'Junction') {
        expect(text).toContain('data-drawing="and junction"');
        expect(text).toContain('data-drawing="or junction"');
        continue;
      }
      expect(iconOf(elementClass), elementClass).toBeDefined();
      for (const name of ['figure 1', 'figure 2', 'filled icon']) {
        // A part that draws nothing would be one line: its opening tag closed at once.
        expect(text, `${elementClass}, ${name}`).toMatch(
          new RegExp(`<g data-drawing="${name}"[^>]*[^/]>\\n {4}<`, 'u'),
        );
      }
    }
  });

  it('holds the icon of every relationship as a legend draws it', () => {
    const text = drawn.get('objects/legend-relationships.svg') ?? '';
    expect(RELATIONSHIP_TYPES).toHaveLength(11);
    // An icon for each of the eleven relationships and the two elements, each with its label.
    expect(text.match(/<g transform="translate\(/gu)).toHaveLength(13);
    expect(text.match(/ relation<\/text>/gu)).toHaveLength(11);
  });

  it('holds every view of the demo model', () => {
    const views = [...drawn.keys()].filter((path) => path.startsWith('views/archisurance/'));
    expect(views).toHaveLength(17);
  });

  it('writes no number with more than three decimals, and none of the machine', () => {
    for (const [path, text] of drawn) {
      expect(text, path).not.toMatch(/\d\.\d{4,}/u);
      expect(text, path).not.toMatch(/NaN|Infinity|undefined/u);
    }
  });
});

describe('the paint order of a view', () => {
  // The Layered View of the demo model: groups with elements nested in them, and connections.
  const layered = demoScenes().get('4056')?.scene;

  /** The lines of a view's file with two of the scene's parts exchanged. */
  const exchanged = (pick: (parts: SvgElement[]) => [number, number]): string => {
    if (layered === undefined) {
      throw new Error('The demo model has no view 4056');
    }
    const parts = [...drawScene(layered)];
    const [first, second] = pick(parts);
    const [a, b] = [parts[first], parts[second]];
    if (a === undefined || b === undefined) {
      throw new Error('No such parts');
    }
    parts[first] = b;
    parts[second] = a;
    const document = viewDocument(layered);
    return fixtureText({ ...document, children: parts });
  };

  it('is frozen: a group before the elements in it, and every object before a connection', () => {
    const text = drawn.get('views/archisurance/4056.svg');
    expect(layered?.objects.length).toBeGreaterThan(10);
    const objects = layered?.objects.length ?? 0;
    // A container and the object painted after it, in it.
    const child = layered?.objects.findIndex((object) => object.parentId !== undefined) ?? -1;
    expect(child).toBeGreaterThan(0);
    expect(exchanged(() => [child - 1, child])).not.toBe(text);
    // The last object and the first connection.
    expect(exchanged(() => [objects - 1, objects])).not.toBe(text);
    // Two connections.
    expect(exchanged(() => [objects, objects + 1])).not.toBe(text);
    // And nothing exchanged is the frozen file.
    expect(exchanged(() => [0, 0])).toBe(text);
  });
});
