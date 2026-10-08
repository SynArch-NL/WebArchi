// The kitchen sink model (decision R): one model with every concept type, both figures of every
// element, specializations with images, every kind of diagram object and connection, junctions,
// relationships to relationships, connections to connections, bendpoints, Manhattan routing,
// viewpoints, label expressions, legends, the appearance features of Archi 5, and a sketch view.
// It is written as .archimate, opened, checked, and saved by the user in Archi 5.x desktop; the
// saved file becomes the frozen fixture.
//
// The IDs are readable and fixed, so the model is the same on every run.

import {
  DEFAULT_NAMES,
  ELEMENT_CATEGORIES,
  addDefaultFolders,
  createObject,
  createModel,
  defaultFolderType,
  type AnyArchimateConcept,
  type AnyDiagramModel,
  type AnyDiagramModelObject,
  type ArchimateModel,
  type Bounds,
  type ConceptType,
  type DiagramModelArchimateConnection,
  type DiagramModelArchimateObject,
  type DiagramModelConnection,
  type Feature,
  type Folder,
  type ModelClassName,
  type ModelObject,
  type Profile,
  type Property,
} from '@webarchi/core';
import { zlibSync } from 'fflate';

import { createImagePath } from '../../../src/index.ts';

// ---------------------------------------------------------------------------------------------
// Images: small PNG files made here, so the fixture needs no image files.

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const result = new Uint8Array(12 + data.length);
  const view = new DataView(result.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++) {
    result[4 + index] = type.charCodeAt(index);
  }
  result.set(data, 8);
  view.setUint32(8 + data.length, crc32(result.subarray(4, 8 + data.length)));
  return result;
}

/** A PNG image of the given size with RGBA pixels from `pixel`. */
function png(
  width: number,
  height: number,
  pixel: (x: number, y: number) => readonly [number, number, number, number],
): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA, deflate, no filter method, no interlace
  const rows = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const start = y * (1 + width * 4);
    for (let x = 0; x < width; x++) {
      rows.set(pixel(x, y), start + 1 + x * 4);
    }
  }
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlibSync(rows)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

/** An image path in Archi's form, the same on every run. */
function imagePath(seed: string, fileName: string): string {
  return createImagePath(fileName, () =>
    Uint8Array.from({ length: 16 }, (_, index) => seed.charCodeAt(index % seed.length) + index),
  );
}

const IMAGES = {
  customer: {
    path: imagePath('customer', 'customer.png'),
    bytes: png(48, 48, (x, y) =>
      (x - 24) ** 2 + (y - 24) ** 2 < 400 ? [30, 90, 200, 255] : [0, 0, 0, 0],
    ),
  },
  service: {
    path: imagePath('microservice', 'microservice.png'),
    bytes: png(48, 48, (x, y) =>
      x < 4 || y < 4 || x > 43 || y > 43 ? [20, 120, 40, 255] : [160, 230, 170, 255],
    ),
  },
  marker: {
    path: imagePath('marker', 'marker.png'),
    bytes: png(32, 32, (x, y) =>
      Math.abs(x - 16) + Math.abs(y - 16) < 14 ? [240, 140, 20, 255] : [0, 0, 0, 0],
    ),
  },
  picture: {
    path: imagePath('picture', 'picture.png'),
    bytes: png(160, 100, (x, y) => [Math.round(x * 1.5), Math.round(y * 2.5), 180, 255]),
  },
} as const;

// ---------------------------------------------------------------------------------------------
// Helpers

/** `BusinessActor` -> `business-actor`. */
const slug = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();

const feature = (name: string, value: string): Feature => createObject('Feature', { name, value });
const property = (key: string, value: string): Property => createObject('Property', { key, value });
const bounds = (x: number, y: number, width = 120, height = 55): Bounds =>
  createObject('Bounds', { x, y, width, height });

const DOCUMENTATION = 'Line one with & < > " \' and é ü ✓\nLine two\n\n  Indented line three';

// ---------------------------------------------------------------------------------------------
// Concepts

interface Concepts {
  readonly elements: Map<string, AnyArchimateConcept>;
  readonly relationships: Map<string, AnyArchimateConcept>;
}

/** A concept of any type with the given values. */
function concept(type: ConceptType, values: Record<string, unknown>): AnyArchimateConcept {
  return createObject(type as ModelClassName, values as never) as unknown as AnyArchimateConcept;
}

/** The relationship with the ID `id-rel-<id>`. */
function relationshipOf(concepts: Concepts, id: string): AnyArchimateConcept {
  const result = concepts.relationships.get(`id-rel-${id}`);
  if (result === undefined) {
    throw new Error(`kitchen sink: no relationship ${id}`);
  }
  return result;
}

function elementId(type: string, suffix = ''): string {
  return `id-${slug(type)}${suffix === '' ? '' : `-${suffix}`}`;
}

function buildConcepts(): Concepts {
  const elements = new Map<string, AnyArchimateConcept>();
  for (const category of ELEMENT_CATEGORIES) {
    for (const type of category.elementTypes) {
      elements.set(
        elementId(type),
        concept(type, {
          id: elementId(type),
          name: DEFAULT_NAMES[type],
          documentation: `${DEFAULT_NAMES[type]}: ${DOCUMENTATION}`,
          properties: [property('Category', category.id)],
        }),
      );
    }
  }
  const extra = (type: ConceptType, suffix: string, values: Record<string, unknown>) =>
    elements.set(
      elementId(type, suffix),
      concept(type, { id: elementId(type, suffix), ...values }),
    );
  extra('BusinessActor', 'customer', { name: 'Customer', profiles: ['id-profile-customer'] });
  extra('BusinessRole', 'insurant', { name: 'Insurant' });
  extra('ApplicationComponent', 'orders', {
    name: 'Orders service',
    profiles: ['id-profile-microservice'],
  });
  extra('Node', 'web-server', { name: 'Web server', profiles: ['id-profile-server'] });
  extra('Junction', 'or', { name: 'Or junction', type: 'or' });

  const relationships = new Map<string, AnyArchimateConcept>();
  const relate = (
    id: string,
    type: ConceptType,
    source: string,
    target: string,
    values: Record<string, unknown> = {},
  ) =>
    relationships.set(
      `id-rel-${id}`,
      concept(type, { id: `id-rel-${id}`, source, target, ...values }),
    );
  relate(
    'composition',
    'CompositionRelationship',
    'id-application-component',
    'id-application-interface',
  );
  relate('aggregation', 'AggregationRelationship', 'id-business-collaboration', 'id-business-role');
  relate('assignment', 'AssignmentRelationship', 'id-business-actor', 'id-business-role', {
    name: 'performs',
  });
  relate('realization', 'RealizationRelationship', 'id-artifact', 'id-application-component');
  relate('serving', 'ServingRelationship', 'id-application-service', 'id-business-process');
  relate('access-write', 'AccessRelationship', 'id-business-process', 'id-business-object', {
    accessType: 0,
  });
  relate('access-read', 'AccessRelationship', 'id-business-process', 'id-business-object', {
    accessType: 1,
  });
  relate('access-unspecified', 'AccessRelationship', 'id-business-process', 'id-business-object', {
    accessType: 2,
  });
  relate('access-read-write', 'AccessRelationship', 'id-business-process', 'id-business-object', {
    accessType: 3,
  });
  relate('influence', 'InfluenceRelationship', 'id-driver', 'id-goal', { strength: '++' });
  relate('influence-plain', 'InfluenceRelationship', 'id-requirement', 'id-goal');
  relate('triggering', 'TriggeringRelationship', 'id-business-event', 'id-business-process');
  relate('flow', 'FlowRelationship', 'id-business-function', 'id-business-process', {
    name: 'Critical flow',
    profiles: ['id-profile-critical-flow'],
  });
  relate(
    'specialization',
    'SpecializationRelationship',
    'id-business-role-insurant',
    'id-business-role',
  );
  relate(
    'association-directed',
    'AssociationRelationship',
    'id-business-actor',
    'id-business-object',
    {
      directed: true,
    },
  );
  relate('association', 'AssociationRelationship', 'id-stakeholder', 'id-driver');
  // Junctions: an and-junction with triggering, an or-junction with flow.
  relate('and-in', 'TriggeringRelationship', 'id-business-event', 'id-junction');
  relate('and-out-1', 'TriggeringRelationship', 'id-junction', 'id-business-function');
  relate('and-out-2', 'TriggeringRelationship', 'id-junction', 'id-business-interaction');
  relate('or-in', 'FlowRelationship', 'id-business-process', 'id-junction-or');
  relate('or-out-1', 'FlowRelationship', 'id-junction-or', 'id-business-function');
  relate('or-out-2', 'FlowRelationship', 'id-junction-or', 'id-business-interaction');
  // Relationships to relationships.
  relate('grouping-aggregates', 'AggregationRelationship', 'id-grouping', 'id-rel-assignment');
  relate('object-on-flow', 'AssociationRelationship', 'id-business-object', 'id-rel-flow');
  // Specialized concepts and the rest of the technology and application layers.
  relate(
    'customer-role',
    'AssignmentRelationship',
    'id-business-actor-customer',
    'id-business-role-insurant',
  );
  relate(
    'orders-function',
    'AssignmentRelationship',
    'id-application-component-orders',
    'id-application-function',
    {
      name: 'Shown name',
    },
  );
  relate(
    'function-service',
    'RealizationRelationship',
    'id-application-function',
    'id-application-service',
  );
  relate('orders-data', 'AccessRelationship', 'id-application-component-orders', 'id-data-object', {
    accessType: 1,
  });
  relate('server-software', 'CompositionRelationship', 'id-node-web-server', 'id-system-software');
  relate('device-network', 'ServingRelationship', 'id-device', 'id-communication-network');
  relate(
    'serving-components',
    'ServingRelationship',
    'id-application-component-orders',
    'id-application-component',
  );
  return { elements, relationships };
}

const PROFILES: readonly Profile[] = [
  createObject('Profile', {
    id: 'id-profile-customer',
    name: 'Customer',
    conceptType: 'BusinessActor',
    imagePath: IMAGES.customer.path,
  }),
  createObject('Profile', {
    id: 'id-profile-microservice',
    name: 'Microservice',
    conceptType: 'ApplicationComponent',
    imagePath: IMAGES.service.path,
  }),
  createObject('Profile', { id: 'id-profile-server', name: 'Server', conceptType: 'Node' }),
  createObject('Profile', {
    id: 'id-profile-critical-flow',
    name: 'Critical flow',
    conceptType: 'FlowRelationship',
  }),
];

// ---------------------------------------------------------------------------------------------
// Views

class ViewBuilder {
  readonly #outgoing = new Map<string, ModelObject[]>();
  readonly #incoming = new Map<string, string[]>();
  readonly #conceptObjects = new Map<string, string>();

  /** A diagram object of an element; the first one of an element is the end of its connections. */
  element(
    id: string,
    element: string,
    box: Bounds,
    values: Partial<Omit<DiagramModelArchimateObject, 'eClass'>> = {},
  ): DiagramModelArchimateObject {
    if (!this.#conceptObjects.has(element)) {
      this.#conceptObjects.set(element, id);
    }
    return createObject('DiagramModelArchimateObject', {
      id,
      archimateElement: element,
      bounds: box,
      ...values,
    });
  }

  /** A connection of a relationship between the first objects of its ends (objects or connections). */
  connect(
    id: string,
    relationship: AnyArchimateConcept,
    values: Partial<Omit<DiagramModelArchimateConnection, 'eClass'>> = {},
  ): void {
    const { source, target } = relationship as { source?: string; target?: string };
    const from = this.#conceptObjects.get(source ?? '');
    const to = this.#conceptObjects.get(target ?? '');
    if (from === undefined || to === undefined) {
      throw new Error(`kitchen sink: ${id} has an end that the view does not show`);
    }
    this.#conceptObjects.set(relationship.id, id);
    this.#add(
      from,
      to,
      createObject('DiagramModelArchimateConnection', {
        id,
        source: from,
        target: to,
        archimateRelationship: relationship.id,
        ...values,
      }),
    );
  }

  /** A plain connection between two diagram components. */
  line(
    id: string,
    from: string,
    to: string,
    values: Partial<Omit<DiagramModelConnection, 'eClass'>> = {},
  ) {
    this.#add(
      from,
      to,
      createObject('DiagramModelConnection', { id, source: from, target: to, ...values }),
    );
  }

  #add(from: string, to: string, connection: ModelObject & { readonly id: string }) {
    this.#outgoing.set(from, [...(this.#outgoing.get(from) ?? []), connection]);
    this.#incoming.set(to, [...(this.#incoming.get(to) ?? []), connection.id]);
  }

  /** The objects with their connections; a connection can start at another connection. */
  finish<T extends ModelObject>(object: T): T {
    const values = object as unknown as Record<string, unknown>;
    const id = values.id as string | undefined;
    const result: Record<string, unknown> = { ...values };
    if ('sourceConnections' in values) {
      result.sourceConnections = (this.#outgoing.get(id ?? '') ?? []).map((connection) =>
        this.finish(connection),
      );
      result.targetConnections = this.#incoming.get(id ?? '') ?? [];
    }
    if (Array.isArray(values.children)) {
      result.children = (values.children as ModelObject[]).map((child) => this.finish(child));
    }
    return result as T;
  }
}

/** One view per category with both figures of every element, in two groups. */
function elementViews(): AnyDiagramModel[] {
  return ELEMENT_CATEGORIES.map((category) => {
    const view = new ViewBuilder();
    const perRow = 7;
    const group = (figure: number, top: number) => {
      const types = category.elementTypes.filter((type) => figure === 0 || type !== 'Junction');
      const rows = Math.ceil(types.length / perRow);
      return createObject('DiagramModelGroup', {
        id: `id-view-${category.id}-figure-${String(figure + 1)}`,
        name: `Figure ${String(figure + 1)}`,
        bounds: bounds(12, top, 24 + perRow * 140, 48 + rows * 80),
        children: types.map((type, index) =>
          view.element(
            `id-object-${slug(type)}-figure-${String(figure + 1)}`,
            elementId(type),
            type === 'Junction'
              ? bounds(20 + (index % perRow) * 140, 34 + Math.floor(index / perRow) * 80, 15, 15)
              : bounds(12 + (index % perRow) * 140, 30 + Math.floor(index / perRow) * 80),
            figure === 0 ? {} : { type: 1 },
          ),
        ),
      });
    };
    const first = group(0, 12);
    const firstHeight = first.bounds?.height ?? 0;
    return createObject('ArchimateDiagramModel', {
      id: `id-view-${slug(category.id)}`,
      name: `Elements: ${category.id}`,
      documentation: `Every element of the category ${category.id}, with figure 1 and figure 2.`,
      children: [first, group(1, 24 + firstHeight)].map((item) => view.finish(item)),
    });
  });
}

function relationshipsView(concepts: Concepts): AnyDiagramModel {
  const view = new ViewBuilder();
  const relationship = (id: string) => relationshipOf(concepts, id);
  const at = (column: number, row: number) => bounds(24 + column * 180, 24 + row * 110);
  const children: AnyDiagramModelObject[] = [
    // A component with its interface nested inside it.
    view.element(
      'id-rv-application-component',
      'id-application-component',
      bounds(24, 24, 160, 110),
      {
        children: [
          view.element('id-rv-application-interface', 'id-application-interface', bounds(20, 40)),
        ],
      },
    ),
    view.element('id-rv-business-collaboration', 'id-business-collaboration', at(1, 0)),
    view.element('id-rv-business-role', 'id-business-role', at(2, 0)),
    view.element('id-rv-business-actor', 'id-business-actor', at(3, 0)),
    view.element('id-rv-artifact', 'id-artifact', at(0, 2)),
    view.element('id-rv-application-service', 'id-application-service', at(1, 2)),
    view.element('id-rv-business-process', 'id-business-process', at(2, 2)),
    view.element('id-rv-business-object', 'id-business-object', at(3, 2)),
    view.element('id-rv-driver', 'id-driver', at(0, 3)),
    view.element('id-rv-goal', 'id-goal', at(1, 3)),
    view.element('id-rv-requirement', 'id-requirement', at(2, 3)),
    view.element('id-rv-stakeholder', 'id-stakeholder', at(3, 3)),
    view.element('id-rv-business-event', 'id-business-event', at(0, 4)),
    view.element('id-rv-junction', 'id-junction', bounds(240, 486, 15, 15)),
    view.element('id-rv-junction-or', 'id-junction-or', bounds(420, 486, 15, 15)),
    view.element('id-rv-business-function', 'id-business-function', at(3, 4)),
    view.element('id-rv-business-interaction', 'id-business-interaction', at(3, 5)),
    view.element('id-rv-business-role-insurant', 'id-business-role-insurant', at(2, 1)),
    view.element('id-rv-grouping', 'id-grouping', bounds(744, 24, 200, 120)),
  ];
  view.connect('id-rc-composition', relationship('composition'));
  view.connect('id-rc-aggregation', relationship('aggregation'));
  view.connect('id-rc-assignment', relationship('assignment'));
  view.connect('id-rc-realization', relationship('realization'), {
    bendpoints: [
      createObject('DiagramModelBendpoint', { startX: -60, startY: -40, endX: -60, endY: 180 }),
    ],
  });
  view.connect('id-rc-serving', relationship('serving'));
  view.connect('id-rc-access-write', relationship('access-write'));
  view.connect('id-rc-access-read', relationship('access-read'), {
    bendpoints: [
      createObject('DiagramModelBendpoint', { startX: 40, startY: -30, endX: -40, endY: -30 }),
    ],
  });
  view.connect('id-rc-access-unspecified', relationship('access-unspecified'), {
    bendpoints: [
      createObject('DiagramModelBendpoint', { startX: 40, startY: 30, endX: -40, endY: 30 }),
    ],
  });
  view.connect('id-rc-access-read-write', relationship('access-read-write'), {
    bendpoints: [
      createObject('DiagramModelBendpoint', { startX: 30, startY: 60, endX: -50, endY: 60 }),
      createObject('DiagramModelBendpoint', { startX: 50, startY: 60, endX: -30, endY: 60 }),
    ],
  });
  view.connect('id-rc-influence', relationship('influence'));
  view.connect('id-rc-influence-plain', relationship('influence-plain'));
  view.connect('id-rc-specialization', relationship('specialization'));
  view.connect('id-rc-association-directed', relationship('association-directed'));
  view.connect('id-rc-association', relationship('association'));
  view.connect('id-rc-triggering', relationship('triggering'));
  view.connect('id-rc-flow', relationship('flow'));
  view.connect('id-rc-and-in', relationship('and-in'));
  view.connect('id-rc-and-out-1', relationship('and-out-1'));
  view.connect('id-rc-and-out-2', relationship('and-out-2'));
  view.connect('id-rc-or-in', relationship('or-in'));
  view.connect('id-rc-or-out-1', relationship('or-out-1'));
  view.connect('id-rc-or-out-2', relationship('or-out-2'));
  // Connections to connections.
  view.connect('id-rc-grouping-aggregates', relationship('grouping-aggregates'));
  view.connect('id-rc-object-on-flow', relationship('object-on-flow'));
  return createObject('ArchimateDiagramModel', {
    id: 'id-view-relationships',
    name: 'Relationships',
    documentation:
      'Every relationship type, access types, junctions, relationships to relationships, bendpoints, and nesting.',
    properties: [property('Purpose', 'Relationships')],
    children: children.map((child) => view.finish(child)),
  });
}

function appearanceView(): AnyDiagramModel {
  const view = new ViewBuilder();
  const at = (column: number, row: number, width = 140, height = 70) =>
    bounds(24 + column * 170, 24 + row * 100, width, height);
  const children: AnyDiagramModelObject[] = [
    view.element('id-av-colours', 'id-business-actor', at(0, 0), {
      fillColor: '#ffe4b5',
      lineColor: '#8b4513',
      fontColor: '#00008b',
      font: '1|Arial|11.0|1|',
      lineWidth: 3,
      textAlignment: 1,
      textPosition: 2,
      features: [feature('deriveElementLineColor', 'false'), feature('lineStyle', '1')],
    }),
    view.element('id-av-alpha', 'id-business-role', at(1, 0), {
      alpha: 120,
      features: [feature('lineAlpha', '60'), feature('gradient', '0')],
    }),
    view.element('id-av-gradient', 'id-business-collaboration', at(2, 0), {
      fillColor: '#add8e6',
      features: [feature('gradient', '3'), feature('lineStyle', '2')],
    }),
    view.element('id-av-icon', 'id-business-interface', at(3, 0), {
      features: [feature('iconVisible', '1'), feature('iconColor', '#ff0000')],
    }),
    view.element('id-av-no-icon', 'id-business-process', at(4, 0), {
      textAlignment: 4,
      textPosition: 1,
      features: [feature('iconVisible', '2'), feature('lineStyle', '3')],
    }),
    view.element('id-av-label', 'id-business-object', at(0, 1), {
      features: [feature('labelExpression', '${name}\n(${type})\n${property:Category}')],
    }),
    view.element('id-av-specialization', 'id-business-actor-customer', at(1, 1, 140, 90), {
      imagePosition: 4,
      features: [feature('labelExpression', '${name}: ${specialization}')],
    }),
    view.element('id-av-specialization-fill', 'id-application-component-orders', at(2, 1), {
      imagePosition: 9,
    }),
    view.element('id-av-custom-image', 'id-node-web-server', at(3, 1), {
      imagePath: IMAGES.marker.path,
      imagePosition: 0,
      features: [feature('imageSource', '1')],
    }),
    view.element('id-av-junction', 'id-junction', bounds(740, 160, 15, 15), {
      features: [feature('hideJunctionArrows', 'true')],
    }),
    view.element('id-av-target', 'id-business-function', at(4, 1)),
    createObject('DiagramModelGroup', {
      id: 'id-av-group-tabbed',
      name: 'Tabbed group',
      documentation: 'A group with the default tabbed border.',
      properties: [property('Kind', 'group')],
      bounds: at(0, 2, 300, 120),
      children: [view.element('id-av-in-group', 'id-business-service', bounds(20, 36))],
    }),
    createObject('DiagramModelGroup', {
      id: 'id-av-group-rectangle',
      name: 'Rectangle group',
      borderType: 1,
      fillColor: '#f0fff0',
      textAlignment: 4,
      bounds: at(2, 2, 300, 120),
    }),
    createObject('DiagramModelNote', {
      id: 'id-av-note-dogear',
      content: `Note with a dog ear.\n${DOCUMENTATION}`,
      bounds: at(0, 4, 200, 100),
    }),
    createObject('DiagramModelNote', {
      id: 'id-av-note-rectangle',
      content: 'Note with a rectangle border, right aligned, text at the bottom.',
      borderType: 1,
      textAlignment: 4,
      textPosition: 2,
      bounds: at(1, 4, 160, 100),
    }),
    createObject('DiagramModelNote', {
      id: 'id-av-note-none',
      content: 'Note without a border.',
      borderType: 2,
      bounds: at(2, 4, 160, 60),
    }),
    createObject('DiagramModelNote', {
      id: 'id-av-legend',
      bounds: at(3, 4, 210, 320),
      features: [feature('legend', 'display=15,rows=15,offset=0,color=1,sort=1')],
    }),
    createObject('DiagramModelReference', {
      id: 'id-av-reference',
      referencedModel: 'id-view-relationships',
      fillColor: '#dcdcdc',
      bounds: at(4, 2, 140, 60),
    }),
    createObject('DiagramModelImage', {
      id: 'id-av-image',
      imagePath: IMAGES.picture.path,
      borderColor: '#000000',
      bounds: at(4, 3, -1, -1),
    }),
  ];
  // Connection appearance.
  view.line('id-av-line-note', 'id-av-note-dogear', 'id-av-colours', {
    lineColor: '#808080',
    type: 2 | 1,
  });
  view.line('id-av-line-dotted', 'id-av-note-rectangle', 'id-av-alpha', { type: 4 | 16 | 32 });
  return createObject('ArchimateDiagramModel', {
    id: 'id-view-appearance',
    name: 'Appearance',
    documentation:
      'Fill, line, font, alignment, gradient, opacity, icons, images, label expressions, groups, notes, a legend, a view reference, and an image.',
    connectionRouterType: 0,
    children: children.map((child) => view.finish(child)),
  });
}

function connectionAppearanceView(concepts: Concepts): AnyDiagramModel {
  const view = new ViewBuilder();
  const relationship = (id: string) => relationshipOf(concepts, id);
  const children = [
    view.element('id-cv-orders', 'id-application-component-orders', bounds(24, 24, 160, 70)),
    view.element('id-cv-function', 'id-application-function', bounds(400, 24)),
    view.element('id-cv-service', 'id-application-service', bounds(400, 200)),
    view.element('id-cv-data', 'id-data-object', bounds(24, 200)),
    view.element('id-cv-component', 'id-application-component', bounds(24, 380)),
  ];
  view.connect('id-cv-assignment', relationship('orders-function'), {
    lineWidth: 3,
    lineColor: '#0000ff',
    fontColor: '#ff0000',
    font: '1|Arial|9.0|2|',
    textPosition: 0,
    features: [
      feature('textRelativePosition', '1'),
      feature('labelExpression', '${name} (${type})'),
    ],
  });
  view.connect('id-cv-realization', relationship('function-service'), {
    textPosition: 2,
    features: [feature('nameVisible', 'false')],
  });
  view.connect('id-cv-access', relationship('orders-data'), {
    textAlignment: 1,
    bendpoints: [createObject('DiagramModelBendpoint', { startX: -60, endX: 0, endY: -60 })],
  });
  view.connect('id-cv-serving', relationship('serving-components'), {
    features: [feature('lineAlpha', '128')],
  });
  return createObject('ArchimateDiagramModel', {
    id: 'id-view-connections',
    name: 'Connection appearance',
    children: children.map((child) => view.finish(child)),
  });
}

function manhattanView(concepts: Concepts): AnyDiagramModel {
  const view = new ViewBuilder();
  const relationship = (id: string) => relationshipOf(concepts, id);
  const children = [
    view.element('id-mv-server', 'id-node-web-server', bounds(24, 24, 160, 80)),
    view.element('id-mv-software', 'id-system-software', bounds(300, 160)),
    view.element('id-mv-device', 'id-device', bounds(24, 260)),
    view.element('id-mv-network', 'id-communication-network', bounds(300, 360)),
  ];
  view.connect('id-mv-composition', relationship('server-software'));
  view.connect('id-mv-serving', relationship('device-network'));
  return createObject('ArchimateDiagramModel', {
    id: 'id-view-manhattan',
    name: 'Manhattan routing',
    viewpoint: 'technology',
    connectionRouterType: 2,
    children: children.map((child) => view.finish(child)),
  });
}

function viewpointView(concepts: Concepts): AnyDiagramModel {
  const view = new ViewBuilder();
  const relationship = (id: string) => relationshipOf(concepts, id);
  const children = [
    view.element('id-pv-orders', 'id-application-component-orders', bounds(24, 24, 160, 70)),
    view.element('id-pv-component', 'id-application-component', bounds(320, 24)),
    view.element('id-pv-customer', 'id-business-actor-customer', bounds(24, 200, 160, 70)),
    view.element('id-pv-insurant', 'id-business-role-insurant', bounds(320, 200)),
  ];
  view.connect('id-pv-serving', relationship('serving-components'));
  view.connect('id-pv-assignment', relationship('customer-role'));
  return createObject('ArchimateDiagramModel', {
    id: 'id-view-viewpoint',
    name: 'Viewpoint: Application Cooperation',
    viewpoint: 'application_cooperation',
    children: children.map((child) => view.finish(child)),
  });
}

function sketchView(): AnyDiagramModel {
  const view = new ViewBuilder();
  const children: AnyDiagramModelObject[] = [
    createObject('SketchModelActor', {
      id: 'id-sv-actor',
      name: 'Visitor',
      bounds: bounds(24, 24, 75, 100),
    }),
    createObject('SketchModelSticky', {
      id: 'id-sv-sticky',
      name: 'Idea',
      content: 'A sticky with content\nand two lines.',
      fillColor: '#ffff80',
      bounds: bounds(200, 24, 260, 160),
      children: [
        createObject('SketchModelSticky', {
          id: 'id-sv-inner',
          name: 'Detail',
          fillColor: '#80ffff',
          bounds: bounds(20, 70, 135, 70),
        }),
      ],
    }),
    createObject('DiagramModelGroup', {
      id: 'id-sv-group',
      name: 'Group in a sketch',
      bounds: bounds(24, 220, 300, 140),
      children: [
        createObject('SketchModelActor', {
          id: 'id-sv-actor-2',
          name: 'Agent',
          bounds: bounds(20, 30, 75, 100),
        }),
      ],
    }),
  ];
  view.line('id-sv-line', 'id-sv-actor', 'id-sv-sticky', { type: 1, name: 'suggests' });
  view.line('id-sv-line-2', 'id-sv-actor-2', 'id-sv-inner', {
    type: 2 | 64,
    bendpoints: [
      createObject('DiagramModelBendpoint', { startX: 0, startY: -120, endX: -120, endY: 60 }),
    ],
  });
  return createObject('SketchModel', {
    id: 'id-view-sketch',
    name: 'Sketch',
    background: 0,
    children: children.map((child) => view.finish(child)),
  });
}

// ---------------------------------------------------------------------------------------------
// The model

export interface KitchenSink {
  readonly model: ArchimateModel;
  readonly images: ReadonlyMap<string, Uint8Array>;
}

export function buildKitchenSink(): KitchenSink {
  const concepts = buildConcepts();
  const views: AnyDiagramModel[] = [
    ...elementViews(),
    relationshipsView(concepts),
    appearanceView(),
    connectionAppearanceView(concepts),
    manhattanView(concepts),
    viewpointView(concepts),
    sketchView(),
  ];
  const base = createModel('WebArchi kitchen sink', {
    newId: (() => {
      let next = 0;
      return () => `id-folder-${String(++next)}`;
    })(),
  });
  const folders: Folder[] = base.folders.map((folder) => {
    const id = `id-folder-${folder.type}`;
    const contents = [...concepts.elements.values(), ...concepts.relationships.values()].filter(
      (concept) => defaultFolderType(concept.eClass) === folder.type,
    );
    if (folder.type === 'business') {
      const [selected, rest] = partition(contents, (concept) => concept.id.includes('-role'));
      return {
        ...folder,
        id,
        documentation: 'The business layer.',
        folders: [
          createObject('Folder', {
            id: 'id-folder-business-roles',
            name: 'Roles',
            documentation: 'A user folder in the Business folder.',
            properties: [property('Owner', 'Kitchen sink')],
            elements: selected,
          }),
        ],
        elements: rest,
      };
    }
    if (folder.type === 'relations') {
      const [junctions, rest] = partition(contents, (concept) => /-(and|or)-/.test(concept.id));
      return {
        ...folder,
        id,
        folders: [
          createObject('Folder', {
            id: 'id-folder-junction-relations',
            name: 'Junction relations',
            elements: junctions,
          }),
        ],
        elements: rest,
      };
    }
    if (folder.type === 'diagrams') {
      const [elementOverviews, rest] = partition(views, (view) =>
        view.name.startsWith('Elements:'),
      );
      return {
        ...folder,
        id,
        folders: [
          createObject('Folder', {
            id: 'id-folder-element-views',
            name: 'Element views',
            elements: elementOverviews,
          }),
        ],
        elements: rest,
      };
    }
    return { ...folder, id, elements: contents };
  });
  const model = addDefaultFolders(
    createObject('ArchimateModel', {
      id: 'id-kitchen-sink',
      name: 'WebArchi kitchen sink',
      version: '5.0.0',
      purpose: `A model with everything that Archi can store, for WebArchi's tests.\n${DOCUMENTATION}`,
      folders,
      profiles: PROFILES,
      properties: [property('Fixture', 'kitchen sink'), property('Empty value', '')],
      features: [feature('modelFeature', 'value')],
      metadata: createObject('Metadata', { entries: [property('generator', 'WebArchi')] }),
    }),
  );
  return {
    model,
    images: new Map(Object.values(IMAGES).map((image) => [image.path, image.bytes])),
  };
}

function partition<T>(items: readonly T[], test: (item: T) => boolean): [T[], T[]] {
  return [items.filter(test), items.filter((item) => !test(item))];
}
