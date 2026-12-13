// The connection prefixes of a view's labels (`$serving:source{name}` and the others) find the
// relationships of a concept through an index made once per read, not by a search of every
// relationship of the read for each prefix of each label (issue #501). The read of a view with
// 5,000 figures, 5,000 relationships, and the prefixes in each label took 5.9 s, outside the work
// that its labels count.
//
// The relationships that a read looks at are counted where they are: the reader's index of the
// read's relationships (`relationshipEnds`, wrapped here), and the renderer's lookups in it
// (`LabelWork.relationships`, through `renderLabel`, wrapped here).

import {
  createModel,
  createObject,
  indexModel,
  labelContext,
  renderLabel,
  type ArchimateModel,
  type LabelWork,
  type ModelObject,
} from '@webarchi/core';
import type * as Core from '@webarchi/core';
import { modelToTriples } from '@webarchi/model-rdf';
import { memoryHealthyData } from '@webarchi/healthydata-client/testing';
import { describe, expect, it, vi } from 'vitest';

import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { markdownText } from '../src/models/markdown-text.ts';
import { createModelReader } from '../src/models/reader.ts';

const counts: { indexes: number; indexed: number; work: LabelWork } = vi.hoisted(() => ({
  indexes: 0,
  indexed: 0,
  work: { characters: 0, properties: 0, relationships: 0 },
}));

vi.mock('@webarchi/core', async (importOriginal) => {
  const core = await importOriginal<typeof Core>();
  return {
    ...core,
    relationshipEnds: (relationships: Iterable<ModelObject>) => {
      counts.indexes += 1;
      return core.relationshipEnds(
        (function* () {
          for (const relationship of relationships) {
            counts.indexed += 1;
            yield relationship;
          }
        })(),
      );
    },
    renderLabel: (
      ...[object, context, defaultText, options]: Parameters<typeof core.renderLabel>
    ) => core.renderLabel(object, context, defaultText, { ...options, work: counts.work }),
  };
});

const BASE_IRI = 'https://synarch.nl/id/';
const KINDS = [
  'connection',
  'composition',
  'aggregation',
  'assignment',
  'realization',
  'serving',
  'access',
  'influence',
  'triggering',
  'flow',
  'specialization',
  'association',
];
/** Every connection prefix, at both ends. */
const EXPRESSION = KINDS.flatMap((kind) => [`$${kind}:source{name}`, `$${kind}:target{name}`]).join(
  '|',
);
const TYPES = ['ServingRelationship', 'FlowRelationship', 'TriggeringRelationship'] as const;

/** A chain of `count` concepts, each related to the next, each shown once with every prefix. */
function chain(count: number): ArchimateModel {
  let next = 0;
  const base = createModel('Prefixes', { newId: () => `id-${String(++next)}` });
  const concepts = Array.from({ length: count }, (_, at) =>
    createObject('ApplicationComponent', { id: `c${at}`, name: `C${at}` }),
  );
  const relationships = Array.from({ length: count }, (_, at) =>
    createObject(TYPES[at % TYPES.length] ?? 'FlowRelationship', {
      id: `r${String(at).padStart(5, '0')}`,
      source: `c${at}`,
      target: `c${(at + 1) % count}`,
    }),
  );
  const view = createObject('ArchimateDiagramModel', {
    id: 'view',
    name: 'View',
    children: concepts.map((_, at) =>
      createObject('DiagramModelArchimateObject', {
        id: `f${at}`,
        archimateElement: `c${at}`,
        features: [createObject('Feature', { name: 'labelExpression', value: EXPRESSION })],
      }),
    ),
  });
  return {
    ...base,
    folders: base.folders.map((folder) =>
      folder.type === 'application'
        ? { ...folder, elements: concepts }
        : folder.type === 'relations'
          ? { ...folder, elements: relationships }
          : folder.type === 'diagrams'
            ? { ...folder, elements: [view] }
            : folder,
    ),
  };
}

describe('the connection prefixes of a read (#501)', () => {
  it('look at each relationship of the read a bounded number of times, whatever its labels', async () => {
    const count = 300;
    const model = chain(count);
    const healthyData = memoryHealthyData(
      modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }),
    );
    const reader = createModelReader({
      client: createHealthyDataClient({
        baseUrl: new URL('http://healthydata.test'),
        timeoutMs: 1000,
        fetch: healthyData.fetch,
      }),
      baseIri: BASE_IRI,
    });
    counts.indexes = 0;
    counts.indexed = 0;
    const work: LabelWork = { characters: 0, properties: 0, relationships: 0 };
    counts.work = work;
    const { labels } = await reader.view('m1', 'view');
    const lookedAt = work.relationships;

    // The labels are those of the model in memory.
    const index = indexModel(model);
    const context = labelContext(index);
    const expected = Object.fromEntries(
      Array.from({ length: count }, (_, at) => {
        const figure = index.byId.get(`f${at}`);
        if (figure === undefined) {
          throw new Error(`No figure f${at}`);
        }
        return [`f${at}`, renderLabel(figure, context, '', { documentationText: markdownText })];
      }),
    );
    expect(labels).toEqual(expected);
    expect(labels.f1).toBe('||||||||||C0|||||||||C2||||');

    // The read indexes the relationships of its concepts once, each once. A search over every
    // relationship for each prefix of each label made no index and looked at 24 × 300 × 300 of them.
    expect(counts.indexes).toBe(1);
    expect(counts.indexed).toBe(count);
    // The renderer looks at each concept's relationships once per end, and at most at their
    // classes for each prefix of each label: linear in the relationships and the labels.
    expect(lookedAt).toBeGreaterThan(0);
    expect(lookedAt).toBeLessThanOrEqual(2 * count + KINDS.length * 2 * count);
  });
});
