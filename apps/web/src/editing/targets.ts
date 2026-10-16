// What an operation names (ADR-0014): the model, or a folder, concept, view, or diagram component
// by its Archi ID, with the version that the edit expects. A selected element or relationship is a
// concept; a selected object or connection of a view without a concept is a component.

import type { Operation } from '@webarchi/app-api-client';

/** The object that an operation changes, as the contract names it. */
export type Target = Extract<Operation, { type: 'rename' }>['target'];

/** Every object with a version: a target, or a specialization of the model. */
export type VersionedTarget = Target | Extract<Operation, { type: 'setProfile' }>['target'];

/** An object of the model as the workbench selects it. */
export interface Addressable {
  readonly id: string;
  readonly kind: string;
}

/** The target of a selected object, or nothing for what an operation cannot name. */
export function targetOf(object: Addressable): Target | undefined {
  switch (object.kind) {
    case 'model':
      return { kind: 'model' };
    case 'folder':
      return { kind: 'folder', id: object.id };
    case 'element':
    case 'relationship':
      return { kind: 'concept', id: object.id };
    case 'view':
      return { kind: 'view', id: object.id };
    case 'component':
      return { kind: 'component', id: object.id };
    default:
      return undefined;
  }
}
