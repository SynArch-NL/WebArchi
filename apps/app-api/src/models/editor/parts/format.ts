/**
 * The formats of one object, as operations of the editor (ADR-0014): the figure, colours, font, and
 * image of a diagram component, its label expression, and the appearance defaults of a model.
 *
 * Archi sources (Archi's own code, MIT): the format sections of the properties, whose filters and
 * the UI providers' `shouldExposeFeature` decide which component has a format, and
 * `LabelRendererSection`.
 */

import {
  FORMAT_NAMES,
  LABEL_EXPRESSION,
  appearanceDefaultsOf,
  appearanceDefaultsProblem,
  componentKindOf,
  createObject,
  formatValueProblem,
  hasFormat,
  hasLabelExpression,
  putFeature,
  readFormat,
  withAppearanceDefaults,
  writeFormats,
  type ComponentKind,
  type Feature,
  type Formats as CoreFormats,
  type ModelObject,
} from '@webarchi/core';
import { resourceIri } from '@webarchi/model-rdf';

import { classOf } from '../../deletion.ts';
import type { Operation, Target } from '../../operations-contract.ts';
import type { Built, EditorContext } from '../context.ts';
import { describe, OperationError } from '../errors.ts';
import { buildObjectEdit, type EditedObject, type ObjectChange } from '../object-edit.ts';
import { assertXmlText } from '../request-checks.ts';
import { checkImage } from '../stored-checks.ts';

/** The operations that change how one object is drawn. */
type FormatOperation = Extract<
  Operation,
  { readonly type: 'setFormat' | 'setLabelExpression' | 'setAppearanceDefaults' }
>;

const targetOf = (operation: FormatOperation): Target =>
  operation.type === 'setAppearanceDefaults' ? { kind: 'model' } : operation.target;

/** What a component or folder is, for a message: its class, with that of its concept. */
function kindName(kind: ComponentKind): string {
  if (kind.legend === true) {
    return 'legend';
  }
  return kind.conceptType === undefined ? kind.eClass : `${kind.eClass} of a ${kind.conceptType}`;
}

/** The object with a format changed, with the inverse that sets it back. */
function changeFormat(
  edited: EditedObject,
  operation: FormatOperation,
  /** What a diagram component is, with the class of its concept, for its formats. */
  kind: ComponentKind,
): ObjectChange {
  const { target, object, values } = edited;
  switch (operation.type) {
    case 'setFormat': {
      // Archi's sections show a format only for the components that have it (their filters
      // and the UI providers' shouldExposeFeature), and offer only the values it takes.
      const formats = operation.formats as CoreFormats;
      const names = FORMAT_NAMES.filter((name) => name in formats);
      // The schema leaves out names that are not formats, which may leave none.
      if (names.length === 0) {
        throw new OperationError('InvalidFormat', 'The operation names no format');
      }
      for (const name of names) {
        // A text of a format (a font, an image path) is stored as every other text: one that
        // an .archimate file cannot hold would not come back from an export.
        const formatValue: unknown = formats[name];
        if (typeof formatValue === 'string') {
          assertXmlText(formatValue, name);
        }
        if (!hasFormat(kind, name)) {
          throw new OperationError(
            'NotApplicable',
            `${describe(target)} is a ${kindName(kind)}, which has no ${name}`,
          );
        }
        const problem = formatValueProblem(kind, name, formats[name]);
        if (problem !== undefined) {
          throw new OperationError('InvalidFormat', problem);
        }
      }
      // A stored value that no control offers, which an imported file may hold, is set back
      // as its default: the inverse takes only values that the formats take.
      const previous = Object.fromEntries(
        names.map((name) => {
          const value = readFormat(values, kind, name);
          return [
            name,
            formatValueProblem(kind, name, value) === undefined
              ? value
              : readFormat({}, kind, name),
          ];
        }),
      );
      return {
        changed: writeFormats({ ...object }, kind, formats),
        inverse: (version) => ({
          type: 'setFormat',
          target: operation.target,
          formats: previous,
          expected: version,
          restore: true,
        }),
      };
    }
    case 'setLabelExpression': {
      if (!hasLabelExpression(kind)) {
        throw new OperationError(
          'NotApplicable',
          `${describe(target)} is a ${kindName(kind)}, which has no label expression`,
        );
      }
      assertXmlText(operation.expression, 'label expression');
      const features = (Array.isArray(values.features) ? values.features : []) as Feature[];
      const previous = features.find((feature) => feature.name === LABEL_EXPRESSION)?.value ?? '';
      return {
        changed: {
          ...object,
          features: putFeature(features, LABEL_EXPRESSION, operation.expression, ''),
        } as ModelObject,
        inverse: (version) => ({
          type: 'setLabelExpression',
          target: operation.target,
          expression: previous,
          expected: version,
        }),
      };
    }
    case 'setAppearanceDefaults': {
      const problem = appearanceDefaultsProblem(operation.defaults);
      if (problem !== undefined) {
        throw new OperationError('InvalidFormat', problem);
      }
      // Stored as features of the model, in place of those of the defaults.
      const features = (Array.isArray(values.features) ? values.features : []) as Feature[];
      const previous = appearanceDefaultsOf(features);
      return {
        changed: {
          ...object,
          features: withAppearanceDefaults(features, operation.defaults, (name, value) =>
            createObject('Feature', { name, value }),
          ),
        } as ModelObject,
        inverse: (version) => ({
          type: 'setAppearanceDefaults',
          defaults: {
            ...previous,
            fillColours: { ...previous.fillColours },
            figures: { ...previous.figures },
          },
          expected: version,
        }),
      };
    }
  }
}

export function formatEdits(context: EditorContext) {
  const { client } = context;

  /** Changes a format of one object. */
  function buildFormat(
    model: string,
    modelId: string,
    operation: FormatOperation,
    at: string,
  ): Promise<Built> {
    const target = targetOf(operation);
    return buildObjectEdit(context, { model, modelId, target, operation, at }, async (edited) => {
      const { object, values } = edited;

      // A component's formats depend on the class of the concept it shows (a junction, a
      // grouping), and an image that it shows is one that the model holds.
      const conceptId =
        target.kind === 'component' &&
        (operation.type === 'setFormat' || operation.type === 'setLabelExpression')
          ? ((object as { archimateElement?: string; archimateRelationship?: string })
              .archimateElement ??
            (object as { archimateRelationship?: string }).archimateRelationship)
          : undefined;
      const conceptType =
        conceptId === undefined
          ? undefined
          : classOf(await client.triplesOfSubject(resourceIri(model, 'concept', conceptId)))?.[0];
      if (
        operation.type === 'setFormat' &&
        operation.restore !== true &&
        typeof operation.formats.imagePath === 'string'
      ) {
        await checkImage(client, model, operation.formats.imagePath);
      }
      return changeFormat(edited, operation, componentKindOf(values, conceptType));
    });
  }

  return { buildFormat };
}
