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
// edit changed; nor are a model's ARM settings, all of them built from the read, over an own edit
// of them. Such an edit keeps the version it was built on and meets the conflict, after
// which the panel reads the object again.
//
// An undo or redo expects exactly the version its command produced, and returns an object to an
// earlier version: after one, the object's own changes are forgotten, so that a read of the
// earlier version is not taken for a stale one.

import type { Operation } from '@webarchi/app-api-client';

import type { VersionedTarget as Target } from './targets.ts';

/** A version that an operation expects of an object, with the type of the operation. */
export interface Expectation {
  readonly target: Target;
  readonly expected: string;
  readonly type: Single['type'];
}

type Single = Extract<Operation, { type: 'compound' }>['operations'][number];

/** What an own edit changed of an object, as far as later edits depend on it. */
type Change = 'fields' | 'propertyValues' | 'propertyList' | 'armSettings' | 'other';

/** What an operation of a type changes of its object. */
function changeOf(type: Single['type']): Change {
  switch (type) {
    case 'setProperty':
      return 'propertyValues';
    case 'addProperty':
    case 'removeProperty':
    case 'moveProperty':
    case 'sortProperties':
    case 'setProperties':
      return 'propertyList';
    case 'rename':
    case 'setDocumentation':
    case 'setContent':
    case 'setPurpose':
    case 'setViewpoint':
    case 'setAccessType':
    case 'setDirected':
    case 'setStrength':
    case 'setJunctionType':
    case 'setSpecialization':
    case 'setBounds':
    case 'reparentComponents':
    case 'reorderComponents':
    case 'setBendpoints':
    case 'setConnectionRouter':
      return 'fields';
    case 'setArmSettings':
      return 'armSettings';
    default:
      return 'other';
  }
}

/** Whether an operation can expect the version after own edits that made these changes. */
function independentOf(operation: Single, changes: ReadonlySet<Change>): boolean {
  switch (operation.type) {
    case 'setProperty':
    case 'removeProperty':
    case 'moveProperty':
      return !changes.has('propertyList');
    case 'addProperty':
      // At the end it needs nothing of the list; at a place it needs the places.
      return operation.index === undefined || !changes.has('propertyList');
    case 'setProperties':
      return !changes.has('propertyList') && !changes.has('propertyValues');
    case 'setArmSettings':
      return !changes.has('armSettings');
    default:
      return true;
  }
}

const keyOf = (target: Target): string =>
  target.kind === 'model' ? 'model' : `${target.kind}:${target.id}`;

/** The versions that an operation expects, in its order. */
export function expectations(operation: Operation): Expectation[] {
  if (operation.type === 'compound') {
    return operation.operations.flatMap((each) => expectations(each));
  }
  switch (operation.type) {
    case 'move':
      return operation.moves.map(({ target, expected }) => ({
        target,
        expected,
        type: operation.type,
      }));
    case 'delete':
      return operation.targets.map(({ target, expected }) => ({
        target,
        expected,
        type: operation.type,
      }));
    case 'setBounds':
    case 'reorderComponents':
    case 'setBendpoints':
      return operation.changes.map(({ target, expected }) => ({
        target,
        expected,
        type: operation.type,
      }));
    case 'reparentComponents':
      return operation.moves.map(({ target, expected }) => ({
        target,
        expected,
        type: operation.type,
      }));
    case 'invertRelationships':
      return operation.targets.map(({ target, expected }) => ({
        target,
        expected,
        type: operation.type,
      }));
    case 'setConnectionEnds':
      return [...operation.relationships, ...operation.connections].map(({ target, expected }) => ({
        target,
        expected,
        type: operation.type,
      }));
    case 'setPurpose':
    case 'setArmSettings':
      return [{ target: { kind: 'model' }, expected: operation.expected, type: operation.type }];
    default:
      return 'expected' in operation && 'target' in operation
        ? [{ target: operation.target, expected: operation.expected, type: operation.type }]
        : [];
  }
}

/** The operation with every expected version as `replace` gives it. */
function replaced(
  operation: Operation,
  replace: (expectation: Omit<Expectation, 'type'>, single: Single) => string,
): Operation {
  if (operation.type === 'compound') {
    return {
      ...operation,
      operations: operation.operations.map((each) => replaced(each, replace) as Single),
    };
  }
  switch (operation.type) {
    case 'move':
      return {
        ...operation,
        moves: operation.moves.map((move) => ({ ...move, expected: replace(move, operation) })),
      };
    case 'delete':
      return {
        ...operation,
        targets: operation.targets.map((each) => ({
          ...each,
          expected: replace(each, operation),
        })),
      };
    case 'setBounds':
    case 'reorderComponents':
    case 'setBendpoints':
      return {
        ...operation,
        changes: operation.changes.map((each) => ({
          ...each,
          expected: replace(each, operation),
        })),
      } as Operation;
    case 'reparentComponents':
      return {
        ...operation,
        moves: operation.moves.map((each) => ({ ...each, expected: replace(each, operation) })),
      };
    case 'invertRelationships':
      return {
        ...operation,
        targets: operation.targets.map((each) => ({ ...each, expected: replace(each, operation) })),
      };
    case 'setConnectionEnds':
      return {
        ...operation,
        relationships: operation.relationships.map((each) => ({
          ...each,
          expected: replace(each, operation),
        })),
        connections: operation.connections.map((each) => ({
          ...each,
          expected: replace(each, operation),
        })),
      };
    case 'setPurpose':
    case 'setArmSettings':
      return {
        ...operation,
        expected: replace({ target: { kind: 'model' }, expected: operation.expected }, operation),
      };
    default:
      return 'expected' in operation && 'target' in operation
        ? {
            ...operation,
            expected: replace(
              { target: operation.target, expected: operation.expected },
              operation,
            ),
          }
        : operation;
  }
}

/** A version that own edits replaced: the version after them, and what they changed. */
interface Replaced {
  readonly current: string;
  readonly changes: ReadonlySet<Change>;
}

export class OwnVersions {
  /** Per object, each version that this client's edits replaced. */
  private readonly replacedBy = new Map<string, Map<string, Replaced>>();

  /**
   * The operation, expecting the versions after this client's own edits where it does not depend
   * on what they changed.
   */
  rebase(operation: Operation): Operation {
    return replaced(operation, ({ target, expected }, single) => {
      const after = this.replacedBy.get(keyOf(target))?.get(expected);
      return after !== undefined && independentOf(single, after.changes) ? after.current : expected;
    });
  }

  /** Keeps the versions that an edit produced, as `sent` expected them and `answered` gives them. */
  record(
    sent: Operation,
    answered: readonly { readonly target: Target; readonly version: string }[],
  ): void {
    for (const { target, expected, type } of expectations(sent)) {
      const after = answered.find((each) => keyOf(each.target) === keyOf(target))?.version;
      if (after === undefined || after === expected) {
        continue;
      }
      const change = changeOf(type);
      const key = keyOf(target);
      const versions = this.replacedBy.get(key) ?? new Map<string, Replaced>();
      // Every version that led to the one this edit replaced leads on to the new one, with this
      // change added to what led there.
      for (const [stale, replaced] of versions) {
        if (replaced.current === expected) {
          versions.set(stale, { current: after, changes: new Set([...replaced.changes, change]) });
        }
      }
      versions.set(expected, { current: after, changes: new Set([change]) });
      versions.delete(after);
      this.replacedBy.set(key, versions);
    }
  }

  /** Forgets the own changes of the objects that an undo or redo changed. */
  forget(answered: readonly { readonly target: Target }[]): void {
    for (const { target } of answered) {
      this.replacedBy.delete(keyOf(target));
    }
  }
}
