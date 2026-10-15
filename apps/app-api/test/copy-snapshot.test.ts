// The copy and paste rules of `core` on the models of Archi's CopySnapshotTests
// (archi-master/tests/com.archimatetool.editor.tests/src/com/archimatetool/editor/diagram/
// actions/): the Layered View of Archisurance (loadTestModel1) and the view of
// testCopySnapshot.archimate (loadTestModel2), read as the app-api reads imported models. The paste
// operation that applies them comes in workset 3 of iteration 14.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  canPaste,
  copySnapshot,
  indexModel,
  pasteMakesCopies,
  pastePlan,
  type AnyArchimateConcept,
  type AnyDiagramModel,
  type PasteOptions,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

type Fields = Record<string, unknown>;

const TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const ARCHISURANCE = new URL(
  'com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  TESTS,
);
const COPY_SNAPSHOT = new URL(
  'com.archimatetool.editor.tests/testdata/models/testCopySnapshot.archimate',
  TESTS,
);

function load(file: URL, viewId: string) {
  const { model } = loadArchimateFile(new Uint8Array(readFileSync(file)));
  const index = indexModel(model);
  const view = index.byId.get(viewId) as unknown as AnyDiagramModel;
  const concept = (id: string) => index.byId.get(id) as AnyArchimateConcept | undefined;
  return { index, view, concept };
}

/** Every component of a view (getAllDiagramComponents: eAllContents). */
function allComponents(container: Fields): Fields[] {
  const result: Fields[] = [];
  const visit = (item: Fields) => {
    result.push(item);
    for (const nested of (item.sourceConnections as Fields[] | undefined) ?? []) {
      visit(nested);
    }
    for (const child of (item.children as Fields[] | undefined) ?? []) {
      visit(child);
    }
  };
  for (const child of (container.children as Fields[] | undefined) ?? []) {
    visit(child);
  }
  return result;
}
const isConnection = (item: Fields) => String(item.eClass).endsWith('Connection');
const countOf = (items: readonly Fields[]) => ({
  objects: items.filter((item) => !isConnection(item)).length,
  connections: items.filter(isConnection).length,
});

function counter(): () => string {
  let next = 0;
  return () => `pasted-${++next}`;
}

const target = { viewClass: 'ArchimateDiagramModel', hasView: () => true };
const options = (overrides: Partial<PasteOptions>): PasteOptions => ({
  ...target,
  copies: false,
  sameModel: true,
  offset: { x: 10, y: 10 },
  newId: counter(),
  ...overrides,
});

function pasted(plan: ReturnType<typeof pastePlan>): Fields[] {
  return [
    ...allComponents({ children: plan.objects }),
    ...(plan.connections as unknown as Fields[]),
  ];
}

describe("the copy snapshot on Archi's test models (CopySnapshotTests)", () => {
  it('testCanPasteToDiagram: the top-level objects of the Layered View', () => {
    const { view, concept } = load(ARCHISURANCE, '4056');
    const children = (view as unknown as Fields).children as Fields[];

    expect(canPaste(copySnapshot(view, [], concept), target)).toBe(false);
    const snapshot = copySnapshot(
      view,
      children.map((child) => String(child.id)),
      concept,
    );
    expect(canPaste(snapshot, target)).toBe(true);
    expect(canPaste(snapshot, { ...target, viewClass: 'SketchModel' })).toBe(false);
  });

  it('testGetPasteCommand: every component of the Layered View into a new view', () => {
    const { view, concept } = load(ARCHISURANCE, '4056');
    const all = allComponents(view as unknown as Fields);
    const snapshot = copySnapshot(
      view,
      all.map((item) => String(item.id)),
      concept,
    );
    const plan = pastePlan(snapshot, options({}));

    expect(countOf(all)).toEqual({ objects: 37, connections: 28 });
    expect(countOf(pasted(plan))).toEqual(countOf(all));
  });

  it('testDiagramCopyContainsAllConnectionsAndObjects: testCopySnapshot.archimate', () => {
    const { view, concept } = load(COPY_SNAPSHOT, 'fc8a98df');
    const all = allComponents(view as unknown as Fields);
    const snapshot = copySnapshot(
      view,
      all.map((item) => String(item.id)),
      concept,
    );

    expect(countOf(all)).toEqual({ objects: 8, connections: 11 });
    expect(countOf(pasted(pastePlan(snapshot, options({}))))).toEqual(countOf(all));
  });

  for (const [where, sameModel, inTargetView] of [
    ['the same view', true, true],
    ['a new view', true, false],
    ['a new model', false, false],
  ] as const) {
    it(`testCopiedObjectsHaveIdentifiersAndParents: pasted into ${where}`, () => {
      const { index, view, concept } = load(ARCHISURANCE, '4056');
      const all = allComponents(view as unknown as Fields);
      const snapshot = copySnapshot(
        view,
        all.map((item) => String(item.id)),
        concept,
      );
      const copies = pasteMakesCopies({
        sameModel,
        conceptMissing: false,
        conceptInTargetView: inTargetView,
      });
      const plan = pastePlan(snapshot, options({ copies, sameModel }));
      const copied = new Set(plan.concepts.map((item) => item.id));

      expect(copies).toBe(where !== 'a new view');
      for (const component of pasted(plan)) {
        expect(typeof component.id).toBe('string');
        expect(index.byId.has(String(component.id))).toBe(false);
        const shown = component.archimateElement ?? component.archimateRelationship;
        if (String(component.eClass).startsWith('DiagramModelArchimate')) {
          // A copy is in the paste's concepts; a reference is in the model.
          expect(copies ? copied.has(String(shown)) : index.byId.has(String(shown))).toBe(true);
        }
      }
    });
  }
});
