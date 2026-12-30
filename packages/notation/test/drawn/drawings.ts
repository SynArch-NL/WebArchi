// What the notation draws, as files to freeze (issue #293): the two figures and the icon of every
// element class at one size, the other diagram objects, the connections of every relationship and
// of the plain connection with their ends, and every view of the demo model (Archisurance) as
// `drawScene` draws it. `drawn.test.ts` compares each with its frozen file in
// `test/fixtures/drawn/`; `freeze-drawings.ts` writes the files, deliberately.
//
// A file is a standalone SVG document, so that a reviewer can open it, and reads as text: one
// element on a line, indented by its depth. It depends on nothing of the machine:
// - text is measured with `ESTIMATED_MEASURE`, the arithmetic estimate that a server draws a
//   view's image with, not with a font of the machine;
// - every number is rounded to three decimals (`settled`), also inside path data, points, and
//   transforms, so that the last digit of a sine does not differ between machines;
// - the IDs in the markup come from the IDs of the model's file and of the views built here,
//   which are fixed.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  ACCESS_TYPES,
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  indexModel,
  isSubtypeOf,
  type ModelIndex,
} from '@webarchi/core';

import {
  buildScene,
  defaultFillColour,
  drawObject,
  drawScene,
  drawSceneConnection,
  ESTIMATED_MEASURE,
  figurePreviewView,
  FIGURE_PREVIEW_SIZE,
  imageBounds,
  svgElement,
  type Bounds,
  type Scene,
  type SceneConcept,
  type SceneView,
  type SvgElement,
  type ViewConnection,
  type ViewInput,
  type ViewNode,
} from '../../src/index.ts';
import { drawFilledIcon } from '../../src/icons.ts';

/** The demo model of the stacks, whose views are frozen. */
export const DEMO_MODEL = new URL(
  '../../../semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);

// ---- The form of a frozen file ----

/** The attributes whose text holds numbers: rounded like a number. */
const NUMBERS_IN_TEXT: ReadonlySet<string> = new Set([
  'd',
  'points',
  'transform',
  'viewBox',
  'stroke-dasharray',
]);

/** A number without floating-point noise: three decimals, and no negative zero. */
function settled(value: number): string {
  return String(Math.round(value * 1000) / 1000 + 0);
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\u00a0': '&#160;',
};
const escaped = (text: string) =>
  text.replace(/[&<>"\u00a0]/gu, (character) => ESCAPES[character] ?? character);

function attributeText(name: string, value: string | number): string {
  if (typeof value === 'number') {
    return settled(value);
  }
  return NUMBERS_IN_TEXT.has(name)
    ? value.replace(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gu, (number) => settled(Number(number)))
    : value;
}

function lines(element: SvgElement, depth: number, out: string[]): void {
  const indent = '  '.repeat(depth);
  const attributes = Object.entries(element.attributes)
    .map(([name, value]) => ` ${name}="${escaped(attributeText(name, value))}"`)
    .join('');
  const open = `${indent}<${element.tag}${attributes}`;
  if (element.text !== undefined) {
    out.push(`${open}>${escaped(element.text)}</${element.tag}>`);
    return;
  }
  const children = element.children ?? [];
  if (children.length === 0) {
    out.push(`${open}/>`);
    return;
  }
  out.push(`${open}>`);
  for (const child of children) {
    lines(child, depth + 1, out);
  }
  out.push(`${indent}</${element.tag}>`);
}

/** The text of a frozen file: the document, one element on a line, ending with a line end. */
export function fixtureText(document: SvgElement): string {
  const out: string[] = [];
  lines(document, 0, out);
  return `${out.join('\n')}\n`;
}

/** A standalone document that shows `area`, at its own size. */
function documentOf(area: Bounds, children: readonly SvgElement[]): SvgElement {
  return svgElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width: area.width,
      height: area.height,
      viewBox: `${String(area.x)} ${String(area.y)} ${String(area.width)} ${String(area.height)}`,
    },
    children,
  );
}

/** A part of a file with its name, moved to its place in the document. */
function part(name: string, x: number, y: number, children: readonly SvgElement[]): SvgElement {
  return svgElement(
    'g',
    { 'data-drawing': name, transform: `translate(${String(x)} ${String(y)})` },
    children,
  );
}

// ---- The figures and the icon of an element class ----

const MARGIN = 10;
const { width: FIGURE_WIDTH, height: FIGURE_HEIGHT } = FIGURE_PREVIEW_SIZE;

/** The words of a class name, as its default name: `BusinessActor` is "Business Actor". */
const wordsOf = (elementClass: string) => elementClass.replace(/(?<=[a-z])(?=[A-Z])/gu, ' ');

/** The drawing of one object of a view built here, at (0, 0). */
function drawnObject(
  view: ViewInput,
  concepts: ReadonlyMap<string, SceneConcept>,
  id: string,
): SvgElement[] {
  const scene = buildScene(view, concepts, ESTIMATED_MEASURE);
  const object = scene.objects.find((each) => each.id === id);
  if (object === undefined) {
    throw new Error(`The view ${view.id} has no object ${id}`);
  }
  return drawObject(object);
}

/**
 * An element class at the size of Archi's figure previews (120 by 55, `figurePreviewView`), with
 * its default name and Archi's colours: its figure 1 (the box with its icon), its figure 2 (its
 * own shape; a junction has none), and its icon as a legend draws it, in black and filled with
 * the class's colour. A junction shows as its two types at Archi's size of 15 instead.
 */
function elementDocument(elementClass: string): SvgElement {
  if (elementClass === 'Junction') {
    const junction = (type: string, id: string): SvgElement[] =>
      drawnObject(
        {
          id: 'junctions',
          eClass: 'ArchimateDiagramModel',
          children: [
            {
              eClass: 'DiagramModelArchimateObject',
              id,
              archimateElement: id,
              bounds: { x: 0, y: 0, width: 15, height: 15 },
            },
          ],
        },
        new Map([[id, { type: 'Junction', name: '', junctionType: type }]]),
        id,
      );
    return documentOf({ x: -MARGIN, y: -MARGIN, width: 30 + 15 + 2 * MARGIN, height: 15 + 20 }, [
      part('and junction', 0, 0, junction('and', 'and')),
      part('or junction', 30, 0, junction('or', 'or')),
    ]);
  }
  const figure = (type: number) => {
    const { view, concepts } = figurePreviewView(elementClass, type, wordsOf(elementClass));
    return drawnObject(view, concepts, 'preview');
  };
  const step = FIGURE_WIDTH + 2 * MARGIN;
  return documentOf(
    { x: -MARGIN, y: -MARGIN, width: 2 * step + 16 + 2 * MARGIN, height: FIGURE_HEIGHT + 20 },
    [
      part('figure 1', 0, 0, figure(0)),
      part('figure 2', step, 0, figure(1)),
      part('filled icon', 2 * step, 20, [
        svgElement(
          'g',
          {
            transform: 'translate(0.5 0.5)',
            fill: 'none',
            stroke: '#000000',
            color: '#000000',
            'stroke-width': 1,
          },
          drawFilledIcon(elementClass, defaultFillColour(elementClass)),
        ),
      ]),
    ],
  );
}

// ---- The other diagram objects ----

const OBJECT_CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['process', { type: 'BusinessProcess', name: 'Handle claim' }],
  ['serves', { type: 'ServingRelationship', name: '' }],
  // One relationship of every type, for the legend that lists them all.
  ...RELATIONSHIP_TYPES.map((type): [string, SceneConcept] => [type, { type, name: '' }]),
]);

function objectDocument(node: ViewNode, others: readonly ViewNode[] = []): SvgElement {
  const view: ViewInput = {
    id: 'objects',
    eClass: 'ArchimateDiagramModel',
    children: [node, ...others],
  };
  const scene = buildScene(view, OBJECT_CONCEPTS, ESTIMATED_MEASURE, {
    views: new Map([['other-view', { type: 'ArchimateDiagramModel', name: 'Another view' }]]),
  });
  const object = scene.objects.find((each) => each.id === node.id);
  if (object === undefined) {
    throw new Error(`No object ${node.id}`);
  }
  return documentOf(
    {
      x: -MARGIN,
      y: -MARGIN,
      width: object.bounds.width + 2 * MARGIN,
      height: object.bounds.height + 2 * MARGIN,
    },
    [part(node.id, 0, 0, drawObject(object))],
  );
}

function objectDocuments(): [string, SvgElement][] {
  const at = (width: number, height: number) => ({ x: 0, y: 0, width, height });
  /** What a legend lists: an actor that serves a process, beside the legend. */
  const listed: ViewNode[] = [
    {
      eClass: 'DiagramModelArchimateObject',
      id: 'a',
      archimateElement: 'actor',
      bounds: { x: 300, y: 0, width: 120, height: 55 },
      sourceConnections: [
        {
          eClass: 'DiagramModelArchimateConnection',
          id: 'c',
          source: 'a',
          target: 'p',
          archimateRelationship: 'serves',
        },
      ],
    },
    {
      eClass: 'DiagramModelArchimateObject',
      id: 'p',
      archimateElement: 'process',
      bounds: { x: 300, y: 100, width: 120, height: 55 },
    },
  ];
  /** What the second legend lists: the actor and the process, and one relationship of each type. */
  const everyRelationship: ViewNode[] = [
    {
      eClass: 'DiagramModelArchimateObject',
      id: 'a',
      archimateElement: 'actor',
      bounds: { x: 300, y: 0, width: 120, height: 55 },
      sourceConnections: RELATIONSHIP_TYPES.map((type) => ({
        eClass: 'DiagramModelArchimateConnection',
        id: `c-${type}`,
        source: 'a',
        target: 'p',
        archimateRelationship: type,
      })),
    },
    {
      eClass: 'DiagramModelArchimateObject',
      id: 'p',
      archimateElement: 'process',
      bounds: { x: 300, y: 100, width: 120, height: 55 },
    },
  ];
  return [
    [
      'group',
      objectDocument({
        eClass: 'DiagramModelGroup',
        id: 'group',
        name: 'Group',
        bounds: at(200, 100),
      }),
    ],
    [
      'note',
      objectDocument({
        eClass: 'DiagramModelNote',
        id: 'note',
        content: 'A note with a text that takes more than one line',
        bounds: at(185, 80),
      }),
    ],
    [
      'view-reference',
      objectDocument({
        eClass: 'DiagramModelReference',
        id: 'reference',
        referencedModel: 'other-view',
        bounds: at(120, 55),
      }),
    ],
    [
      'legend',
      objectDocument(
        {
          eClass: 'DiagramModelNote',
          id: 'legend',
          bounds: at(210, 100),
          features: [{ name: 'legend', value: '' }],
        },
        listed,
      ),
    ],
    [
      'legend-relationships',
      objectDocument(
        {
          eClass: 'DiagramModelNote',
          id: 'legend-relationships',
          bounds: at(210, 300),
          features: [{ name: 'legend', value: '' }],
        },
        everyRelationship,
      ),
    ],
  ];
}

// ---- The connections ----

/** One connection per row, 160 long between two notes, each in a part named after its kind. */
function connectionsDocument(
  rows: readonly {
    readonly name: string;
    readonly connection: Omit<ViewConnection, 'id' | 'source' | 'target'>;
  }[],
  concepts: ReadonlyMap<string, SceneConcept>,
): SvgElement {
  const ROW = 30;
  const end = (id: string, x: number, y: number, connection?: ViewConnection): ViewNode => ({
    eClass: 'DiagramModelNote',
    id,
    bounds: { x, y, width: 20, height: 20 },
    ...(connection === undefined ? {} : { sourceConnections: [connection] }),
  });
  const view: ViewInput = {
    id: 'connections',
    eClass: 'ArchimateDiagramModel',
    children: rows.flatMap((row, index) => [
      end(`s${String(index)}`, 0, index * ROW, {
        ...row.connection,
        id: `c${String(index)}`,
        source: `s${String(index)}`,
        target: `t${String(index)}`,
      }),
      end(`t${String(index)}`, 180, index * ROW),
    ]),
  };
  const scene = buildScene(view, concepts, ESTIMATED_MEASURE);
  return documentOf(
    { x: -MARGIN, y: -MARGIN, width: 200 + 2 * MARGIN, height: rows.length * ROW + MARGIN },
    rows.map((row, index) => {
      const connection = scene.connections.find((each) => each.id === `c${String(index)}`);
      const drawn = connection === undefined ? undefined : drawSceneConnection(connection);
      if (drawn === undefined) {
        throw new Error(`The connection ${row.name} is not drawn`);
      }
      return part(row.name, 0, 0, [drawn]);
    }),
  );
}

function relationshipsDocument(): SvgElement {
  const kinds: readonly (readonly [string, SceneConcept])[] = [
    ['composition', { type: 'CompositionRelationship' }],
    ['aggregation', { type: 'AggregationRelationship' }],
    ['assignment', { type: 'AssignmentRelationship' }],
    ['realization', { type: 'RealizationRelationship' }],
    ['serving', { type: 'ServingRelationship' }],
    ['access, write', { type: 'AccessRelationship', accessType: 'write' }],
    ['access, read', { type: 'AccessRelationship', accessType: 'read' }],
    ['access, unspecified', { type: 'AccessRelationship', accessType: 'access' }],
    ['access, read and write', { type: 'AccessRelationship', accessType: 'readWrite' }],
    [
      'influence, with a name and a strength',
      { type: 'InfluenceRelationship', name: 'helps', strength: '++' },
    ],
    ['triggering', { type: 'TriggeringRelationship' }],
    ['flow', { type: 'FlowRelationship' }],
    ['specialization', { type: 'SpecializationRelationship' }],
    ['association', { type: 'AssociationRelationship', directed: false }],
    ['association, directed', { type: 'AssociationRelationship', directed: true }],
    ['influence, with a strength alone', { type: 'InfluenceRelationship', strength: '++' }],
  ];
  return connectionsDocument(
    kinds.map(([name]) => ({
      name,
      connection: { eClass: 'DiagramModelArchimateConnection', archimateRelationship: name },
    })),
    new Map(kinds),
  );
}

/**
 * The plain connection: its line styles, and each arrow at each end, by the bits of its type as
 * Archi stores them (`IDiagramModelConnection`: 1 and 8 a filled arrow, 2 dashed, 4 dotted, 16
 * and 32 a hollow arrow, 64 and 128 an open one).
 */
function plainConnectionsDocument(): SvgElement {
  const types: readonly (readonly [string, number])[] = [
    ['solid, no arrows', 0],
    ['dashed', 2],
    ['dotted', 4],
    ['filled arrow at the target', 1],
    ['filled arrow at the source', 8],
    ['hollow arrow at the target', 16],
    ['hollow arrow at the source', 32],
    ['open arrow at the target', 64],
    ['open arrow at the source', 128],
    ['dashed, with a filled arrow at both ends', 2 | 1 | 8],
  ];
  return connectionsDocument(
    types.map(([name, type]) => ({
      name,
      connection: { eClass: 'DiagramModelConnection', type },
    })),
    new Map(),
  );
}

// ---- The views of the demo model ----

const ACCESS_NAMES: Readonly<Record<number, string>> = Object.fromEntries(
  ACCESS_TYPES.map((type) => [type.value, type.name === 'unspecified' ? 'access' : type.name]),
);

/** The concepts of a model as a view's read model gives them. */
function conceptsOf(index: ModelIndex): Map<string, SceneConcept> {
  const concepts = new Map<string, SceneConcept>();
  for (const [id, object] of index.byId) {
    if (isSubtypeOf(object.eClass, 'ArchimateConcept')) {
      const fields = object as unknown as Readonly<Record<string, unknown>>;
      concepts.set(id, {
        type: object.eClass,
        name: typeof fields.name === 'string' ? fields.name : '',
        ...(object.eClass === 'AccessRelationship'
          ? { accessType: ACCESS_NAMES[Number(fields.accessType ?? 0)] ?? 'write' }
          : {}),
        ...(typeof fields.strength === 'string' ? { strength: fields.strength } : {}),
        ...(object.eClass === 'AssociationRelationship'
          ? { directed: fields.directed === true }
          : {}),
        ...(object.eClass === 'Junction'
          ? { junctionType: fields.type === 'or' ? 'or' : 'and' }
          : {}),
      });
    }
  }
  return concepts;
}

/** The scenes of every view of a model's file, by view ID, with the view's name. */
export function modelScenes(
  file: URL,
): Map<string, { readonly name: string; readonly scene: Scene }> {
  const { model } = loadArchimateFile(readFileSync(file));
  const index = indexModel(model);
  const concepts = conceptsOf(index);
  const views = new Map<string, SceneView>();
  const inputs: (ViewInput & { readonly name?: string })[] = [];
  for (const [id, object] of index.byId) {
    if (isSubtypeOf(object.eClass, 'DiagramModel')) {
      const view = object as unknown as ViewInput & { readonly name?: string };
      views.set(id, { type: object.eClass, name: view.name ?? '' });
      inputs.push(view);
    }
  }
  return new Map(
    inputs.map((view) => [
      view.id,
      {
        name: view.name ?? '',
        scene: buildScene(view, concepts, ESTIMATED_MEASURE, { views }),
      },
    ]),
  );
}

/** The scenes of every view of the demo model. */
export const demoScenes = () => modelScenes(DEMO_MODEL);

/** A view as its image: the area that Archi exports (`imageBounds`), and `drawScene` in it. */
export function viewDocument(scene: Scene): SvgElement {
  return documentOf(imageBounds(scene), drawScene(scene));
}

// ---- Every frozen file ----

/** A file's name from an ID: what a file system may refuse becomes a hyphen. */
const fileName = (id: string) => id.replace(/[^A-Za-z0-9-]/gu, '-');

/**
 * Every drawing to freeze, as the text of its file, by the file's path under
 * `test/fixtures/drawn/`.
 */
export function drawnFixtures(): Map<string, string> {
  const files = new Map<string, string>();
  for (const elementClass of ELEMENT_TYPES) {
    files.set(`elements/${elementClass}.svg`, fixtureText(elementDocument(elementClass)));
  }
  for (const [name, document] of objectDocuments()) {
    files.set(`objects/${name}.svg`, fixtureText(document));
  }
  files.set('connections/relationships.svg', fixtureText(relationshipsDocument()));
  files.set('connections/plain.svg', fixtureText(plainConnectionsDocument()));
  for (const [id, { scene }] of demoScenes()) {
    files.set(`views/archisurance/${fileName(id)}.svg`, fixtureText(viewDocument(scene)));
  }
  return files;
}
