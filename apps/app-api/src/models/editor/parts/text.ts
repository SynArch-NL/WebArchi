/**
 * The texts of one object, as operations of the editor (ADR-0014): its name, its documentation, the
 * text of a note, and the purpose of a model.
 *
 * Archi sources (Archi's own code, MIT): `RenameCommandHandler` (what can be renamed: no top-level
 * folder), the Main tab of the properties (`AbstractECorePropertySection`: name and
 * documentation), and `ArchimateModelSection` (purpose).
 */

import { isSubtypeOf, type ModelObject } from '@webarchi/core';

import type { Operation, Target } from '../../operations-contract.ts';
import type { Built, EditorContext } from '../context.ts';
import { describe, OperationError } from '../errors.ts';
import { buildObjectEdit, type EditedObject, type ObjectChange } from '../object-edit.ts';
import { assertXmlText } from '../request-checks.ts';

/** The operations that change a text of one object. */
type TextOperation = Extract<
  Operation,
  { readonly type: 'rename' | 'setDocumentation' | 'setContent' | 'setPurpose' }
>;

const targetOf = (operation: TextOperation): Target =>
  operation.type === 'setPurpose' ? { kind: 'model' } : operation.target;

/** The object with a text changed, with the inverse that sets it back. */
function changeText(edited: EditedObject, operation: TextOperation): ObjectChange {
  const { object, values, old, requireInterface } = edited;
  switch (operation.type) {
    case 'rename': {
      assertXmlText(operation.name, 'name');
      if (object.eClass === 'Folder' && values.type !== undefined && values.type !== 'user') {
        throw new OperationError(
          'FixedFolder',
          `The top-level folder ${describe(operation.target)} keeps its name`,
        );
      }
      if (isSubtypeOf(object.eClass, 'DiagramModelArchimateComponent')) {
        throw new OperationError(
          'NotApplicable',
          `${describe(operation.target)} shows a concept, whose name it takes: rename the concept`,
        );
      }
      if (object.eClass === 'DiagramModelReference') {
        throw new OperationError(
          'NotApplicable',
          `${describe(operation.target)} shows a view, whose name it takes: rename the view`,
        );
      }
      const previous = old('name');
      return {
        changed: { ...object, name: operation.name } as ModelObject,
        inverse: (version) => ({
          type: 'rename',
          target: operation.target,
          name: previous,
          expected: version,
        }),
      };
    }
    case 'setDocumentation': {
      requireInterface('Documentable', 'documentation');
      assertXmlText(operation.documentation, 'documentation');
      const previous = old('documentation');
      return {
        changed: { ...object, documentation: operation.documentation } as ModelObject,
        inverse: (version) => ({
          type: 'setDocumentation',
          target: operation.target,
          documentation: previous,
          expected: version,
        }),
      };
    }
    case 'setContent': {
      requireInterface('TextContent', 'text');
      assertXmlText(operation.content, 'content');
      const previous = old('content');
      return {
        changed: { ...object, content: operation.content } as ModelObject,
        inverse: (version) => ({
          type: 'setContent',
          target: operation.target,
          content: previous,
          expected: version,
        }),
      };
    }
    case 'setPurpose': {
      assertXmlText(operation.purpose, 'purpose');
      const previous = old('purpose');
      return {
        changed: { ...object, purpose: operation.purpose } as ModelObject,
        inverse: (version) => ({ type: 'setPurpose', purpose: previous, expected: version }),
      };
    }
  }
}

export function textEdits(context: EditorContext) {
  /** Changes a text of one object. */
  function buildText(
    model: string,
    modelId: string,
    operation: TextOperation,
    at: string,
  ): Promise<Built> {
    const target = targetOf(operation);
    return buildObjectEdit(context, { model, modelId, target, operation, at }, (edited) =>
      changeText(edited, operation),
    );
  }

  return { buildText };
}
