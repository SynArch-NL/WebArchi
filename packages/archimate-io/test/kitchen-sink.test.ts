// The kitchen sink model (decision R): it holds what it promises, passes the model checker and
// the relationship rules, and survives the round trip.

import {
  ELEMENT_CATEGORIES,
  RELATIONSHIP_TYPES,
  checkModel,
  compareModels,
  conceptRef,
  mapModel,
  indexModel,
  isValidRelationship,
  relationshipGraphOf,
  visitModel,
  type ModelObject,
  type RelationshipType,
} from '@webarchi/core';
import { readFileSync } from 'node:fs';

import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  imagePathsOf,
  loadArchimateFile,
  serializeArchimateXml,
  writeArchimateFile,
} from '../src/index.ts';
import { buildKitchenSink } from './fixtures/kitchen-sink/kitchen-sink.ts';

const { model, images } = buildKitchenSink();
const index = indexModel(model);
const objects: ModelObject[] = [];
visitModel(model, (object) => objects.push(object));
const values = (object: ModelObject) => object as unknown as Readonly<Record<string, unknown>>;

describe('the kitchen sink model', () => {
  it('passes the model checker and the relationship rules', () => {
    expect(checkModel(model)).toEqual([]);
    const graph = relationshipGraphOf(index);
    for (const object of index.byId.values()) {
      if (!RELATIONSHIP_TYPES.includes(object.eClass as RelationshipType)) {
        continue;
      }
      const { source, target } = values(object) as { source: string; target: string };
      const sourceRef = conceptRef(index, source);
      const targetRef = conceptRef(index, target);
      expect(
        sourceRef &&
          targetRef &&
          isValidRelationship(graph, sourceRef, targetRef, object.eClass as RelationshipType),
        String(values(object).id),
      ).toBe(true);
    }
  });

  it('shows every element type with both figures, and every relationship type', () => {
    const figures = new Map<string, Set<number>>();
    for (const object of objects) {
      if (object.eClass === 'DiagramModelArchimateObject') {
        const element = index.byId.get(object.archimateElement ?? '');
        const shown = figures.get(element?.eClass ?? '') ?? new Set<number>();
        shown.add(object.type);
        figures.set(element?.eClass ?? '', shown);
      }
    }
    for (const type of ELEMENT_CATEGORIES.flatMap((category) => category.elementTypes)) {
      expect([...(figures.get(type) ?? [])].sort(), type).toEqual(
        type === 'Junction' ? [0] : [0, 1],
      );
    }
    const relationshipTypes = new Set(
      [...index.byId.values()]
        .map((object) => object.eClass)
        .filter((eClass) => eClass.endsWith('Relationship')),
    );
    expect([...relationshipTypes].sort()).toEqual([...RELATIONSHIP_TYPES].sort());
  });

  it('holds every kind of view, diagram object, and connection', () => {
    const classes = new Set<string>(objects.map((object) => object.eClass));
    for (const eClass of [
      'ArchimateDiagramModel',
      'SketchModel',
      'DiagramModelArchimateObject',
      'DiagramModelArchimateConnection',
      'DiagramModelConnection',
      'DiagramModelGroup',
      'DiagramModelNote',
      'DiagramModelReference',
      'DiagramModelImage',
      'SketchModelSticky',
      'SketchModelActor',
      'DiagramModelBendpoint',
      'Profile',
      'Metadata',
      'Junction',
    ]) {
      expect(classes.has(eClass), eClass).toBe(true);
    }
    // A connection whose target is another connection.
    expect(
      objects.some(
        (object) =>
          object.eClass === 'DiagramModelArchimateConnection' &&
          index.byId.get(object.target ?? '')?.eClass === 'DiagramModelArchimateConnection',
      ),
    ).toBe(true);
    // Manhattan routing and viewpoints.
    expect(objects.some((object) => values(object).connectionRouterType === 2)).toBe(true);
    expect(
      objects.some(
        (object) => object.eClass === 'ArchimateDiagramModel' && object.viewpoint !== '',
      ),
    ).toBe(true);
  });

  it('uses the features of Archi 5', () => {
    const names = new Set(
      objects.flatMap((object) =>
        ((values(object).features ?? []) as readonly { name: string }[]).map((item) => item.name),
      ),
    );
    for (const name of [
      'labelExpression',
      'legend',
      'lineAlpha',
      'lineStyle',
      'gradient',
      'iconVisible',
      'iconColor',
      'deriveElementLineColor',
      'imageSource',
      'hideJunctionArrows',
      'nameVisible',
      'textRelativePosition',
    ]) {
      expect(names.has(name), name).toBe(true);
    }
    // Every image is used: profile images, a custom image, and an image object.
    expect(imagePathsOf(model).sort()).toEqual([...images.keys()].sort());
  });

  it('survives writing and opening', () => {
    const loaded = loadArchimateFile(writeArchimateFile(model, images));
    expect(loaded.warnings).toEqual([]);
    expect(loaded.modelCheck).toEqual([]);
    expect(loaded.compatibilityHandlers).toEqual([]);
    expect(compareModels(model, loaded.model)).toEqual([]);
    expect([...loaded.images.keys()].sort()).toEqual([...images.keys()].sort());
  });
});

/** The entries of a fixture archive in the kitchen sink folder. */
function fixtureEntries(name: string): Record<string, Uint8Array> {
  return unzipSync(
    new Uint8Array(readFileSync(new URL(`fixtures/kitchen-sink/${name}`, import.meta.url))),
  );
}

describe('the kitchen sink fixture saved by Archi 5.5 desktop', () => {
  const saved = fixtureEntries('kitchen-sink.saved.archimate');

  it("is what WebArchi writes, apart from Archi's CRLF line ends", () => {
    const xml = strFromU8(saved['model.xml'] ?? new Uint8Array(0)).replace(/\r\n/g, '\n');
    expect(serializeArchimateXml(model)).toBe(xml);
    for (const [path, bytes] of images) {
      expect(Buffer.compare(saved[path] ?? new Uint8Array(0), bytes), path).toBe(0);
    }
    expect(Object.keys(saved).sort()).toEqual(['model.xml', ...images.keys()].sort());
  });

  it('opens as the model that the builder makes', () => {
    const loaded = loadArchimateFile(
      new Uint8Array(
        readFileSync(
          new URL('fixtures/kitchen-sink/kitchen-sink.saved.archimate', import.meta.url),
        ),
      ),
    );
    expect(loaded.warnings).toEqual([]);
    expect(loaded.modelCheck).toEqual([]);
    expect(compareModels(model, loaded.model)).toEqual([]);
  });

  it('was made from the file that the builder writes', () => {
    const written = fixtureEntries('kitchen-sink.archimate');
    const current = unzipSync(writeArchimateFile(model, images));
    expect(Object.keys(current)).toEqual(Object.keys(written));
    for (const [path, bytes] of Object.entries(current)) {
      expect(Buffer.compare(written[path] ?? new Uint8Array(0), bytes), path).toBe(0);
    }
  });
});

describe('names of ArchiMate diagram objects and connections', () => {
  it('are not written or compared, as Archi takes them from the concept', () => {
    const named = mapModel(model, (object) =>
      object.eClass === 'DiagramModelArchimateConnection' ||
      object.eClass === 'DiagramModelArchimateObject'
        ? { ...object, name: 'Ignored' }
        : object,
    ) as typeof model;
    expect(compareModels(model, named)).toEqual([]);
    const loaded = loadArchimateFile(writeArchimateFile(named, images));
    expect(compareModels(model, loaded.model)).toEqual([]);
    expect(
      [...indexModel(loaded.model).byId.values()].some(
        (object) => (object as { name?: unknown }).name === 'Ignored',
      ),
    ).toBe(false);
  });
});
