// @vitest-environment jsdom

// The Outline is the one place that puts the notation's drawing into the page as markup
// (`dangerouslySetInnerHTML`), and a scene holds what the users of a model typed: names, the text of
// notes, fonts, colours, and IDs. The notation escapes them (`svgMarkup`); this draws a scene whose
// every text tries to leave its place, and looks at what the page holds then (issue #302). In
// jsdom, whose parser is the browsers' own algorithm, as the other tests of hostile markup.

import { IDENTITY } from '@webarchi/diagram';
import {
  APPROXIMATE_MEASURE,
  buildScene,
  type Scene,
  type SceneConcept,
  type ViewInput,
} from '@webarchi/notation';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { createDiagramHub } from '../src/workbench/diagrams.ts';
import { Outline } from '../src/workbench/views/OutlinePanel.tsx';

startI18n();
afterEach(() => {
  cleanup();
});

/** Markup that would run, load, or lay itself over the page if it were read as markup. */
const BREAKOUT =
  '</text></g></svg><script>window.hostile = 1</script>' +
  '<img src="https://example.org/a.png" onerror="window.hostile = 2">' +
  '<svg onload="window.hostile = 3"><foreignObject><iframe src="https://example.org/">' +
  '</iframe></foreignObject><image href="https://example.org/b.png"/>' +
  '<a href="https://example.org/"><text>link</text></a><style>* { display: none }</style>';

const NAME = `Customer ${BREAKOUT} & "quoted" 'single' &lt;entity&gt;`;
const NOTE = `Note ${BREAKOUT}`;
/** What an attribute's value needs to end early and start an attribute of its own. */
const ATTRIBUTE = '" onload="window.hostile = 4" style="position:fixed;inset:0" data-made="';
/** Archi's font data, with a name that holds quotes. */
const FONT = `1|Evil${ATTRIBUTE}'|9.0|0|WINDOWS|1|0|0|0|0|0|0|0|0|1|0|0|0|0|Evil`;

/** A scene of an actor that serves a role, a note, and a group, with the texts given. */
function sceneWith(texts: { name: string; note: string; attribute: string; font: string }): Scene {
  const { name, note, attribute, font } = texts;
  const concepts: ReadonlyMap<string, SceneConcept> = new Map([
    ['actor', { type: 'BusinessActor', name }],
    ['role', { type: 'BusinessRole', name: 'Role' }],
    ['serves', { type: 'ServingRelationship', name }],
  ]);
  const view = {
    eClass: 'ArchimateDiagramModel',
    id: `v${attribute}`,
    name,
    children: [
      {
        eClass: 'DiagramModelArchimateObject',
        id: `a${attribute}`,
        archimateElement: 'actor',
        bounds: { x: 20, y: 20, width: 240, height: 110 },
        font,
        fontColor: `#000000${attribute}`,
        fillColor: `#ffffff${attribute}`,
        lineColor: `#000000${attribute}`,
        sourceConnections: [
          {
            eClass: 'DiagramModelArchimateConnection',
            id: `c${attribute}`,
            name,
            source: `a${attribute}`,
            target: 'r',
            archimateRelationship: 'serves',
            font,
            fontColor: `#000000${attribute}`,
            lineColor: `#000000${attribute}`,
          },
        ],
      },
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'r',
        archimateElement: 'role',
        bounds: { x: 400, y: 20, width: 120, height: 55 },
        targetConnections: [`c${attribute}`],
      },
      {
        eClass: 'DiagramModelNote',
        id: 'n',
        content: note,
        bounds: { x: 20, y: 200, width: 300, height: 120 },
        font,
      },
      {
        eClass: 'DiagramModelGroup',
        id: 'g',
        name,
        bounds: { x: 400, y: 200, width: 300, height: 120 },
      },
    ],
  } as ViewInput;
  return buildScene(view, concepts, APPROXIMATE_MEASURE);
}

const PLAIN = { name: 'Customer', note: 'Note', attribute: '', font: '1|Arial|9.0|0|WINDOWS|1' };

/** The elements that the notation draws with (`SvgElement`). */
const DRAWN = new Set([
  'svg',
  'g',
  'rect',
  'path',
  'circle',
  'ellipse',
  'polygon',
  'polyline',
  'line',
  'text',
  'defs',
  'linearGradient',
  'stop',
  'clipPath',
  'image',
]);

/** A text without its white space: the notation breaks a label into lines. */
const squeezed = (text: string) => text.replace(/\s+/gu, '');

/** The outline's drawing of a scene: the elements under the group that takes the markup. */
function drawn(scene: Scene): Element[] {
  const hub = createDiagramHub();
  hub.setActive({
    viewId: 'v',
    scene: () => scene,
    viewport: () => IDENTITY,
    size: () => ({ width: 400, height: 300 }),
    panTo: () => undefined,
  });
  render(<Outline diagrams={hub} />);
  const group = screen.getByRole('img', { name: 'Outline of the active view' }).querySelector('g');
  return [...(group?.querySelectorAll('*') ?? [])];
}

/** The elements of a drawing by their names, and its attributes' names. */
const shape = (elements: readonly Element[]) => ({
  elements: elements.map((element) => element.localName),
  attributes: elements.map((element) => element.getAttributeNames().sort()),
});

/** What holds for every drawing, whatever the scene's texts are. */
function expectOnlyTheDrawing(elements: readonly Element[]): void {
  // The scene is drawn: the actor, the role, the note, and the group, with their labels.
  expect(elements.length).toBeGreaterThan(10);
  // Nothing but the notation's own SVG elements, and nothing in the page beside the outline.
  for (const element of elements) {
    expect(element.namespaceURI, element.outerHTML).toBe('http://www.w3.org/2000/svg');
    expect(DRAWN.has(element.localName), element.outerHTML).toBe(true);
    // No attribute that a text made: none that handles an event or styles, and no address.
    for (const name of element.getAttributeNames()) {
      expect(name, element.outerHTML).toMatch(/^[a-z][A-Za-z-]*$/u);
      expect(name, element.outerHTML).not.toMatch(/^on|^style$|^class$|href|^src$|^data-/u);
    }
    // Every ID is the outline's own, so none can stand in for one of the page.
    if (element.hasAttribute('id')) {
      expect(element.getAttribute('id')).toMatch(/^webarchi-outline-/u);
    }
  }
  expect(
    document.querySelector(
      'script, iframe, img, style, foreignObject, image, a, [onload], [onerror]',
    ),
  ).toBeNull();
  expect((window as { hostile?: number }).hostile).toBeUndefined();
}

describe('the outline of a scene with hostile texts', () => {
  it('shows a name and a note that hold markup as the text that was typed', () => {
    const elements = drawn(sceneWith({ ...PLAIN, name: NAME, note: NOTE }));
    expectOnlyTheDrawing(elements);
    const texts = squeezed(
      elements
        .filter((element) => element.localName === 'text')
        .map((text) => text.textContent)
        .join(''),
    );
    expect(texts).toContain(squeezed(NAME));
    expect(texts).toContain(squeezed(NOTE));
  });

  it('keeps a font name, a colour, and an ID with quotes inside their attributes', () => {
    const elements = drawn(sceneWith({ ...PLAIN, attribute: ATTRIBUTE, font: FONT }));
    expectOnlyTheDrawing(elements);
    // The font's name is one family in quotes, without the double quotes that it held.
    const families = new Set(
      elements
        .map((element) => element.getAttribute('font-family'))
        .filter((family) => family?.includes('Evil')),
    );
    expect([...families]).toEqual([
      `"Evil onload=window.hostile = 4 style=position:fixed;inset:0 data-made='", sans-serif`,
    ]);
    // A colour stays the one value of its attribute, whatever it holds.
    expect(
      elements.filter((element) => element.getAttribute('fill') === `#ffffff${ATTRIBUTE}`),
    ).not.toHaveLength(0);
    // The drawing has the elements and attributes of the same scene with plain texts.
    cleanup();
    expect(shape(elements)).toEqual(shape(drawn(sceneWith(PLAIN))));
  });
});
