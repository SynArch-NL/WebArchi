// A synthetic view for the performance measurement of the spike (development plan, iteration 6):
// 500 objects, 20 groups that each hold 24 elements in four rows, with relationships between
// neighbours in a row, between rows, and between groups. Deterministic, so every run measures the
// same view.

import type { SceneConcept, ViewConnection, ViewInput, ViewNode } from '@webarchi/notation';

const ELEMENT_TYPES = [
  'BusinessProcess',
  'BusinessService',
  'BusinessRole',
  'ApplicationComponent',
];

export interface SyntheticView {
  readonly view: ViewInput;
  readonly concepts: ReadonlyMap<string, SceneConcept>;
  /** The group whose drag moves the most: 24 nested elements and their connections. */
  readonly dragGroup: string;
  /** An element in that group with connections inside and outside it. */
  readonly dragElement: string;
}

export function syntheticView(groups = 20, rows = 4, columns = 6): SyntheticView {
  const concepts = new Map<string, SceneConcept>();
  const children: ViewNode[] = [];
  const connection = (id: string, source: string, target: string, type: string): ViewConnection => {
    concepts.set(`r-${id}`, { type, name: '' });
    return {
      eClass: 'DiagramModelArchimateConnection',
      id,
      source,
      target,
      archimateRelationship: `r-${id}`,
    };
  };
  const perRow = 5;
  for (let group = 0; group < groups; group++) {
    const gx = (group % perRow) * 900;
    const gy = Math.floor(group / perRow) * 420;
    const elements: ViewNode[] = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const id = `e-${String(group)}-${String(row)}-${String(column)}`;
        const type = ELEMENT_TYPES[(row + column) % ELEMENT_TYPES.length] ?? 'BusinessProcess';
        concepts.set(`c-${id}`, {
          type,
          name: `${type.replace(/([a-z])([A-Z])/g, '$1 $2')} ${String(group * 100 + row * 10 + column)}`,
        });
        const sourceConnections: ViewConnection[] = [];
        if (column + 1 < columns) {
          sourceConnections.push(
            connection(
              `h-${id}`,
              id,
              `e-${String(group)}-${String(row)}-${String(column + 1)}`,
              'TriggeringRelationship',
            ),
          );
        }
        if (row + 1 < rows && column % 2 === 0) {
          sourceConnections.push(
            connection(
              `v-${id}`,
              id,
              `e-${String(group)}-${String(row + 1)}-${String(column)}`,
              'ServingRelationship',
            ),
          );
        }
        elements.push({
          eClass: 'DiagramModelArchimateObject',
          id,
          archimateElement: `c-${id}`,
          bounds: { x: 20 + column * 140, y: 40 + row * 90, width: 120, height: 55 },
          sourceConnections,
        });
      }
    }
    // A relationship from this group to the next one, between their first elements.
    const first = elements[0];
    if (first !== undefined && group + 1 < groups) {
      elements[0] = {
        ...first,
        sourceConnections: [
          ...(first.sourceConnections ?? []),
          connection(
            `x-${String(group)}`,
            first.id,
            `e-${String(group + 1)}-0-0`,
            'FlowRelationship',
          ),
        ],
      };
    }
    children.push({
      eClass: 'DiagramModelGroup',
      id: `g-${String(group)}`,
      name: `Group ${String(group)}`,
      bounds: { x: gx, y: gy, width: 880, height: 400 },
      textAlignment: 1,
      children: elements,
    });
  }
  return {
    view: { id: 'synthetic', children },
    concepts,
    dragGroup: 'g-6',
    dragElement: 'e-6-1-2',
  };
}
