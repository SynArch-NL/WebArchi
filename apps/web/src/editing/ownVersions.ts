// The versions that this client's own edits produced (ADR-0014). An edit expects the version of
// the read that showed the object; when this client changed the object since that read, and the
// panel has not read it again yet, the edit would meet its own change as a conflict. Two edits in a
// row, such as a property's name and then its value, are the common case. So an edit that expects
// a version that one of this client's edits replaced expects the version after it instead. A
// change by someone else still conflicts: only this client's own changes are followed.
//
// An undo or redo expects exactly the version its command produced, and returns an object to an
// earlier version: after one, the object's own changes are forgotten, so that a read of the
// earlier version is not taken for a stale one.

import type { Operation } from '@webarchi/app-api-client';

import type { Target } from './targets.ts';

/** A version that an operation expects of an object. */
export interface Expectation {
  readonly target: Target;
  readonly expected: string;
}

type Single = Extract<Operation, { type: 'compound' }>['operations'][number];

const keyOf = (target: Target): string =>
  target.kind === 'model' ? 'model' : `${target.kind}:${target.id}`;

/** The versions that an operation expects, in its order. */
export function expectations(operation: Operation): Expectation[] {
  if (operation.type === 'compound') {
    return operation.operations.flatMap((each) => expectations(each));
  }
  switch (operation.type) {
    case 'move':
      return operation.moves.map(({ target, expected }) => ({ target, expected }));
    case 'delete':
      return operation.targets.map(({ target, expected }) => ({ target, expected }));
    case 'setPurpose':
      return [{ target: { kind: 'model' }, expected: operation.expected }];
    default:
      return 'expected' in operation && 'target' in operation
        ? [{ target: operation.target, expected: operation.expected }]
        : [];
  }
}

/** The operation with every expected version as `replace` gives it. */
function replaced(operation: Operation, replace: (expectation: Expectation) => string): Operation {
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
        moves: operation.moves.map((move) => ({ ...move, expected: replace(move) })),
      };
    case 'delete':
      return {
        ...operation,
        targets: operation.targets.map((each) => ({ ...each, expected: replace(each) })),
      };
    case 'setPurpose':
      return {
        ...operation,
        expected: replace({ target: { kind: 'model' }, expected: operation.expected }),
      };
    default:
      return 'expected' in operation && 'target' in operation
        ? {
            ...operation,
            expected: replace({ target: operation.target, expected: operation.expected }),
          }
        : operation;
  }
}

export class OwnVersions {
  /** Per object, each version that this client's edits replaced, with the version now. */
  private readonly replacedBy = new Map<string, Map<string, string>>();

  /** The operation, expecting the versions after this client's own edits. */
  rebase(operation: Operation): Operation {
    return replaced(
      operation,
      ({ target, expected }) => this.replacedBy.get(keyOf(target))?.get(expected) ?? expected,
    );
  }

  /** Keeps the versions that an edit produced, as `sent` expected them and `answered` gives them. */
  record(
    sent: Operation,
    answered: readonly { readonly target: Target; readonly version: string }[],
  ): void {
    for (const { target, expected } of expectations(sent)) {
      const after = answered.find((each) => keyOf(each.target) === keyOf(target))?.version;
      if (after === undefined || after === expected) {
        continue;
      }
      const key = keyOf(target);
      const versions = this.replacedBy.get(key) ?? new Map<string, string>();
      // Every version that led to the one this edit replaced leads on to the new one.
      for (const [stale, current] of versions) {
        if (current === expected) {
          versions.set(stale, after);
        }
      }
      versions.set(expected, after);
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
