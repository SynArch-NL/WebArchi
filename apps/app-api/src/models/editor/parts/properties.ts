/**
 * The user properties of one object, as operations of the editor (ADR-0014): a property is named by
 * its place in the list, as keys may repeat.
 *
 * Archi source (Archi's own code, MIT): `UserPropertiesSection`.
 */

import type { ModelObject } from '@webarchi/core';

import type { Operation } from '../../operations-contract.ts';
import type { Built, EditorContext } from '../context.ts';
import { OperationError } from '../errors.ts';
import { buildObjectEdit, type EditedObject, type ObjectChange } from '../object-edit.ts';
import { assertXmlText } from '../request-checks.ts';

/** The operations on the property list of an object (Archi: UserPropertiesSection). */
type PropertyOperation = Extract<
  Operation,
  {
    readonly type:
      | 'addProperty'
      | 'setProperty'
      | 'removeProperty'
      | 'moveProperty'
      | 'sortProperties'
      | 'setProperties';
  }
>;

/** The order of keys when properties are sorted, as Archi's Collator sorts them. */
const KEY_ORDER = new Intl.Collator('en');

export interface PropertyItem {
  readonly key: string;
  readonly value: string;
}

/** The properties of an object as key and value. */
function propertiesOf(object: ModelObject): PropertyItem[] {
  const { properties } = object as { readonly properties?: unknown };
  return Array.isArray(properties)
    ? (properties as readonly Record<string, unknown>[]).map((item) => ({
        key: typeof item.key === 'string' ? item.key : '',
        value: typeof item.value === 'string' ? item.value : '',
      }))
    : [];
}

/** The object with the given properties. */
function withProperties(object: ModelObject, items: readonly PropertyItem[]): ModelObject {
  return {
    ...object,
    properties: items.map(({ key, value }) => ({ eClass: 'Property', key, value })),
  } as ModelObject;
}

function assertIndex(index: number, size: number, what: string): void {
  if (index >= size) {
    throw new OperationError(
      'InvalidIndex',
      `The ${what} ${String(index)} lies beyond the list of ${String(size)} properties`,
    );
  }
}

/** The object with its list of properties changed, with the inverse that sets it back. */
function changeProperties(edited: EditedObject, operation: PropertyOperation): ObjectChange {
  const { object, requireInterface } = edited;
  requireInterface('Properties', 'properties');
  switch (operation.type) {
    case 'addProperty': {
      assertXmlText(operation.key, 'key');
      assertXmlText(operation.value, 'value');
      const items = propertiesOf(object);
      const index = operation.index ?? items.length;
      assertIndex(index, items.length + 1, 'index');
      items.splice(index, 0, { key: operation.key, value: operation.value });
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'removeProperty',
          target: operation.target,
          index,
          expected: version,
        }),
      };
    }
    case 'setProperty': {
      const items = propertiesOf(object);
      assertIndex(operation.index, items.length, 'index');
      const previous = items[operation.index] ?? { key: '', value: '' };
      const key = operation.key ?? previous.key;
      const value = operation.value ?? previous.value;
      assertXmlText(key, 'key');
      assertXmlText(value, 'value');
      items[operation.index] = { key, value };
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'setProperty',
          target: operation.target,
          index: operation.index,
          key: previous.key,
          value: previous.value,
          expected: version,
        }),
      };
    }
    case 'removeProperty': {
      const items = propertiesOf(object);
      assertIndex(operation.index, items.length, 'index');
      const [removed] = items.splice(operation.index, 1);
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'addProperty',
          target: operation.target,
          index: operation.index,
          key: removed?.key ?? '',
          value: removed?.value ?? '',
          expected: version,
        }),
      };
    }
    case 'moveProperty': {
      const items = propertiesOf(object);
      assertIndex(operation.from, items.length, 'place');
      assertIndex(operation.to, items.length, 'place');
      const [moved] = items.splice(operation.from, 1);
      if (moved !== undefined) {
        items.splice(operation.to, 0, moved);
      }
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'moveProperty',
          target: operation.target,
          from: operation.to,
          to: operation.from,
          expected: version,
        }),
      };
    }
    case 'sortProperties':
    case 'setProperties': {
      const previous = propertiesOf(object);
      const items =
        operation.type === 'sortProperties'
          ? [...previous].sort((a, b) => KEY_ORDER.compare(a.key, b.key))
          : operation.properties.map(({ key, value }) => ({ key, value }));
      for (const { key, value } of items) {
        assertXmlText(key, 'key');
        assertXmlText(value, 'value');
      }
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'setProperties',
          target: operation.target,
          properties: previous,
          expected: version,
        }),
      };
    }
  }
}

export function propertyEdits(context: EditorContext) {
  /** Changes the list of properties of one object. */
  function buildProperties(
    model: string,
    modelId: string,
    operation: PropertyOperation,
    at: string,
  ): Promise<Built> {
    const { target } = operation;
    return buildObjectEdit(context, { model, modelId, target, operation, at }, (edited) =>
      changeProperties(edited, operation),
    );
  }

  return { buildProperties };
}
