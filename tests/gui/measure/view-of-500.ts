// The generated model of a view of 500 objects, shared by the measurements of opening a view
// (`view-open.spec.ts`) and of a drag (`drag.spec.ts`): 20 groups that each hold 24 business
// processes in four rows, with 599 relationships between neighbours in a row, between rows, and
// between groups, as the synthetic view of the engine measurement of iteration 6. The model is
// imported into the smoke stack once, as `view-of-500-objects.archimate`, by whichever measurement
// runs first. The touch gestures' measurement may take a view of another number of groups, of 25
// objects each (`generatedViewModelId`, #271).

import { expect, type APIRequestContext } from '@playwright/test';

import { MUTATION_HEADERS } from '../auth.ts';

export const VIEW_OF_500_FILE = 'view-of-500-objects.archimate';
export const VIEW_OF_500 = 'id-view-500';

/** The number of objects in a generated view: the groups and their business processes. */
export const objectsOf = (groups: number, rows = 4, columns = 6) => groups * (rows * columns + 1);

/** The model, as Archi saves one: business processes, their relationships, and the view. */
export function generatedModel(groups = 20, rows = 4, columns = 6): string {
  const name = `A view of ${String(objectsOf(groups, rows, columns))} objects`;
  const elements: string[] = [];
  const relationships: string[] = [];
  const targets = new Map<string, string[]>();
  const connect = (type: string, id: string, source: string, target: string) => {
    relationships.push(
      `    <element xsi:type="archimate:${type}" id="r-${id}" source="c-${source}" target="c-${target}"/>`,
    );
    targets.set(target, [...(targets.get(target) ?? []), id]);
    return { id, source, target };
  };
  const connections = new Map<string, { id: string; source: string; target: string }[]>();
  const add = (connection: { id: string; source: string; target: string }) => {
    connections.set(connection.source, [...(connections.get(connection.source) ?? []), connection]);
  };
  const id = (group: number, row: number, column: number) =>
    `e-${String(group)}-${String(row)}-${String(column)}`;
  for (let group = 0; group < groups; group++) {
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const element = id(group, row, column);
        elements.push(
          `    <element xsi:type="archimate:BusinessProcess" name="Business Process ${String(group * 100 + row * 10 + column)}" id="c-${element}"/>`,
        );
        if (column + 1 < columns) {
          add(
            connect('TriggeringRelationship', `h-${element}`, element, id(group, row, column + 1)),
          );
        }
        if (row + 1 < rows && column % 2 === 0) {
          add(connect('FlowRelationship', `v-${element}`, element, id(group, row + 1, column)));
        }
      }
    }
    if (group + 1 < groups) {
      add(
        connect(
          'AssociationRelationship',
          `g-${String(group)}`,
          id(group, 0, 0),
          id(group + 1, 0, 0),
        ),
      );
    }
  }
  const children: string[] = [];
  for (let group = 0; group < groups; group++) {
    const x = (group % 5) * 900 + 20;
    const y = Math.floor(group / 5) * 420 + 20;
    children.push(
      `      <child xsi:type="archimate:Group" id="group-${String(group)}" name="Group ${String(group)}">`,
      `        <bounds x="${String(x)}" y="${String(y)}" width="860" height="400"/>`,
    );
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const element = id(group, row, column);
        const incoming = targets.get(element) ?? [];
        children.push(
          `        <child xsi:type="archimate:DiagramObject" id="${element}"${incoming.length > 0 ? ` targetConnections="${incoming.join(' ')}"` : ''} archimateElement="c-${element}">`,
          `          <bounds x="${String(20 + column * 140)}" y="${String(40 + row * 90)}" width="120" height="55"/>`,
          ...(connections.get(element) ?? []).map(
            (connection) =>
              `          <sourceConnection xsi:type="archimate:Connection" id="${connection.id}" source="${connection.source}" target="${connection.target}" archimateRelationship="r-${connection.id}"/>`,
          ),
          '        </child>',
        );
      }
    }
    children.push('      </child>');
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="${name}" id="id-model-500" version="5.0.0">`,
    '  <folder name="Strategy" id="id-strategy" type="strategy"/>',
    '  <folder name="Business" id="id-business" type="business">',
    ...elements,
    '  </folder>',
    '  <folder name="Application" id="id-application" type="application"/>',
    '  <folder name="Technology &amp; Physical" id="id-technology" type="technology"/>',
    '  <folder name="Motivation" id="id-motivation" type="motivation"/>',
    '  <folder name="Implementation &amp; Migration" id="id-implementation" type="implementation_migration"/>',
    '  <folder name="Other" id="id-other" type="other"/>',
    '  <folder name="Relations" id="id-relations" type="relations">',
    ...relationships,
    '  </folder>',
    '  <folder name="Views" id="id-views" type="diagrams">',
    `    <element xsi:type="archimate:ArchimateDiagramModel" name="${name}" id="${VIEW_OF_500}">`,
    ...children,
    '    </element>',
    '  </folder>',
    '</archimate:model>',
    '',
  ].join('\n');
}

/** The ID of the stored model, imported first when the smoke stack has none. */
export function viewOf500ModelId(request: APIRequestContext): Promise<string> {
  return generatedViewModelId(request);
}

/** The ID of the stored model of a view of that many groups, imported first when it is missing. */
export async function generatedViewModelId(
  request: APIRequestContext,
  groups = 20,
): Promise<string> {
  const file =
    groups === 20 ? VIEW_OF_500_FILE : `view-of-${String(objectsOf(groups))}-objects.archimate`;
  const list = (await (await request.get('/api/models')).json()) as {
    items: { id: string; source?: string }[];
  };
  const stored = list.items.find((item) => item.source === file);
  if (stored !== undefined) {
    return stored.id;
  }
  const response = await request.post(`/api/models/import?fileName=${file}`, {
    headers: {
      ...MUTATION_HEADERS,
      'content-type': 'application/octet-stream',
    },
    data: Buffer.from(generatedModel(groups), 'utf8'),
    timeout: 120_000,
  });
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { id: string }).id;
}
