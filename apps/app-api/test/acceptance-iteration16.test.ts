// The acceptance of iteration 16 (workset 7): a file with an issue of every check of the validator
// and a warning of every kind imports with its warnings; its validation answers the issues of all
// eight checks, equal to those of the checks on the file; an edit that removes the illegal
// relationship and its undo change the next validation, which answers their last change; and a
// file that Archi's model checker refuses answers its model's name.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { VALIDATION_CHECKS, validateModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { ModelImportResponse } from '../src/models/contract.ts';
import type { OperationResult } from '../src/models/operations-contract.ts';
import type { ValidationResponse } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf } from './operations-app.ts';

/**
 * Two actors with one name, a role nested in one of them without a relationship, a node in a view
 * with the Organization viewpoint, an assignment from an actor to the node, a Junction with an
 * assignment in and a triggering out, and an empty view; saved by a later Archi, with an unknown
 * attribute, a value that cannot be read, and an image that the file does not hold.
 */
const MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Acceptance" id="a-model" version="99.0.0">
  <folder name="Business" id="a-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Client" id="a-client" color="red"/>
    <element xsi:type="archimate:BusinessActor" name="Client" id="a-client2"/>
    <element xsi:type="archimate:BusinessRole" name="Insurant" id="a-role"/>
  </folder>
  <folder name="Technology &amp; Physical" id="a-technology" type="technology">
    <element xsi:type="archimate:Node" name="Server" id="a-node"/>
  </folder>
  <folder name="Other" id="a-other" type="other">
    <element xsi:type="archimate:Junction" id="a-junction"/>
  </folder>
  <folder name="Relations" id="a-relations" type="relations">
    <element xsi:type="archimate:AssignmentRelationship" id="a-bogus" source="a-client" target="a-node"/>
    <element xsi:type="archimate:AssignmentRelationship" id="a-into" source="a-client2" target="a-junction"/>
    <element xsi:type="archimate:TriggeringRelationship" id="a-out" source="a-junction" target="a-role"/>
  </folder>
  <folder name="Views" id="a-views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="Main" id="a-main" viewpoint="organization">
      <child xsi:type="archimate:DiagramObject" id="a-client-object" archimateElement="a-client" imagePath="images/missing.png">
        <bounds x="24" y="24" width="300" height="200"/>
        <child xsi:type="archimate:DiagramObject" id="a-role-object" archimateElement="a-role">
          <bounds x="24" y="48" width="120" height="55"/>
        </child>
      </child>
      <child xsi:type="archimate:DiagramObject" id="a-client2-object" archimateElement="a-client2">
        <bounds x="360" y="24" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="a-node-object" archimateElement="a-node" lineWidth="abc">
        <bounds x="360" y="120" width="120" height="55"/>
      </child>
    </element>
    <element xsi:type="archimate:ArchimateDiagramModel" name="Empty" id="a-empty"/>
  </folder>
</archimate:model>
`;

const EDGE_CASES = new URL(
  '../../../packages/archimate-io/test/fixtures/archi-5.5/edge-cases.archimate',
  import.meta.url,
);

describe('the acceptance of iteration 16', { timeout: 30_000 }, () => {
  it('validates an imported model with an issue of every check, and again after an edit', async () => {
    const { app } = await operationsApp([]);
    const imported = await app.inject({
      method: 'POST',
      url: '/api/models/import?fileName=Acceptance.archimate',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from(MODEL),
    });
    expect(imported.statusCode, imported.body).toBe(201);
    const result = imported.json<ModelImportResponse>();
    // A warning of every kind, which the library shows before the model opens.
    expect(new Set(result.warnings.map((warning) => warning.code))).toEqual(
      new Set(['LaterModelVersion', 'UnknownFeature', 'IllegalValue', 'MissingImage']),
    );

    const validate = async () => {
      const response = await app.inject({ url: `/api/models/${result.id}/validation` });
      expect(response.statusCode).toBe(200);
      return response.json<ValidationResponse>();
    };
    const first = await validate();
    expect(new Set(first.issues.map((issue) => issue.check))).toEqual(new Set(VALIDATION_CHECKS));
    const file = loadArchimateFile(new TextEncoder().encode(MODEL)).model;
    expect(first.issues).toEqual(JSON.parse(JSON.stringify(validateModel(file))));
    expect(first.issues.map((issue) => `${issue.level} ${issue.check} ${issue.object.id}`)).toEqual(
      [
        'error invalidRelations a-bogus',
        'error invalidRelations a-into',
        'error invalidRelations a-out',
        'error junctions a-junction',
        'warning unusedElements a-junction',
        'warning unusedRelations a-bogus',
        'warning unusedRelations a-into',
        'warning unusedRelations a-out',
        'warning viewpoint a-node-object',
        'warning duplicateElements a-client',
        'warning duplicateElements a-client2',
        'advice emptyViews a-empty',
        'advice nesting a-role-object',
      ],
    );

    // Deleting the illegal assignment removes its issues from the next validation.
    const target = { kind: 'concept', id: 'a-bogus' } as const;
    const deleted = await operate(
      app,
      { type: 'delete', targets: [{ target, expected: await versionOf(app, target, result.id) }] },
      { modelId: result.id },
    );
    expect(deleted.statusCode, deleted.body).toBe(200);
    const second = await validate();
    expect(second.issues.some((issue) => issue.object.id === 'a-bogus')).toBe(false);
    expect(second.issues).toHaveLength(first.issues.length - 2);
    expect(second.lastChange?.operation).toBe('delete');

    // Its undo gives them back.
    const undone = await operate(app, deleted.json<OperationResult>().inverse, {
      modelId: result.id,
    });
    expect(undone.statusCode, undone.body).toBe(200);
    expect((await validate()).issues).toEqual(first.issues);
  });

  it("names the model that Archi's model checker refuses", async () => {
    const { app } = await operationsApp([]);
    const response = await app.inject({
      method: 'POST',
      url: '/api/models/import?fileName=edge-cases.archimate',
      headers: { 'content-type': 'application/octet-stream' },
      payload: readFileSync(EDGE_CASES),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ code: string; model: string }>()).toMatchObject({
      code: 'ModelCheckFailed',
      model: `Probe & <1> "q" 'a' é ☕ 𝄞`,
    });
  });
});
