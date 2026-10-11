// The contract of the operations route (ADR-0014): one route for every edit of a model, with a
// closed union of operation types, each with its own schema. The TypeBox schemas are the single
// source for validation, OpenAPI, and the TypeScript types.

import { Type, type Static } from 'typebox';

import { ErrorResponse } from '../errors.ts';
import { Violation } from './contract.ts';
import { ArchiId, LastChange, Version } from './read-contract.ts';

/** The kinds of object that an operation addresses by their Archi ID. */
export const ObjectKind = Type.Union([
  Type.Literal('folder'),
  Type.Literal('concept'),
  Type.Literal('view'),
]);
export type ObjectKind = Static<typeof ObjectKind>;

export const ObjectTarget = Type.Object(
  { kind: ObjectKind, id: ArchiId },
  { description: 'A folder, concept, or view, by its Archi ID.' },
);
export type ObjectTarget = Static<typeof ObjectTarget>;

export const ModelTarget = Type.Object(
  { kind: Type.Literal('model') },
  { description: 'The model itself.' },
);
export type ModelTarget = Static<typeof ModelTarget>;

export const Target = Type.Union([ModelTarget, ObjectTarget], {
  description: 'The object that an operation changes.',
});
export type Target = Static<typeof Target>;

const Expected = Type.String({
  description:
    'The version of the target as the client read it. When the stored object has another ' +
    'version, the operation answers 409 ConflictingChange and changes nothing.',
});

export const RenameOperation = Type.Object(
  {
    type: Type.Literal('rename'),
    target: Target,
    name: Type.String({
      description: 'The new name; empty is allowed, as in Archi. Line breaks are kept.',
    }),
    expected: Expected,
  },
  {
    description:
      'Renames a concept, a view, a user folder, or the model (Archi: RenameCommandHandler). The ' +
      'top-level folders keep their names.',
  },
);

export const SetDocumentationOperation = Type.Object(
  {
    type: Type.Literal('setDocumentation'),
    target: ObjectTarget,
    documentation: Type.String({ description: 'The new documentation; empty removes it.' }),
    expected: Expected,
  },
  {
    description:
      "Changes the documentation of a concept, a view, or a folder (Archi's Main tab: " +
      'Change Documentation). The model has a purpose instead.',
  },
);

export const SetPurposeOperation = Type.Object(
  {
    type: Type.Literal('setPurpose'),
    purpose: Type.String({ description: 'The new purpose; empty removes it.' }),
    expected: Expected,
  },
  { description: "Changes the purpose of the model (Archi's model properties)." },
);

export const Operation = Type.Union(
  [RenameOperation, SetDocumentationOperation, SetPurposeOperation],
  { description: 'An edit of a model (ADR-0014).' },
);
export type Operation = Static<typeof Operation>;

export const OperationRequest = Type.Object({
  operation: Operation,
  dryRun: Type.Optional(
    Type.Boolean({
      description:
        'Validate what the operation would change, without writing it. A dry run is a POST ' +
        'because it computes.',
    }),
  ),
});
export type OperationRequest = Static<typeof OperationRequest>;

export const TargetVersion = Type.Object({ target: Target, version: Version });
export type TargetVersion = Static<typeof TargetVersion>;

export const OperationResult = Type.Object(
  {
    dryRun: Type.Boolean(),
    changed: Type.Boolean({
      description:
        'Whether the operation changes anything; an operation that does not is not written.',
    }),
    valid: Type.Boolean({
      description:
        'Whether the model after the operation conforms to the shapes. A write happens only when ' +
        'it does; a dry run reports it with the violations.',
    }),
    violations: Type.Array(Violation, { description: "HealthyData's SHACL violations, if any." }),
    versions: Type.Array(TargetVersion, {
      description: 'The versions of the objects that the operation changed, after it.',
    }),
    inverse: Operation,
    lastChange: Type.Optional(LastChange),
  },
  {
    description:
      'What an operation changed, its inverse for an undo, and the last change of the model.',
  },
);
export type OperationResult = Static<typeof OperationResult>;

export const Conflict = Type.Object({
  target: Target,
  expected: Type.String({ description: 'The version that the operation expected.' }),
  version: Type.String({ description: 'The version that the object has now.' }),
});
export type Conflict = Static<typeof Conflict>;

export const OperationErrorResponse = Type.Object(
  {
    ...ErrorResponse.properties,
    conflicts: Type.Optional(
      Type.Array(Conflict, {
        description: 'The objects that changed since the client read them (ConflictingChange).',
      }),
    ),
    violations: Type.Optional(
      Type.Array(Violation, { description: "HealthyData's SHACL violations (ValidationFailed)." }),
    ),
  },
  { description: 'The error shape of the app-api, with the details of a refused operation.' },
);
export type OperationErrorResponse = Static<typeof OperationErrorResponse>;
