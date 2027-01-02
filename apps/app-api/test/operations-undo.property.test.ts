// The undo of operations as a property (ADR-0014; issue #325): any sequence of operations, undone
// by their inverses in reverse order, leaves the stored model as it was, and each inverse gives
// every object the version from before its operation (issue #645). The sequences are drawn from the
// operations of the model tree and of the views, over a small model (`rules-model.ts`), so that
// many sequences run within seconds. The model holds a junction that breaks a relationship rule, as
// an imported model can, and the inverse of turning its relationship round puts back what was
// stored (issue #386).
//
// The features of an object are compared by their names, as the order of their list is the one
// thing that an inverse does not put back: a value at its default has no feature, and comes back at
// the end of the list, as in Archi.
//
// An operation that a rule refuses (an object that an earlier one deleted, a place that is taken)
// changes nothing and is no part of the sequence. A run in which everything is refused shows
// nothing, so the test counts what was accepted per operation type: every type that the
// sequences draw must have been accepted, and most operations must have been.

import {
  DEFAULT_APPEARANCE_DEFAULTS,
  DEFAULT_ARM_SETTINGS,
  RDF_TERMS,
  createObject,
  visitModel,
  type ArchimateModel,
  type Feature,
} from '@webarchi/core';
import { ownerOfFeature } from '@webarchi/model-rdf';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationResult,
  SingleOperation,
  ObjectTarget,
} from '../src/models/operations-contract.ts';
import type { MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { predicateOf } from '../src/models/mapping.ts';
import { operate, operationsApp, versionOf, versionsOfEveryObject } from './operations-app.ts';
import { rulesModel, topFolderId } from './rules-model.ts';

/** The figures in the view that show an element, which have the formats stored as features. */
const FIGURES = ['in-group-0', 'in-group-1'];

const features = (...pairs: (readonly [string, string])[]) =>
  pairs.map(([name, value]) => createObject('Feature', { name, value }));

/** The model with features in an order that no edit gives them, as an imported model can have. */
const model: ArchimateModel = {
  ...rulesModel(),
  features: features(
    ['arm.useNestedConnections', 'false'],
    ['appearance.figure.Goal', '1'],
    ['imported', 'kept'],
    ['appearance.elementLineColour', '#112233'],
  ),
};
visitModel(model, (object) => {
  const figure = object as { readonly id?: string; features?: Feature[] };
  if (FIGURES.includes(figure.id ?? '')) {
    figure.features = features(
      ['lineAlpha', '100'],
      ['labelExpression', '${name}'],
      ['gradient', '1'],
    );
  }
});

const concept = (id: string): ObjectTarget => ({ kind: 'concept', id });
const view = (id: string): ObjectTarget => ({ kind: 'view', id });
const folder = (id: string): ObjectTarget => ({ kind: 'folder', id });
const component = (id: string) => ({ kind: 'component' as const, id });

const CONCEPTS = ['actor-0', 'actor-1', 'actor-2', 'role-0', 'role-1', 'role-2', 'process'];
const ACTORS = ['actor-0', 'actor-1', 'actor-2'];
const VIEWS = ['view-0', 'view-1', 'view-2'];
const USER_FOLDERS = ['sub', 'folder-0', 'folder-1', 'folder-2'];
const BUSINESS = topFolderId('business');
const DIAGRAMS = topFolderId('diagrams');
/** The diagram objects of view-0, and those among them that are notes at its top level. */
const OBJECTS = ['group', 'in-group-0', 'in-group-1', 'in-group-2', 'note', 'hub', 'source'];
const NOTES = ['note', 'hub', 'source', 'other-source'];
const CONNECTIONS = ['line-0', 'line-1', 'line-2', 'other-line'];
const RELATIONSHIPS = ['from-junction', 'to-junction'];
/** The relationship that leaves the junction into which an object leads, against the rules. */
const AT_BROKEN_JUNCTION = 'from-junction';

const LAST_CHANGE: readonly string[] = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
];
const FEATURE_NAME = predicateOf('Feature.name');

/**
 * The stored triples of the mapping, without their IDs and the model's last change, and with each
 * feature by its name in place of its place in the list.
 */
function stateOf(healthyData: MemoryHealthyData): string[] {
  const stored = healthyData.stored();
  const features = new Map(
    stored.flatMap(({ triple: { subject, predicate, object } }) => {
      const owner = ownerOfFeature(subject);
      return owner === undefined || predicate !== FEATURE_NAME
        ? []
        : [[subject, `${owner} feature ${object.value}`] as const];
    }),
  );
  return stored
    .filter(
      ({ triple }) =>
        !LAST_CHANGE.includes(triple.predicate) &&
        !(features.has(triple.subject) && triple.predicate === RDF_TERMS.position),
    )
    .map(({ triple }) =>
      JSON.stringify([
        features.get(triple.subject) ?? triple.subject,
        triple.predicate,
        triple.object.termType,
        triple.object.value,
        triple.object.termType === 'literal' ? triple.object.datatype : null,
      ]),
    )
    .sort();
}

/** A step of a sequence: the operation it becomes, built against the current versions. */
type Step = (app: AppInstance, index: number) => Promise<Operation>;

/** The version read just before, or none for an object that an earlier operation deleted. */
const expected = (app: AppInstance, target: ObjectTarget) =>
  versionOf(app, target).catch(() => 'deleted');
const modelVersion = async (app: AppInstance) =>
  (await app.inject({ url: '/api/models/m1' })).json<{ version: string }>().version;
const profileVersion = async (app: AppInstance, id: string) =>
  (await app.inject({ url: `/api/models/m1/versions?ids=${id}` })).json<{
    items: { version: string }[];
  }>().items[0]?.version ?? 'deleted';

const text = fc.stringMatching(/^[A-Za-z0-9 ]{0,12}$/);
const key = fc.stringMatching(/^[A-Za-z]{1,8}$/);
const small = fc.integer({ min: 0, max: 400 });
const size = fc.integer({ min: 20, max: 300 });
const anyTarget = fc.oneof(
  fc.constantFrom(...CONCEPTS).map(concept),
  fc.constantFrom(...VIEWS).map(view),
  fc.constantFrom(...USER_FOLDERS).map(folder),
);
const aConcept = fc.constantFrom(...CONCEPTS).map(concept);
const anActor = fc.constantFrom(...ACTORS).map(concept);
const anObject = fc.constantFrom(...OBJECTS).map(component);
const aNote = fc.constantFrom(...NOTES).map(component);
const aConnection = fc.constantFrom(...CONNECTIONS).map(component);
const bounds = fc.record({ x: small, y: small, width: size, height: size });

/** A step whose operation needs the version of one target. */
const on = <T extends ObjectTarget, V>(
  target: fc.Arbitrary<T>,
  value: fc.Arbitrary<V>,
  build: (target: T, value: V, expected: string) => Operation,
) =>
  fc.tuple(target, value).map(
    ([at, with_]): Step =>
      async (app) =>
        build(at, with_, await expected(app, at)),
  );

// The operations of the model tree.
const rename = on(anyTarget, text, (target, name, version) => ({
  type: 'rename',
  target,
  name,
  expected: version,
}));
const setDocumentation = on(aConcept, text, (target, documentation, version) => ({
  type: 'setDocumentation',
  target,
  documentation,
  expected: version,
}));
const addProperty = on(aConcept, fc.tuple(key, text), (target, [name, value], version) => ({
  type: 'addProperty',
  target,
  key: name,
  value,
  expected: version,
}));
// The actors have one property each.
const setProperty = on(anActor, text, (target, value, version) => ({
  type: 'setProperty',
  target,
  index: 0,
  value,
  expected: version,
}));
const removeProperty = on(anActor, fc.constant(0), (target, index, version) => ({
  type: 'removeProperty',
  target,
  index,
  expected: version,
}));
const move = on(aConcept, fc.constantFrom(BUSINESS, ...USER_FOLDERS), (target, to, version) => ({
  type: 'move',
  moves: [{ target, expected: version, folder: to }],
}));
const remove = on(
  fc.oneof(anyTarget, anObject, aConnection),
  fc.constant(null),
  (target, _none, version) => ({ type: 'delete', targets: [{ target, expected: version }] }),
);
const createElement = fc
  .tuple(
    fc.constantFrom('BusinessActor', 'BusinessRole', 'BusinessEvent'),
    fc.constantFrom(BUSINESS, 'sub'),
  )
  .map(
    ([elementType, to]): Step =>
      (_app, index) =>
        Promise.resolve({
          type: 'createElement',
          folder: to,
          elementType,
          id: `created-${String(index)}`,
        }),
  );
const createFolder = fc.constantFrom(BUSINESS, 'sub', 'folder-0').map(
  (parent): Step =>
    (_app, index) =>
      Promise.resolve({ type: 'createFolder', parent, id: `created-${String(index)}` }),
);
const createView = fc.constantFrom('ArchimateDiagramModel', 'SketchModel').map(
  (viewType): Step =>
    (_app, index) =>
      Promise.resolve({
        type: 'createView',
        folder: DIAGRAMS,
        viewType,
        id: `created-${String(index)}`,
      } as Operation),
);
const createRelationship = fc.tuple(fc.constantFrom(...CONCEPTS), fc.constantFrom(...CONCEPTS)).map(
  ([source, target]): Step =>
    (_app, index) =>
      Promise.resolve({
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source,
        target,
        id: `created-${String(index)}`,
      }),
);
const duplicate = fc
  .oneof(
    fc.constantFrom(...ACTORS).map((id) => ({ kind: 'concept' as const, id })),
    fc.constantFrom(...VIEWS).map((id) => ({ kind: 'view' as const, id })),
  )
  .map(
    (target): Step =>
      (_app, index) =>
        Promise.resolve({
          type: 'duplicate',
          targets: [{ target, id: `created-${String(index)}` }],
        }),
  );
const setPurpose = text.map((purpose): Step => async (app) => ({
  type: 'setPurpose',
  purpose,
  expected: await modelVersion(app),
}));
const setViewpoint = on(
  fc.constantFrom(...VIEWS).map((id) => ({ kind: 'view' as const, id })),
  fc.constantFrom('layered', 'organization', ''),
  (target, viewpoint, version) => ({ type: 'setViewpoint', target, viewpoint, expected: version }),
);
const setJunctionType = on(
  fc.constant({ kind: 'concept' as const, id: 'junction' }),
  fc.constantFrom('and' as const, 'or' as const),
  (target, junctionType, version) => ({
    type: 'setJunctionType',
    target,
    junctionType,
    expected: version,
  }),
);
const invertRelationships = on(
  fc.constantFrom(...RELATIONSHIPS).map((id) => ({ kind: 'concept' as const, id })),
  fc.constant(null),
  (target, _none, version) => ({
    type: 'invertRelationships',
    targets: [{ target, expected: version }],
  }),
);
const createProfile = fc.constantFrom('BusinessActor', 'BusinessRole').map(
  (conceptType): Step =>
    (_app, index) =>
      Promise.resolve({
        type: 'createProfile',
        id: `created-${String(index)}`,
        name: `Created ${String(index)}`,
        conceptType,
      } as Operation),
);
const deleteProfile = fc
  .constantFrom('profile-0', 'profile-1', 'profile-2')
  .map((id): Step => async (app) => ({
    type: 'deleteProfile',
    target: { kind: 'profile', id },
    expected: await profileVersion(app, id),
  }));

// The operations of a view.
const addComponents = fc
  .tuple(
    fc.constantFrom<'note' | 'group' | 'object'>('note', 'group', 'object'),
    fc.constantFrom(view('view-0'), view('view-2'), component('group')),
    bounds,
    fc.constantFrom(...ACTORS),
  )
  .map(([kind, container, at, actor]): Step => (_app, index) => {
    const id = `created-${String(index)}`;
    const object =
      kind === 'note'
        ? { eClass: 'DiagramModelNote', id, content: 'Added', bounds: at }
        : kind === 'group'
          ? { eClass: 'DiagramModelGroup', id, name: 'Added', bounds: at }
          : { eClass: 'DiagramModelArchimateObject', id, archimateElement: actor, bounds: at };
    return Promise.resolve({
      type: 'addComponents',
      components: [{ container, object }],
    } as Operation);
  });
const setBounds = on(anObject, bounds, (target, to, version) => ({
  type: 'setBounds',
  changes: [{ target, expected: version, bounds: to }],
}));
const reparentComponents = on(
  aNote,
  fc.tuple(fc.constantFrom(view('view-0'), component('group')), bounds),
  (target, [container, to], version) =>
    ({
      type: 'reparentComponents',
      moves: [{ target, expected: version, container, bounds: to }],
    }) as Operation,
);
// A place beyond those of the model, which never has ten children in one container.
const reorderComponents = on(
  anObject,
  fc.integer({ min: 10, max: 30 }),
  (target, position, version) => ({
    type: 'reorderComponents',
    changes: [{ target, expected: version, position }],
  }),
);
const setBendpoints = on(
  aConnection,
  fc.array(fc.record({ startX: small, startY: small, endX: small, endY: small }), { maxLength: 3 }),
  (target, bendpoints, version) => ({
    type: 'setBendpoints',
    changes: [{ target, expected: version, bendpoints }],
  }),
);
const setConnectionRouter = on(
  fc.constantFrom(...VIEWS).map((id) => ({ kind: 'view' as const, id })),
  fc.constantFrom(0 as const, 2 as const),
  (target, connectionRouterType, version) => ({
    type: 'setConnectionRouter',
    target,
    connectionRouterType,
    expected: version,
  }),
);
const setContent = on(aNote, text, (target, content, version) => ({
  type: 'setContent',
  target,
  content,
  expected: version,
}));
const setFillColour = on(
  anObject,
  fc.constantFrom('#ff0000', '#00ff00', '#c0c0c0'),
  (target, fillColor, version) => ({
    type: 'setFormat',
    target,
    formats: { fillColor },
    expected: version,
  }),
);
// The formats that are stored as features, at their default (the first of each) and not.
const setFeatureFormat = on(
  fc.constantFrom(...FIGURES).map(component),
  fc.oneof(
    fc.record({ lineAlpha: fc.constantFrom(255, 100) }),
    fc.record({ iconColor: fc.constantFrom(null, '#ff0000') }),
    fc.record({ gradient: fc.constantFrom(-1, 1) }),
    fc.record({ deriveElementLineColor: fc.boolean() }),
  ),
  (target, formats, version) => ({ type: 'setFormat', target, formats, expected: version }),
);
const setFormat = fc.oneof(setFillColour, { arbitrary: setFeatureFormat, weight: 3 });
const setLabelExpression = on(
  fc.constantFrom(...FIGURES).map(component),
  fc.constantFrom('', '${name}'),
  (target, expression, version) => ({
    type: 'setLabelExpression',
    target,
    expression,
    expected: version,
  }),
);
// The values of the model that are stored as its features, each part at its default or not.
const setArmSettings = fc
  .tuple(fc.boolean(), fc.boolean(), fc.boolean())
  .map(([nested, moving, types]): Step => async (app) => ({
    type: 'setArmSettings',
    settings: {
      ...DEFAULT_ARM_SETTINGS,
      useNestedConnections: nested,
      createRelationWhenMovingElement: moving,
      newRelationsTypes: types ? [...DEFAULT_ARM_SETTINGS.newRelationsTypes] : [],
      newReverseRelationsTypes: [...DEFAULT_ARM_SETTINGS.newReverseRelationsTypes],
      hiddenRelationsTypes: [...DEFAULT_ARM_SETTINGS.hiddenRelationsTypes],
    },
    expected: await modelVersion(app),
  }));
const setAppearanceDefaults = fc
  .tuple(fc.boolean(), fc.boolean(), fc.boolean())
  .map(([fill, line, figure]): Step => async (app) => ({
    type: 'setAppearanceDefaults',
    defaults: {
      ...DEFAULT_APPEARANCE_DEFAULTS,
      fillColours: fill ? { BusinessActor: '#abcdef' } : {},
      elementLineColour: line ? '#112233' : null,
      figures: figure ? { Goal: 1 as const } : {},
    },
    expected: await modelVersion(app),
  }));
const reconnect = on(
  aConnection,
  fc.tuple(fc.constantFrom('source' as const, 'target' as const), fc.constantFrom(...NOTES)),
  (target, [end, to], version) => ({
    type: 'reconnect',
    target,
    expected: version,
    end,
    component: to,
  }),
);
const compound = fc
  .tuple(rename, setBounds, setContent)
  .map(([first, second, third]): Step => async (app, index) => ({
    type: 'compound',
    operations: [
      (await first(app, index)) as SingleOperation,
      (await second(app, index)) as SingleOperation,
      (await third(app, index)) as SingleOperation,
    ],
  }));

/** The steps, by the type of the operation each makes: the types that the test must see accepted. */
const STEPS = {
  rename,
  setDocumentation,
  addProperty,
  setProperty,
  removeProperty,
  move,
  delete: remove,
  createElement,
  createFolder,
  createView,
  createRelationship,
  duplicate,
  setPurpose,
  setViewpoint,
  setJunctionType,
  invertRelationships,
  createProfile,
  deleteProfile,
  addComponents,
  setBounds,
  reparentComponents,
  reorderComponents,
  setBendpoints,
  setConnectionRouter,
  setContent,
  setFormat,
  setLabelExpression,
  setArmSettings,
  setAppearanceDefaults,
  reconnect,
  compound,
} satisfies Partial<Record<Operation['type'], fc.Arbitrary<Step>>>;

const steps = fc.array(fc.oneof(...Object.values(STEPS)), { minLength: 1, maxLength: 8 });

/** How many sequences the test draws. */
const RUNS = 150;

describe('the operations of the model and its views, and their inverses', () => {
  it('leave the stored model as it was after any sequence and its inverses in reverse order', async () => {
    const accepted = new Map<string, number>();
    const refused = new Map<string, number>();
    const inverseTypes = new Set<string>();
    const count = (counts: Map<string, number>, type: string) =>
      counts.set(type, (counts.get(type) ?? 0) + 1);
    let unchanged = 0;
    let invertedAtBrokenJunction = 0;
    let shared: Awaited<ReturnType<typeof operationsApp>> | undefined;

    await fc.assert(
      fc.asyncProperty(steps, async (sequence) => {
        // One app serves the sequences one after another: each leaves the model as it was, which
        // is what the test shows. A sequence that fails leaves it changed, so the next one (the
        // shrinking of the failure) starts with a new app.
        const { app, healthyData } = (shared ??= await operationsApp([['m1', model]]));
        const used = shared;
        shared = undefined;
        const before = stateOf(healthyData);
        const versions = () =>
          new Map(
            [...versionsOfEveryObject(healthyData)].map(([key, { version }]) => [key, version]),
          );
        /** The inverses, the last one first, each with the versions from before its operation. */
        const inverses: (readonly [Operation, ReadonlyMap<string, string>])[] = [];
        const outcomes: (readonly [string, boolean])[] = [];
        let inverted = 0;
        for (const [index, step] of sequence.entries()) {
          const operation = await step(app, index);
          const earlier = versions();
          const response = await operate(app, operation);
          if (response.statusCode === 200) {
            const result = response.json<OperationResult>();
            inverses.unshift([result.inverse, earlier]);
            outcomes.push([operation.type, true]);
            unchanged += result.changed ? 0 : 1;
            if (
              operation.type === 'invertRelationships' &&
              operation.targets.some(({ target }) => target.id === AT_BROKEN_JUNCTION)
            ) {
              inverted += 1;
            }
          } else {
            // A refused operation changes nothing and is no part of the sequence.
            expect(response.statusCode, JSON.stringify(response.json())).toBeGreaterThanOrEqual(
              400,
            );
            expect(response.statusCode, JSON.stringify(response.json())).toBeLessThan(500);
            outcomes.push([operation.type, false]);
          }
        }
        for (const [inverse, earlier] of inverses) {
          const response = await operate(app, inverse);
          expect(
            response.statusCode,
            `${JSON.stringify(inverse)} answered ${JSON.stringify(response.json())}`,
          ).toBe(200);
          expect(versions(), `after ${JSON.stringify(inverse)}`).toEqual(earlier);
          inverseTypes.add(inverse.type);
        }
        // The triples that differ, so that a failure names them.
        const after = stateOf(healthyData);
        const earlier = new Set(before);
        const later = new Set(after);
        expect({
          added: after.filter((item) => !earlier.has(item)),
          lost: before.filter((item) => !later.has(item)),
        }).toEqual({ added: [], lost: [] });
        shared = used;
        // Counted only once the sequence holds, so that the shrinking of a failure is not counted.
        for (const [type, wasAccepted] of outcomes) {
          count(wasAccepted ? accepted : refused, type);
        }
        invertedAtBrokenJunction += inverted;
      }),
      { numRuns: RUNS },
    );

    // What the run showed: every type was accepted, and most operations were.
    const types = Object.keys(STEPS);
    expect(types).toHaveLength(31);
    expect(types.filter((type) => (accepted.get(type) ?? 0) === 0)).toEqual([]);
    const total = (counts: Map<string, number>) =>
      [...counts.values()].reduce((sum, value) => sum + value, 0);
    expect(total(accepted)).toBeGreaterThan(total(refused));
    expect(total(accepted)).toBeGreaterThan(2 * RUNS);
    // Most accepted operations changed something, so that their inverses had something to undo.
    expect(unchanged).toBeLessThan(total(accepted) / 4);
    // The relationship at the junction that breaks a rule was turned round and back.
    expect(invertedAtBrokenJunction).toBeGreaterThan(0);
    // The inverses bring the types that only an undo makes.
    expect([...inverseTypes]).toEqual(expect.arrayContaining(['restore', 'setConnectionEnds']));
    if (process.env.WEBARCHI_PROPERTY_COUNTS !== undefined) {
      console.log(
        types
          .map(
            (type) =>
              `${type} ${String(accepted.get(type) ?? 0)}/${String(refused.get(type) ?? 0)}`,
          )
          .join(', '),
        `unchanged ${String(unchanged)}`,
        [...inverseTypes].sort().join(' '),
      );
    }
  }, 180_000);
});
