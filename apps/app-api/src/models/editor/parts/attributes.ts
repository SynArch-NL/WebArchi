/**
 * The attributes of one object that its class decides, as operations of the editor (ADR-0014): the
 * access type, direction, and strength of a relationship, the type of a junction, the
 * specialization of a concept, the viewpoint and the connection router of a view, and the settings
 * of the Automatic Relationship Manager of a model.
 *
 * Archi sources (Archi's own code, MIT): the sections `AccessRelationshipSection`,
 * `AssociationRelationshipSection`, `InfluenceRelationshipSection`, and `JunctionTypeSection`, and
 * `SetProfileCommand` (at most one specialization).
 */

import {
  armSettingsOf,
  createObject,
  withArmSettings,
  type Feature,
  type ModelObject,
} from '@webarchi/core';

import type { Operation, Target } from '../../operations-contract.ts';
import type { Built, EditorContext } from '../context.ts';
import { OperationError } from '../errors.ts';
import { buildObjectEdit, type EditedObject, type ObjectChange } from '../object-edit.ts';
import { assertXmlText } from '../request-checks.ts';
import { checkProfile } from '../stored-checks.ts';

/** The operations that change such an attribute. */
type AttributeOperation = Extract<
  Operation,
  {
    readonly type:
      | 'setAccessType'
      | 'setDirected'
      | 'setStrength'
      | 'setSpecialization'
      | 'setViewpoint'
      | 'setConnectionRouter'
      | 'setJunctionType'
      | 'setArmSettings';
  }
>;

/** The access types of the operations and the read model, by their stored value. */
const ACCESS_VALUES = { write: 0, read: 1, access: 2, readWrite: 3 } as const;
type AccessName = keyof typeof ACCESS_VALUES;

const targetOf = (operation: AttributeOperation): Target =>
  operation.type === 'setArmSettings' ? { kind: 'model' } : operation.target;

/** The object with an attribute changed, with the inverse that sets it back. */
function changeAttribute(edited: EditedObject, operation: AttributeOperation): ObjectChange {
  const { object, values, old, requireClass, requireInterface } = edited;
  switch (operation.type) {
    case 'setAccessType': {
      requireClass('AccessRelationship', 'access type');
      const stored = typeof values.accessType === 'number' ? values.accessType : 0;
      const previous =
        (Object.keys(ACCESS_VALUES) as AccessName[]).find(
          (name) => ACCESS_VALUES[name] === stored,
        ) ?? 'write';
      return {
        changed: { ...object, accessType: ACCESS_VALUES[operation.accessType] } as ModelObject,
        inverse: (version) => ({
          type: 'setAccessType',
          target: operation.target,
          accessType: previous,
          expected: version,
        }),
      };
    }
    case 'setDirected': {
      requireClass('AssociationRelationship', 'direction');
      const previous = values.directed === true;
      return {
        changed: { ...object, directed: operation.directed } as ModelObject,
        inverse: (version) => ({
          type: 'setDirected',
          target: operation.target,
          directed: previous,
          expected: version,
        }),
      };
    }
    case 'setStrength': {
      requireClass('InfluenceRelationship', 'strength');
      assertXmlText(operation.strength, 'strength');
      const previous = old('strength');
      return {
        changed: { ...object, strength: operation.strength } as ModelObject,
        inverse: (version) => ({
          type: 'setStrength',
          target: operation.target,
          strength: previous,
          expected: version,
        }),
      };
    }
    case 'setSpecialization': {
      const [previous] = Array.isArray(values.profiles)
        ? (values.profiles as unknown[]).filter((id): id is string => typeof id === 'string')
        : [];
      return {
        changed: {
          ...object,
          profiles: operation.profile === undefined ? [] : [operation.profile],
        } as ModelObject,
        inverse: (version) => ({
          type: 'setSpecialization',
          target: operation.target,
          ...(previous === undefined ? {} : { profile: previous }),
          expected: version,
          restore: true,
        }),
      };
    }
    case 'setViewpoint': {
      requireClass('ArchimateDiagramModel', 'viewpoint');
      // A restore asks no installed viewpoint (issue #386), but its text is one that a model
      // file can hold, as every text.
      assertXmlText(operation.viewpoint, 'viewpoint');
      const previous = old('viewpoint');
      return {
        changed: { ...object, viewpoint: operation.viewpoint } as ModelObject,
        inverse: (version) => ({
          type: 'setViewpoint',
          target: operation.target,
          viewpoint: previous,
          expected: version,
          restore: true,
        }),
      };
    }
    case 'setConnectionRouter': {
      requireInterface('DiagramModel', 'connection router');
      const stored = values.connectionRouterType;
      const previous = stored === 1 || stored === 2 ? stored : 0;
      return {
        changed: {
          ...object,
          connectionRouterType: operation.connectionRouterType,
        } as ModelObject,
        inverse: (version) => ({
          type: 'setConnectionRouter',
          target: operation.target,
          connectionRouterType: previous,
          expected: version,
        }),
      };
    }
    case 'setJunctionType': {
      requireClass('Junction', 'junction type');
      const previous = values.type === 'or' ? 'or' : 'and';
      return {
        changed: {
          ...object,
          type: operation.junctionType === 'or' ? 'or' : '',
        } as ModelObject,
        inverse: (version) => ({
          type: 'setJunctionType',
          target: operation.target,
          junctionType: previous,
          expected: version,
        }),
      };
    }
    case 'setArmSettings': {
      // Stored as features of the model, in place of those of the settings.
      const features = (Array.isArray(values.features) ? values.features : []) as Feature[];
      const previous = armSettingsOf(features);
      return {
        changed: {
          ...object,
          features: withArmSettings(features, operation.settings, (name, value) =>
            createObject('Feature', { name, value }),
          ),
        } as ModelObject,
        inverse: (version) => ({
          type: 'setArmSettings',
          settings: {
            ...previous,
            newRelationsTypes: [...previous.newRelationsTypes],
            newReverseRelationsTypes: [...previous.newReverseRelationsTypes],
            hiddenRelationsTypes: [...previous.hiddenRelationsTypes],
          },
          expected: version,
        }),
      };
    }
  }
}

export function attributeEdits(context: EditorContext) {
  const { client, viewpoints } = context;

  /** Changes an attribute of one object. */
  function buildAttribute(
    model: string,
    modelId: string,
    operation: AttributeOperation,
    at: string,
  ): Promise<Built> {
    const target = targetOf(operation);
    return buildObjectEdit(context, { model, modelId, target, operation, at }, async (edited) => {
      const { object } = edited;

      // A restore, which the inverse of these is, puts back a value that was stored, which an
      // imported model may hold against the rules of a new edit (issue #386).
      if (operation.type === 'setSpecialization' && operation.profile !== undefined) {
        await checkProfile(
          client,
          model,
          operation.profile,
          object.eClass,
          operation.restore === true,
        );
      }
      if (
        operation.type === 'setViewpoint' &&
        operation.restore !== true &&
        operation.viewpoint !== '' &&
        object.eClass === 'ArchimateDiagramModel' &&
        !(await viewpoints()).includes(operation.viewpoint)
      ) {
        throw new OperationError(
          'UnknownViewpoint',
          `No viewpoint ${operation.viewpoint} is installed`,
        );
      }
      return changeAttribute(edited, operation);
    });
  }

  return { buildAttribute };
}
