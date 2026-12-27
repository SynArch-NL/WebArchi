// The versions that this client's own edits produced (ADR-0014). An edit expects the version of
// the read that showed the object; when this client changed the object since that read, and the
// panel has not read it again yet, the edit would meet its own change as a conflict. Two edits in a
// row, such as a property's name and then its value, are the common case. So an edit that expects
// a version that one of this client's edits replaced expects the version after it instead. A
// change by someone else still conflicts: only this client's own changes are followed.
//
// Only an edit that does not depend on what the own edits changed is moved on: an operation
// carries values that were built from the read, and the newer version alone does not make them
// current. A rename after a change of the documentation sets its own field and is moved on. A
// property addressed by its place is not moved on over an own edit that added, removed, or moved
// properties, as the place may name another property now; a whole list of properties built from
// the read is not moved on over any own edit of the properties, as it would put back what that
// edit changed; nor are a model's ARM settings or its appearance defaults, each all built from the
// read, over an own edit of the same. Such an edit keeps the version it was built on and meets the
// conflict, after which the panel reads the object again.
//
// A panel keeps what it read before while a read of it gets no answer (#596), so what shows there may be
// from before an own edit for much longer than one read takes. A text is typed on from the one that
// shows, and a few formats hold several choices of which an edit changes one (`builtOn`). Once a read got
// no answer (`unanswered`), such an edit is not moved on over an own edit of the same value, which it
// would take back, unless it says that its control shows what that edit set (`from`), or sets the same.
// An own edit that does not tell which values it sets, such as an import, counts as one of every value.
// Every other edit names what it sets, so the user's later choice counts.
//
// An undo or redo expects exactly the version its command produced, and returns an object to an
// earlier version. After one, the changes of a concept, a folder, or the model are forgotten, so that
// a read of the earlier version is not taken for a stale one. Those of a view and its components are
// followed (#566), as a view shows what an undo or redo leaves of it at once, before its read: a
// gesture made on that scene expects the version of the read, and is moved on to the one after the
// step. What no view shows of the step is `drawing`, so a gesture on it meets the conflict.
//
// A version follows from the content of its object, so an object can get one again that an own change
// replaced, by someone else or by an own edit whose answer was lost. A read that began after that own
// change and shows the version says so, and the version leads on no more (`seen`).
//
// An operation may change objects whose versions it does not expect: a change of property keys
// changes every object with the keys, an import the objects it updates, a deleted specialization
// the concepts that had it, a turned relationship its connections, and a reconnect the relationship
// and its other connections, in the same view and in others. For those the answer gives the
// version that each had (`previous`), and the client follows its own change from it as from an
// expected version (issue #365). A new object does not change its container: it takes its place by
// triples of its own. A view shows such a change only after it reads the view again, so a gesture
// on the view before that read is not moved on over it (`drawing`); but the view that made a
// reconnect or a turn shows the new ends of its own connections at once, and says so when it
// records the edit (`shown`, issue #448), so a gesture there is moved on over them.
//
// Where an operation carries its versions, what it changes, and what it depends on is one table
// over the operation types of the contract, `OWN_VERSIONS_OF`: a type that the table does not
// decide fails the typecheck here. In the app-api, the test over the contract holds every
// `expected` of an operation's schema against it, and the round trip of every operation records
// the answer of each type's operation there as the client does and fails when an object that the
// operation changed is not followed; the contract test runs the types that expect no version, and
// those that change objects beyond the versions they expect, each in a run that changes such
// objects.

import type { Operation } from '@webarchi/app-api-client';

import type { VersionedTarget as Target } from './targets.ts';

type Single = Extract<Operation, { type: 'compound' }>['operations'][number];
type SingleType = Single['type'];

/** A version that an operation expects of an object, with the type of the operation. */
export interface Expectation {
  readonly target: Target;
  readonly expected: string;
  readonly type: SingleType;
}

/**
 * What an own edit changed of an object, as far as later edits depend on it: the fields that the
 * operation names, the values or the list of its properties, a model's ARM settings or appearance
 * defaults, what a view draws of it that the view shows only after it reads the view again
 * (`drawing`: the ends of a connection that a reconnect or a turn of its relationship moved, and
 * what an import changed of a component), or something else (its place in the tree, a
 * relationship's ends, its format, its being there). No operation depends on `fields` or `other`
 * today; they say what the edit was.
 */
export type OwnChange =
  | 'fields'
  | 'propertyValues'
  | 'propertyList'
  | 'armSettings'
  | 'appearanceDefaults'
  | 'drawing'
  | 'other';

/** Gives the version to expect of an object in place of the one that the operation carries. */
type Visit = (target: Target, expected: string) => string;

/** The decision for an operation type that expects versions of objects. */
export interface OwnVersionsDecision<O> {
  /**
   * The operation with each version that it expects of an object as `visit` gives it, in the
   * operation's order: the one place that says where the versions are, for finding them and for
   * replacing them.
   */
  readonly versions: (operation: O, visit: Visit) => O;
  /** What the operation changes of the objects whose versions it expects. */
  readonly changes: OwnChange;
  /**
   * The own changes that the operation is not moved on over, as its values were built from the
   * read and would undo them or name something else; without it, the operation depends on none.
   */
  readonly notOver?: (operation: O) => readonly OwnChange[];
  /** The values that the operation sets, by names of their own, as far as an edit is built on one. */
  readonly sets?: (operation: O) => Readonly<Record<string, unknown>>;
  /** Those of them that hold more than the user's last choice; without it, all of them. */
  readonly builtOn?: (operation: O) => readonly string[];
  /**
   * What the operation changes of the objects whose versions it does not expect, which the answer
   * gives with the version each had (`previous`); without it, the operation changes no such object.
   */
  readonly answered?: (operation: O) => readonly OwnChange[];
}

/**
 * The decision for an operation type that expects no version of an object, yet changes objects
 * that exist: the answer gives the version that each had (`previous`), and `answered` says what
 * the operation changes of them.
 */
export interface AnsweredVersionsDecision<O> {
  readonly answered: (operation: O) => readonly OwnChange[];
}

/**
 * The decision for an operation type that expects no version of an object and changes none that
 * exists, or whose answer the client never records, as it sends the type only as an inverse:
 * nothing to find, to move on, or to record. Each use says why.
 */
export const NO_OBJECT_VERSIONS = 'no object versions';

const MODEL: Target = { kind: 'model' };

/** An operation on one object: `target` and `expected`. */
const ofTarget = <O extends { readonly target: Target; readonly expected: string }>(
  changes: OwnChange,
  notOver?: (operation: O) => readonly OwnChange[],
): OwnVersionsDecision<O> => ({
  versions: (operation, visit) => ({
    ...operation,
    expected: visit(operation.target, operation.expected),
  }),
  changes,
  ...(notOver === undefined ? {} : { notOver }),
});

/** An operation on the model that names no target: its `expected` is the model's version. */
const ofModel = <O extends { readonly expected: string }>(
  changes: OwnChange,
  notOver?: (operation: O) => readonly OwnChange[],
): OwnVersionsDecision<O> => ({
  versions: (operation, visit) => ({ ...operation, expected: visit(MODEL, operation.expected) }),
  changes,
  ...(notOver === undefined ? {} : { notOver }),
});

/** An operation that sets values which it is built on: a text, unless `builtOn` says which. */
const setting = <O>(
  decision: OwnVersionsDecision<O>,
  sets: (operation: O) => Readonly<Record<string, unknown>>,
  builtOn?: (operation: O) => readonly string[],
): OwnVersionsDecision<O> => ({
  ...decision,
  sets,
  ...(builtOn === undefined ? {} : { builtOn }),
});

/** The items of a list that each name an object and its version. */
const each = <I extends { readonly target: Target; readonly expected: string }>(
  items: readonly I[],
  visit: Visit,
): I[] => items.map((item) => ({ ...item, expected: visit(item.target, item.expected) }));

const PROPERTY_LIST = ['propertyList'] as const;
const PROPERTIES = ['propertyList', 'propertyValues'] as const;
const DRAWING = ['drawing'] as const;
/** Everything that an own edit can change of an object, as an import that updates it may. */
const EVERYTHING = [
  'fields',
  'propertyValues',
  'propertyList',
  'armSettings',
  'appearanceDefaults',
  'drawing',
  'other',
] as const;
/**
 * A gesture on a view: it is built on the scene that the view shows, which an own change that the
 * view shows only after a read (`drawing`) has left behind.
 */
const onTheScene = (): readonly OwnChange[] => DRAWING;
/** A property addressed by its place: an own edit of the list may have put another one there. */
const byPlace = (): readonly OwnChange[] => PROPERTY_LIST;

/**
 * The formats that hold several choices, of which an edit changes one and takes the others from the read:
 * the options of a legend, the line and the arrows of a plain connection, and a font.
 */
const SEVERAL_CHOICES: ReadonlySet<string> = new Set(['legend', 'connectionStyle', 'font']);
/** The font dialog sets the colour that it shows beside the font. */
const formatsBuiltOn = ({ formats }: { readonly formats: object }): readonly string[] =>
  Object.keys(formats).filter(
    (name) => SEVERAL_CHOICES.has(name) || (name === 'fontColor' && 'font' in formats),
  );

/**
 * The decision per operation type. A type that the table does not know fails the typecheck here;
 * the test over the contract in the app-api fails when an `expected` of a type's schema yields no
 * expectation, unless the test names the type with the reason why it gives none (`replaceModel`).
 * The round trip of every operation in the app-api fails when the operation that it runs of a type
 * changes an object whose version it does not expect and the table records nothing of it, and so
 * does the contract test's run of each type that expects no version or that the table follows
 * beyond what it expects. Each holds what its run changes: a type that changes such objects only
 * in a case that no run makes is held by the review.
 */
export const OWN_VERSIONS_OF: {
  readonly [T in SingleType]:
    | OwnVersionsDecision<Extract<Single, { type: T }>>
    | AnsweredVersionsDecision<Extract<Single, { type: T }>>
    | typeof NO_OBJECT_VERSIONS;
} = {
  // One field of one object, which the operation names: it depends on nothing that was read, but a
  // text on the one that it was typed over (`setting`).
  rename: setting(ofTarget('fields'), ({ name }) => ({ name })),
  setDocumentation: setting(ofTarget('fields'), ({ documentation }) => ({ documentation })),
  setContent: setting(ofTarget('fields'), ({ content }) => ({ content })),
  setPurpose: setting(ofModel('fields'), ({ purpose }) => ({ purpose })),
  setAccessType: ofTarget('fields'),
  setDirected: ofTarget('fields'),
  setStrength: setting(ofTarget('fields'), ({ strength }) => ({ strength })),
  setJunctionType: ofTarget('fields'),
  setViewpoint: ofTarget('fields'),
  setSpecialization: ofTarget('fields'),
  setConnectionRouter: ofTarget('fields'),

  // The properties: a value, or the list. One addressed by its place needs the places as read.
  setProperty: setting(ofTarget('propertyValues', byPlace), ({ index, key, value }) => ({
    ...(key === undefined ? {} : { [`key ${String(index)}`]: key }),
    ...(value === undefined ? {} : { [`value ${String(index)}`]: value }),
  })),
  removeProperty: ofTarget('propertyList', byPlace),
  moveProperty: ofTarget('propertyList', byPlace),
  // At the end it needs nothing of the list; at a place it needs the places.
  addProperty: ofTarget('propertyList', (operation) =>
    operation.index === undefined ? [] : PROPERTY_LIST,
  ),
  // The sort is done on the stored list, whatever it holds.
  sortProperties: ofTarget('propertyList'),
  // A whole list built from the read would put back what an own edit of the properties changed.
  setProperties: ofTarget('propertyList', () => PROPERTIES),
  // The same for several objects at once (the inverse of a change of keys, and a redo of it).
  setPropertyLists: {
    versions: (operation, visit) => ({ ...operation, lists: each(operation.lists, visit) }),
    changes: 'propertyList',
    notOver: () => PROPERTIES,
  },

  // A model's settings, each set as a whole built from the read: not moved on over an own edit of
  // the same settings, which it would undo, and moved on over any other edit of the model.
  setArmSettings: ofModel('armSettings', () => ['armSettings']),
  setAppearanceDefaults: ofModel('appearanceDefaults', () => ['appearanceDefaults']),

  // The tree: the objects moved or deleted, each with its version.
  move: {
    versions: (operation, visit) => ({ ...operation, moves: each(operation.moves, visit) }),
    changes: 'other',
  },
  delete: {
    versions: (operation, visit) => ({ ...operation, targets: each(operation.targets, visit) }),
    changes: 'other',
  },

  // A view: the components changed, each with its version. What they carry (bounds, a parent, a
  // place, bendpoints) is what the scene showed, not what an earlier read showed. The view shows
  // every own edit of these types at once (#448): its drags (a move, a resize, a nesting, a
  // bendpoint dragged), and Order ▸, Align, Match Width, Height, and Size, Default Size, Reset
  // Image Aspect Ratio, Delete from View (keep children), and Delete Bendpoints. So a gesture after
  // them is built on what they left and is moved on. An own change that the view shows only after
  // a read (`drawing`) is not on that scene: a gesture made before the read, such as bendpoints as
  // offsets from the ends before a turn in another view, would be stored against what that change
  // made, so it keeps its version and meets the conflict.
  setBounds: {
    versions: (operation, visit) => ({ ...operation, changes: each(operation.changes, visit) }),
    changes: 'fields',
    notOver: onTheScene,
  },
  reparentComponents: {
    versions: (operation, visit) => ({ ...operation, moves: each(operation.moves, visit) }),
    changes: 'fields',
    notOver: onTheScene,
  },
  reorderComponents: {
    versions: (operation, visit) => ({ ...operation, changes: each(operation.changes, visit) }),
    changes: 'fields',
    notOver: onTheScene,
  },
  setBendpoints: {
    versions: (operation, visit) => ({ ...operation, changes: each(operation.changes, visit) }),
    changes: 'fields',
    notOver: onTheScene,
  },
  // The formats and the label expression that the operation names, of one component or folder.
  setFormat: setting(ofTarget('other'), ({ formats }) => formats, formatsBuiltOn),
  setLabelExpression: setting(ofTarget('other'), ({ expression }) => ({ expression })),

  // The ends of relationships and connections: the operation names the new ends. A reconnect of a
  // connection also moves the end of its relationship and of the relationship's other connections,
  // in the same view and in others, and a turned relationship turns its connections; the answer
  // gives their versions. A view shows neither until it reads the view again (`drawing`); the view
  // that made the edit shows its own connections' new ends at once, and records them as `shown`
  // (#448). A reconnect names its end by its side, which a turn swaps, so it is a gesture on the
  // scene as well.
  reconnect: {
    versions: (operation, visit) => ({
      ...operation,
      expected: visit(operation.target, operation.expected),
    }),
    changes: 'drawing',
    notOver: onTheScene,
    answered: () => DRAWING,
  },
  invertRelationships: {
    versions: (operation, visit) => ({ ...operation, targets: each(operation.targets, visit) }),
    changes: 'other',
    answered: () => DRAWING,
  },
  setConnectionEnds: {
    versions: (operation, visit) => ({
      ...operation,
      relationships: each(operation.relationships, visit),
      connections: each(operation.connections, visit),
    }),
    changes: 'other',
  },

  // The specializations. A new one expects the versions of the concepts that take it, when an
  // inverse gives it back to them: they take it beside the specializations they have.
  createProfile: {
    versions: (operation, visit) =>
      operation.concepts === undefined
        ? operation
        : {
            ...operation,
            concepts: operation.concepts.map((concept) => ({
              ...concept,
              expected: visit({ kind: 'concept', id: concept.id }, concept.expected),
            })),
          },
    changes: 'fields',
  },
  // The fields of a specialization that the operation names, and its deletion, which takes it from
  // the concepts that had it: their specialization, a field that no edit depends on.
  setProfile: ofTarget('fields'),
  deleteProfile: {
    versions: (operation, visit) => ({
      ...operation,
      expected: visit(operation.target, operation.expected),
    }),
    changes: 'other',
    answered: () => ['fields'],
  },

  // These expect no version, and change no object that exists. They make new objects, which take
  // their places by triples of their own (their container and position), so the folder, view, or
  // component that takes them keeps its version, and so do the objects beside them, as a place
  // that is taken sends a new object to the end; or they store or remove an image, which has no
  // version (`addImage`, `deleteImage`). The test over the contract runs each and holds it to that.
  restore: NO_OBJECT_VERSIONS,
  createElement: NO_OBJECT_VERSIONS,
  createFolder: NO_OBJECT_VERSIONS,
  createView: NO_OBJECT_VERSIONS,
  createRelationship: NO_OBJECT_VERSIONS,
  duplicate: NO_OBJECT_VERSIONS,
  addComponents: NO_OBJECT_VERSIONS,
  paste: NO_OBJECT_VERSIONS,
  generateView: NO_OBJECT_VERSIONS,
  addImage: NO_OBJECT_VERSIONS,
  deleteImage: NO_OBJECT_VERSIONS,
  // These expect no version, yet change objects that exist; the answer gives the version that each
  // had. A change of keys leaves the properties in their places, so that only a whole list built
  // from the read would put the old keys back, unless it deletes keys, which moves the places.
  changePropertyKeys: {
    answered: (operation) => (operation.deletes.length === 0 ? ['propertyValues'] : PROPERTIES),
  },
  // An import may change anything of the objects that it updates, the model's settings and what a
  // view draws included: only an edit that depends on nothing that was read is moved on over it.
  importModel: { answered: () => EVERYTHING },
  importCsv: { answered: () => EVERYTHING },
  // Its `expected` is the version of the whole content of the model, a hash that no object has
  // and no answer gives: there is nothing to move it on to. It is an inverse only, which the
  // stack sends as it is; its answer names the objects that it sets back with their versions
  // before, and the client forgets their own changes (`followStep`).
  replaceModel: NO_OBJECT_VERSIONS,
  // A new ID for an object (issue #372): the object is a new target after it, as a created one is,
  // and the objects that refer to it change that reference only, which no edit depends on; the
  // answer gives them with the version each had.
  changeId: {
    versions: (operation, visit) => ({
      ...operation,
      expected: visit(operation.target, operation.expected),
    }),
    changes: 'other',
    answered: () => ['other'],
  },
};

/**
 * The operation types that change what a gesture on a component is built on in the scene: its place, its
 * container, its bendpoints, or its ends. An undo or redo of one is `drawing` for the components that no
 * view shows as it leaves them. The order among the siblings is not among it: only the gestures that
 * name every child depend on it, and after an undo or redo they are made on a read of their own (#585).
 * An undo or redo of a reconnect or a turn is a `setConnectionEnds`, as the app-api answers it.
 */
const IN_THE_SCENE: ReadonlySet<SingleType> = new Set<SingleType>([
  'setBounds',
  'reparentComponents',
  'setBendpoints',
  'setConnectionEnds',
]);

/** The decision for an operation type that expects versions, or changes objects without. */
function entryOf(
  type: string,
): OwnVersionsDecision<Single> | AnsweredVersionsDecision<Single> | undefined {
  // A type that this table does not know yet, as from a newer contract, is left as it is.
  const entry = (
    OWN_VERSIONS_OF as Record<string, (typeof OWN_VERSIONS_OF)[SingleType] | undefined>
  )[type];
  return entry === undefined || entry === NO_OBJECT_VERSIONS
    ? undefined
    : (entry as unknown as OwnVersionsDecision<Single> | AnsweredVersionsDecision<Single>);
}

/** The decision for an operation, or nothing when it expects no version of an object. */
function decisionOf(type: string): OwnVersionsDecision<Single> | undefined {
  const entry = entryOf(type);
  return entry !== undefined && 'versions' in entry ? entry : undefined;
}

/** The single operations of an operation, those of a compound in their order. */
const singlesOf = (operation: Operation): readonly Single[] =>
  operation.type === 'compound' ? operation.operations : [operation];

/** What an operation changes of the objects whose versions it does not expect. */
function answeredChanges(operation: Operation): ReadonlySet<OwnChange> {
  return new Set(
    singlesOf(operation).flatMap((single) => entryOf(single.type)?.answered?.(single) ?? []),
  );
}

/** Whether an operation can expect the version after own edits that made these changes. */
function independentOf(operation: Single, changes: ReadonlySet<OwnChange>): boolean {
  const notOver = decisionOf(operation.type)?.notOver?.(operation) ?? [];
  return !notOver.some((change) => changes.has(change));
}

const NO_VALUES: Readonly<Record<string, unknown>> = {};

/** The values that an operation sets, by name. */
const valuesOf = (operation: Single): Readonly<Record<string, unknown>> =>
  decisionOf(operation.type)?.sets?.(operation) ?? NO_VALUES;

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Whether an operation would take back what own edits set that a read without an answer left unseen: it
 * sets another value, which was built on another one than theirs (`from`).
 */
function takesBack(operation: Single, after: Replaced, from: unknown): boolean {
  const { values, more } = after;
  if (!after.missed) {
    return false;
  }
  const sets = valuesOf(operation);
  const builtOn = decisionOf(operation.type)?.builtOn?.(operation) ?? Object.keys(sets);
  return builtOn.some((name) =>
    values.has(name)
      ? !sameValue(values.get(name), sets[name]) && !sameValue(values.get(name), from)
      : more,
  );
}

const keyOf = (target: Target): string =>
  target.kind === 'model' ? 'model' : `${target.kind}:${target.id}`;

/** The versions that an operation expects of objects, in its order. */
export function expectations(operation: Operation): Expectation[] {
  return singlesOf(operation).flatMap((single) => {
    const found: Expectation[] = [];
    decisionOf(single.type)?.versions(single, (target, expected) => {
      found.push({ target, expected, type: single.type });
      return expected;
    });
    return found;
  });
}

/** The versions that an operation expects, each with the values that it sets of the object. */
const expectedWithValues = (operation: Operation) =>
  singlesOf(operation).flatMap((single) =>
    expectations(single).map((each) => ({ ...each, values: valuesOf(single) })),
  );

/** The operation with every expected version as `replace` gives it. */
function replaced(
  operation: Operation,
  replace: (expectation: Pick<Expectation, 'target' | 'expected'>, single: Single) => string,
): Operation {
  if (operation.type === 'compound') {
    return {
      ...operation,
      operations: operation.operations.map((part) => replaced(part, replace) as Single),
    };
  }
  const decision = decisionOf(operation.type);
  return decision === undefined
    ? operation
    : decision.versions(operation, (target, expected) => replace({ target, expected }, operation));
}

/**
 * A version that own edits replaced: the version after them, what they changed, the values that they
 * set, whether they may have set others too, whether a read got no answer since (`unanswered`), and when
 * the last of them was recorded, in the order of events.
 */
interface Replaced {
  readonly current: string;
  readonly changes: ReadonlySet<OwnChange>;
  readonly values: ReadonlyMap<string, unknown>;
  readonly more: boolean;
  readonly missed: boolean;
  readonly at: number;
}

/** What an own edit made of an object: `more` when it may have set values that it does not name. */
interface Made {
  readonly changes: readonly OwnChange[];
  readonly values?: Readonly<Record<string, unknown>>;
  readonly more?: boolean;
}

export class OwnVersions {
  /** Per object, each version that this client's edits replaced. */
  private readonly replacedBy = new Map<string, Map<string, Replaced>>();
  private readonly now: () => number;

  /** `now` numbers the events in the order in which the reads are numbered too (`seen`). */
  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  /**
   * The operation, expecting the versions after this client's own edits where it does not depend
   * on what they changed. `from` is the value that the edit was built on, as its control showed it.
   */
  rebase(operation: Operation, from?: unknown): Operation {
    return replaced(operation, ({ target, expected }, single) => {
      const after = this.replacedBy.get(keyOf(target))?.get(expected);
      return after !== undefined &&
        independentOf(single, after.changes) &&
        !takesBack(single, after, from)
        ? after.current
        : expected;
    });
  }

  /**
   * Whether an operation, as `rebase` gave it, expects a version that own edits replaced: its conflict is
   * one with them.
   */
  isBehind(operation: Operation): boolean {
    return expectations(operation).some(
      ({ target, expected }) => this.replacedBy.get(keyOf(target))?.has(expected) === true,
    );
  }

  /**
   * A read got no answer: what shows may be from before the own edits so far, also once a later read is
   * answered, for a text of which the typing began before that.
   */
  unanswered(): void {
    for (const versions of this.replacedBy.values()) {
      for (const [stale, replaced] of versions) {
        versions.set(stale, { ...replaced, missed: true });
      }
    }
  }

  /**
   * Keeps the versions that an edit produced, as `sent` expected them and `answered` gives them,
   * and those of the objects that it changed without expecting their versions, as `answered` gives
   * them with the version each had (`previous`). `shown` names the components whose `drawing` the
   * view that made the edit shows at once (issue #448): the ends of the connections that it
   * reconnected or turned there. A gesture on that view is built on them, so for those the change
   * counts as one of their ends (`other`), which no gesture depends on.
   */
  record(
    sent: Operation,
    answered: readonly {
      readonly target: Target;
      readonly version: string;
      readonly previous?: string;
    }[],
    shown: readonly string[] = [],
  ): void {
    const expected = expectedWithValues(sent);
    const alongside = [...answeredChanges(sent)];
    // An import, a change of property keys, or a deleted specialization.
    const more = alongside.some((change) => change === 'fields' || change === 'propertyValues');
    const seen = new Set(shown);
    const changesOf = (target: Target, changes: readonly OwnChange[]): OwnChange[] =>
      target.kind === 'component' && seen.has(target.id)
        ? changes.map((change) => (change === 'drawing' ? 'other' : change))
        : [...changes];
    // An object that one operation of a compound expects may be one that another changes without
    // expecting it; the answer then gives it without an earlier version, and it is followed from
    // the expected one with both changes.
    for (const { target, expected: before, type, values } of expected) {
      const after = answered.find((each) => keyOf(each.target) === keyOf(target))?.version;
      if (after !== undefined) {
        this.replace(keyOf(target), before, after, {
          changes: changesOf(target, [decisionOf(type)?.changes ?? 'other', ...alongside]),
          values,
          more,
        });
      }
    }
    if (alongside.length === 0) {
      return;
    }
    const named = new Set(expected.map(({ target }) => keyOf(target)));
    for (const { target, version, previous } of answered) {
      if (previous !== undefined && !named.has(keyOf(target))) {
        this.replace(keyOf(target), previous, version, {
          changes: changesOf(target, alongside),
          more,
        });
      }
    }
  }

  /** Keeps that own edits that made these changes replaced the version `before` by `after`. */
  private replace(
    key: string,
    before: string,
    after: string,
    { changes, values = NO_VALUES, more = false }: Made,
  ): void {
    if (after === before) {
      return;
    }
    const versions = this.replacedBy.get(key) ?? new Map<string, Replaced>();
    const at = this.now();
    // Every version that led to the one this edit replaced leads on to the new one, with these
    // changes added to what led there.
    const set = Object.entries(values);
    for (const [stale, replaced] of versions) {
      if (replaced.current === before) {
        versions.set(stale, {
          current: after,
          changes: new Set([...replaced.changes, ...changes]),
          values: new Map([...(more ? [] : replaced.values), ...set]),
          more: replaced.more || more,
          missed: replaced.missed,
          at,
        });
      }
    }
    versions.set(before, {
      current: after,
      changes: new Set(changes),
      values: new Map(set),
      more,
      missed: false,
      at,
    });
    versions.delete(after);
    this.replacedBy.set(key, versions);
  }

  /**
   * A read that began at `began`, in the order of events, shows an object at a version. When own
   * edits replaced that version before the read began, the object has it again since, so an edit
   * built on the read keeps it. A read from before they were recorded says nothing: it may show the
   * object as it was before them, and an edit built on it is moved on.
   */
  seen(target: Target, version: string, began: number): void {
    const versions = this.replacedBy.get(keyOf(target));
    const replaced = versions?.get(version);
    if (replaced !== undefined && replaced.at < began) {
      versions?.delete(version);
    }
  }

  /**
   * Forgets the own changes of what an undo or a redo names whose answer was lost: it may have led the
   * objects back to an earlier version, which the read after it then shows, and which is not to be moved
   * on to the later one.
   */
  forgetNamed(sent: Operation): void {
    for (const { target } of expectations(sent)) {
      this.replacedBy.delete(keyOf(target));
    }
  }

  /**
   * Follows an undo or a redo, which `sent` the operation that its command answered: the versions that
   * it led to of views and their components, as `record` follows those of an edit (#566). `shown` names
   * the components that a view shows as the step leaves them; another whose place, bendpoints, or ends
   * the step changed is `drawing`. The own changes of the other objects that it changed are
   * forgotten, and so are those of every object after the undo or redo of an import, which does not
   * tell what it changes. An object that it brings back into a view has the version from before it
   * left, to which its own changes still lead.
   */
  followStep(
    sent: Operation,
    answered: readonly {
      readonly target: Target;
      readonly version: string;
      readonly previous?: string;
    }[],
    shown: readonly string[] = [],
  ): void {
    const everything = singlesOf(sent).some(({ type }) => type === 'replaceModel');
    for (const { target } of answered) {
      if (everything || (target.kind !== 'component' && target.kind !== 'view')) {
        this.replacedBy.delete(keyOf(target));
      }
    }
    if (everything) {
      return;
    }
    const seen = new Set(shown);
    /** What the step changed of the objects that it names, with the version that it expects of each. */
    const named = new Map<string, Made & { readonly before: string }>();
    for (const { target, expected, type, values } of expectedWithValues(sent)) {
      const change: OwnChange =
        target.kind === 'component' && IN_THE_SCENE.has(type) && !seen.has(target.id)
          ? 'drawing'
          : (decisionOf(type)?.changes ?? 'other');
      const earlier = named.get(keyOf(target));
      named.set(keyOf(target), {
        before: earlier?.before ?? expected,
        changes: [...(earlier?.changes ?? []), change],
        values: { ...earlier?.values, ...values },
      });
    }
    const alongside = [...answeredChanges(sent)];
    for (const { target, version, previous } of answered) {
      if (target.kind !== 'component' && target.kind !== 'view') {
        continue;
      }
      const known = named.get(keyOf(target));
      if (known !== undefined) {
        this.replace(keyOf(target), known.before, version, known);
      } else if (previous !== undefined) {
        // Changed without being named, such as the connections of a turned relationship.
        const changes = alongside.map((change) =>
          change === 'drawing' && seen.has(target.id) ? 'other' : change,
        );
        this.replace(keyOf(target), previous, version, { changes });
      }
    }
  }
}
