// The undo of an edit in a stored model that already breaks a rule of a new edit (issue #386;
// ADR-0014, "An inverse puts back what was stored, not what a new edit may give"). An imported file
// may hold what the rules of a new edit refuse: a junction whose relationships the relationship
// rules do not allow together, a plain connection between two elements, a diagram object inside
// the figure of a junction or at a negative place in its container, a size of 0, a specialization
// that is no specialization, a viewpoint that is not installed, an image that the file does not
// hold. An edit of such a model is accepted, and its inverse, which puts the stored value back, must
// be accepted too, and so must the redo. The model is imported from a file, so that the test shows
// that the import accepts what the inverses put back.

import { describe, expect, it } from 'vitest';

import type { ModelImportResponse } from '../src/models/contract.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
  Target,
} from '../src/models/operations-contract.ts';
import type { MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { RDF_TERMS } from '@webarchi/core';
import { operate, operationsApp, versionOf } from './operations-app.ts';

/**
 * A junction that an object triggers and that triggers a process, which the relationship rules do
 * not allow together (an object triggers no process); the junction's relationships shown in two
 * views; a plain connection from an actor to a process; a note inside the figure of the junction;
 * a note at a negative place in a group, with a width of 0; an actor with a specialization that is
 * no specialization and an image that the file does not hold; a figure with that image; and a
 * view with a viewpoint that is not installed.
 */
const MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Broken rules" id="model" version="5.0.0">
  <folder name="Business" id="business" type="business">
    <element xsi:type="archimate:BusinessObject" name="Object" id="object"/>
    <element xsi:type="archimate:BusinessProcess" name="Process" id="process"/>
    <element xsi:type="archimate:BusinessProcess" name="Other process" id="other-process"/>
    <element xsi:type="archimate:BusinessActor" name="Actor" id="actor" profiles="flagless"/>
  </folder>
  <folder name="Other" id="other" type="other">
    <element xsi:type="archimate:Junction" id="junction"/>
  </folder>
  <folder name="Relations" id="relations" type="relations">
    <element xsi:type="archimate:TriggeringRelationship" id="into-junction" source="object" target="junction"/>
    <element xsi:type="archimate:TriggeringRelationship" id="from-junction" source="junction" target="process"/>
  </folder>
  <folder name="Views" id="views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="Main" id="main" viewpoint="no-such-viewpoint">
      <child xsi:type="archimate:DiagramObject" id="object-figure" archimateElement="object">
        <bounds x="24" y="24" width="120" height="55"/>
        <sourceConnection xsi:type="archimate:Connection" id="into-line" source="object-figure" target="junction-figure" archimateRelationship="into-junction"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="junction-figure" targetConnections="into-line" archimateElement="junction">
        <bounds x="200" y="40" width="30" height="30"/>
        <sourceConnection xsi:type="archimate:Connection" id="from-line" source="junction-figure" target="process-figure" archimateRelationship="from-junction"/>
        <child xsi:type="archimate:Note" id="in-junction">
          <bounds x="2" y="2" width="20" height="20"/>
        </child>
      </child>
      <child xsi:type="archimate:DiagramObject" id="process-figure" targetConnections="from-line" archimateElement="process">
        <bounds x="300" y="24" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="other-process-figure" targetConnections="plain-line" archimateElement="other-process">
        <bounds x="300" y="200" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="actor-figure" archimateElement="actor" imagePath="images/missing.png">
        <bounds x="24" y="200" width="120" height="55"/>
        <sourceConnection xsi:type="archimate:DiagramModelConnection" id="plain-line" source="actor-figure" target="other-process-figure"/>
      </child>
      <child xsi:type="archimate:Note" id="note">
        <bounds x="500" y="200" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:Group" id="group" name="Group">
        <bounds x="24" y="400" width="300" height="200"/>
        <child xsi:type="archimate:Note" id="odd-note">
          <bounds x="-10" y="-20" width="0" height="55"/>
        </child>
      </child>
    </element>
    <element xsi:type="archimate:ArchimateDiagramModel" name="Second" id="second">
      <child xsi:type="archimate:DiagramObject" id="junction-figure-2" archimateElement="junction">
        <bounds x="24" y="24" width="30" height="30"/>
        <sourceConnection xsi:type="archimate:Connection" id="from-line-2" source="junction-figure-2" target="process-figure-2" archimateRelationship="from-junction"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="process-figure-2" targetConnections="from-line-2" archimateElement="process">
        <bounds x="200" y="24" width="120" height="55"/>
      </child>
    </element>
  </folder>
  <profile name="Flagless" id="flagless" conceptType="BusinessActor" specialization="false" imagePath="images/missing.png"/>
</archimate:model>
`;

const LAST_CHANGE: readonly string[] = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
];

/** The stored triples of the mapping, without their IDs and the model's last change. */
function stateOf(healthyData: MemoryHealthyData): string[] {
  return healthyData
    .stored()
    .filter(({ triple }) => !LAST_CHANGE.includes(triple.predicate))
    .map(({ triple }) => JSON.stringify(triple))
    .sort();
}

const concept = (id: string) => ({ kind: 'concept', id }) as const;
const component = (id: string) => ({ kind: 'component', id }) as const;

async function imported() {
  const { app, healthyData } = await operationsApp([]);
  const response = await app.inject({
    method: 'POST',
    url: '/api/models/import?fileName=Broken.archimate',
    headers: { 'content-type': 'application/octet-stream' },
    payload: Buffer.from(MODEL),
  });
  expect(response.statusCode, response.body).toBe(201);
  const { id } = response.json<ModelImportResponse>();
  const version = (target: Target) => versionOf(app, target, id);
  const profileVersion = async () =>
    (await app.inject({ url: `/api/models/${id}/versions?ids=flagless` })).json<{
      items: { version: string }[];
    }>().items[0]?.version ?? '';
  const send = (operation: Operation) => operate(app, operation, { modelId: id });
  return { healthyData, version, profileVersion, send };
}

/**
 * The edit, its undo, and its redo, each accepted: the undo leaves the stored model as it was
 * before the edit, and the redo as it was after it.
 */
async function undoAndRedo(
  healthyData: MemoryHealthyData,
  send: (operation: Operation) => ReturnType<typeof operate>,
  edit: Operation,
): Promise<OperationResult> {
  const before = stateOf(healthyData);
  const done = await send(edit);
  expect(done.statusCode, done.body).toBe(200);
  const result = done.json<OperationResult>();
  expect(result.changed).toBe(true);
  const edited = stateOf(healthyData);
  const undone = await send(result.inverse);
  expect(undone.statusCode, `${JSON.stringify(result.inverse)} answered ${undone.body}`).toBe(200);
  expect(stateOf(healthyData)).toEqual(before);
  const redo = undone.json<OperationResult>().inverse;
  const redone = await send(redo);
  expect(redone.statusCode, `${JSON.stringify(redo)} answered ${redone.body}`).toBe(200);
  expect(stateOf(healthyData)).toEqual(edited);
  return result;
}

/** The status and the code of a refusal. */
const refusal = (response: Awaited<ReturnType<typeof operate>>) =>
  `${String(response.statusCode)} ${response.json<OperationErrorResponse>().code}`;

describe(
  'the undo of an edit in a stored model that breaks a rule of a new edit',
  { timeout: 30_000 },
  () => {
    it('turns a relationship at the junction round and back', async () => {
      const { healthyData, version, send } = await imported();
      const result = await undoAndRedo(healthyData, send, {
        type: 'invertRelationships',
        targets: [
          { target: concept('from-junction'), expected: await version(concept('from-junction')) },
        ],
      });
      expect(result.inverse).toMatchObject({ type: 'setConnectionEnds', restore: true });
    });

    it('moves a relationship at the junction by a reconnect and back, with its connection in a view without the new concept', async () => {
      const { healthyData, version, send } = await imported();
      const result = await undoAndRedo(healthyData, send, {
        type: 'reconnect',
        target: component('from-line'),
        expected: await version(component('from-line')),
        end: 'source',
        component: 'other-process-figure',
      });
      // The view Second shows no other process, so its connection was deleted: the inverse puts the
      // ends back and restores it.
      expect(result.affectedViews).toEqual(['second']);
      expect(result.inverse).toMatchObject({
        type: 'compound',
        operations: [{ type: 'setConnectionEnds', restore: true }, { type: 'restore' }],
      });
    });

    it('moves a relationship into the junction by setConnectionEnds and back', async () => {
      const { healthyData, version, send } = await imported();
      const result = await undoAndRedo(healthyData, send, {
        type: 'setConnectionEnds',
        relationships: [
          {
            target: concept('into-junction'),
            expected: await version(concept('into-junction')),
            ends: { source: 'actor', target: 'junction' },
          },
        ],
        connections: [
          {
            target: component('into-line'),
            expected: await version(component('into-line')),
            ends: { source: 'actor-figure', target: 'junction-figure' },
            bendpoints: [],
          },
        ],
      });
      expect(result.inverse).toMatchObject({ type: 'setConnectionEnds', restore: true });
    });

    it('reconnects a plain connection between two elements and back', async () => {
      const { healthyData, version, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'reconnect',
        target: component('plain-line'),
        expected: await version(component('plain-line')),
        end: 'target',
        component: 'note',
      });
    });

    it('moves the bounds of a note at a negative place with a width of 0 and back', async () => {
      const { healthyData, version, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'setBounds',
        changes: [
          {
            target: component('odd-note'),
            expected: await version(component('odd-note')),
            bounds: { x: 10, y: 10, width: 120, height: 55 },
          },
        ],
      });
    });

    it('moves a note out of the figure of a junction and back', async () => {
      const { healthyData, version, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'reparentComponents',
        moves: [
          {
            target: component('in-junction'),
            expected: await version(component('in-junction')),
            container: { kind: 'view', id: 'main' },
            bounds: { x: 600, y: 24, width: 20, height: 20 },
          },
        ],
      });
    });

    it('moves a note at a negative place with a width of 0 out of its group and back', async () => {
      const { healthyData, version, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'reparentComponents',
        moves: [
          {
            target: component('odd-note'),
            expected: await version(component('odd-note')),
            container: { kind: 'view', id: 'main' },
            bounds: { x: 600, y: 300, width: 120, height: 55 },
          },
        ],
      });
    });

    it('takes a specialization that is no specialization away and gives it back', async () => {
      const { healthyData, version, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'setSpecialization',
        target: concept('actor'),
        expected: await version(concept('actor')),
      });
    });

    it('sets the viewpoint of a view whose viewpoint is not installed and back', async () => {
      const { healthyData, version, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'setViewpoint',
        target: { kind: 'view', id: 'main' },
        viewpoint: 'layered',
        expected: await version({ kind: 'view', id: 'main' }),
      });
    });

    it('takes an image that the model does not hold off a figure and puts it back', async () => {
      const { healthyData, version, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'setFormat',
        target: component('actor-figure'),
        formats: { imagePath: null },
        expected: await version(component('actor-figure')),
      });
    });

    it('takes an image that the model does not hold off a specialization and puts it back', async () => {
      const { healthyData, profileVersion, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'setProfile',
        target: { kind: 'profile', id: 'flagless' },
        imagePath: null,
        expected: await profileVersion(),
      });
    });

    it('deletes a specialization with an image that the model does not hold and restores it', async () => {
      const { healthyData, profileVersion, send } = await imported();
      await undoAndRedo(healthyData, send, {
        type: 'deleteProfile',
        target: { kind: 'profile', id: 'flagless' },
        expected: await profileVersion(),
      });
    });

    it('still refuses a new edit what a restore puts back', async () => {
      const { version, profileVersion, send } = await imported();
      const refused: Record<string, Operation> = {
        'ends that the relationship rules refuse': {
          type: 'setConnectionEnds',
          relationships: [
            {
              target: concept('into-junction'),
              expected: await version(concept('into-junction')),
              ends: { source: 'object', target: 'process' },
            },
          ],
          connections: [
            {
              target: component('into-line'),
              expected: await version(component('into-line')),
              ends: { source: 'object-figure', target: 'process-figure' },
              bendpoints: [],
            },
          ],
        },
        'a plain connection between two elements': {
          type: 'setConnectionEnds',
          relationships: [],
          connections: [
            {
              target: component('plain-line'),
              expected: await version(component('plain-line')),
              ends: { source: 'actor-figure', target: 'process-figure' },
              bendpoints: [],
            },
          ],
        },
        'a width of 0': {
          type: 'setBounds',
          changes: [
            {
              target: component('note'),
              expected: await version(component('note')),
              bounds: { x: 500, y: 200, width: 0, height: 55 },
            },
          ],
        },
        'a negative place in a group': {
          type: 'setBounds',
          changes: [
            {
              target: component('odd-note'),
              expected: await version(component('odd-note')),
              bounds: { x: -10, y: -20, width: 120, height: 55 },
            },
          ],
        },
        'a move to a negative place in a group': {
          type: 'reparentComponents',
          moves: [
            {
              target: component('note'),
              expected: await version(component('note')),
              container: component('group'),
              bounds: { x: -10, y: 10, width: 120, height: 55 },
            },
          ],
        },
        'a move with a width of 0': {
          type: 'reparentComponents',
          moves: [
            {
              target: component('note'),
              expected: await version(component('note')),
              container: component('group'),
              bounds: { x: 10, y: 10, width: 0, height: 55 },
            },
          ],
        },
        'a move into the figure of a junction': {
          type: 'reparentComponents',
          moves: [
            {
              target: component('note'),
              expected: await version(component('note')),
              container: component('junction-figure'),
              bounds: { x: 2, y: 2, width: 20, height: 20 },
            },
          ],
        },
        'a profile that is no specialization': {
          type: 'setSpecialization',
          target: concept('actor'),
          profile: 'flagless',
          expected: await version(concept('actor')),
        },
        'a viewpoint that is not installed': {
          type: 'setViewpoint',
          target: { kind: 'view', id: 'second' },
          viewpoint: 'no-such-viewpoint',
          expected: await version({ kind: 'view', id: 'second' }),
        },
        'an image that the model does not hold, on a figure': {
          type: 'setFormat',
          target: component('process-figure'),
          formats: { imagePath: 'images/missing.png' },
          expected: await version(component('process-figure')),
        },
        'an image that the model does not hold, on a specialization': {
          type: 'setProfile',
          target: { kind: 'profile', id: 'flagless' },
          imagePath: 'images/other-missing.png',
          expected: await profileVersion(),
        },
      };
      const answers: Record<string, string> = {};
      for (const [what, operation] of Object.entries(refused)) {
        answers[what] = refusal(await send(operation));
      }
      expect(answers).toEqual({
        'ends that the relationship rules refuse': '400 InvalidRelationship',
        'a plain connection between two elements': '400 InvalidConnection',
        'a width of 0': '400 InvalidObject',
        'a negative place in a group': '400 InvalidObject',
        'a move to a negative place in a group': '400 InvalidObject',
        'a move with a width of 0': '400 InvalidObject',
        'a move into the figure of a junction': '400 WrongContainer',
        'a profile that is no specialization': '400 NotApplicable',
        'a viewpoint that is not installed': '400 UnknownViewpoint',
        'an image that the model does not hold, on a figure': '404 ObjectNotFound',
        'an image that the model does not hold, on a specialization': '404 ObjectNotFound',
      });
    });

    it('still asks of a restore what keeps the model readable', async () => {
      const { version, send } = await imported();
      const fromJunction = async (ends: { source: string; target: string }) => ({
        target: concept('from-junction'),
        expected: await version(concept('from-junction')),
        ends,
      });
      const line = async (id: string, ends: { source: string; target: string }) => ({
        target: component(id),
        expected: await version(component(id)),
        ends,
        bendpoints: [],
      });
      const refused: Record<string, Operation> = {
        'an end that the model does not have': {
          type: 'setConnectionEnds',
          relationships: [await fromJunction({ source: 'nothing', target: 'process' })],
          connections: [],
          restore: true,
        },
        'an end that is a diagram object': {
          type: 'setConnectionEnds',
          relationships: [await fromJunction({ source: 'object-figure', target: 'process' })],
          connections: [],
          restore: true,
        },
        'a relationship at its own end': {
          type: 'setConnectionEnds',
          relationships: [await fromJunction({ source: 'from-junction', target: 'process' })],
          connections: [],
          restore: true,
        },
        'a connection of the relationship left out': {
          type: 'setConnectionEnds',
          relationships: [await fromJunction({ source: 'object', target: 'process' })],
          connections: [
            await line('from-line', { source: 'object-figure', target: 'process-figure' }),
          ],
          restore: true,
        },
        "a connection that does not show its relationship's ends": {
          type: 'setConnectionEnds',
          relationships: [await fromJunction({ source: 'object', target: 'process' })],
          connections: [
            await line('from-line', { source: 'actor-figure', target: 'process-figure' }),
            await line('from-line-2', { source: 'junction-figure-2', target: 'process-figure-2' }),
          ],
          restore: true,
        },
        'a connection end in another view': {
          type: 'setConnectionEnds',
          relationships: [],
          connections: [
            await line('from-line', { source: 'junction-figure-2', target: 'process-figure' }),
          ],
          restore: true,
        },
        'a note at an end of the connection of a relationship': {
          type: 'setConnectionEnds',
          relationships: [],
          connections: [await line('from-line', { source: 'note', target: 'process-figure' })],
          restore: true,
        },
        'a move into itself': {
          type: 'reparentComponents',
          moves: [
            {
              target: component('group'),
              expected: await version(component('group')),
              container: component('group'),
              bounds: { x: 2, y: 2, width: 100, height: 100 },
            },
          ],
          restore: true,
        },
        'a move into an object nested in it': {
          type: 'reparentComponents',
          moves: [
            {
              target: component('group'),
              expected: await version(component('group')),
              container: component('odd-note'),
              bounds: { x: 2, y: 2, width: 100, height: 100 },
            },
          ],
          restore: true,
        },
        'a move into an object of another view': {
          type: 'reparentComponents',
          moves: [
            {
              target: component('note'),
              expected: await version(component('note')),
              container: component('process-figure-2'),
              bounds: { x: 2, y: 2, width: 20, height: 20 },
            },
          ],
          restore: true,
        },
        'a move into a note': {
          type: 'reparentComponents',
          moves: [
            {
              target: component('in-junction'),
              expected: await version(component('in-junction')),
              container: component('note'),
              bounds: { x: 2, y: 2, width: 20, height: 20 },
            },
          ],
          restore: true,
        },
        'a specialization of another class': {
          type: 'setSpecialization',
          target: concept('object'),
          profile: 'flagless',
          expected: await version(concept('object')),
          restore: true,
        },
      };
      const answers: Record<string, string> = {};
      for (const [what, operation] of Object.entries(refused)) {
        answers[what] = refusal(await send(operation));
      }
      expect(answers).toEqual({
        'an end that the model does not have': '404 ObjectNotFound',
        'an end that is a diagram object': '404 ObjectNotFound',
        'a relationship at its own end': '400 InvalidRelationship',
        'a connection of the relationship left out': '400 InvalidRelationship',
        "a connection that does not show its relationship's ends": '400 InvalidRelationship',
        'a connection end in another view': '400 WrongContainer',
        'a note at an end of the connection of a relationship': '400 InvalidRelationship',
        'a move into itself': '400 IntoOwnSubtree',
        'a move into an object nested in it': '400 IntoOwnSubtree',
        'a move into an object of another view': '400 WrongContainer',
        'a move into a note': '400 WrongContainer',
        'a specialization of another class': '400 NotApplicable',
      });
    });

    it('refuses a restore a text that a model file cannot hold', async () => {
      const { version, profileVersion, send } = await imported();
      const view = { kind: 'view', id: 'main' } as const;
      const refused: Record<string, Operation> = {
        'a viewpoint with a control character': {
          type: 'setViewpoint',
          target: view,
          viewpoint: 'vp\u0001x',
          expected: await version(view),
          restore: true,
        },
        'a viewpoint with half of a surrogate pair': {
          type: 'setViewpoint',
          target: view,
          viewpoint: 'vp\uD800x',
          expected: await version(view),
          restore: true,
        },
        'the image path of a created specialization': {
          type: 'createProfile',
          id: 'new-profile',
          name: 'New',
          conceptType: 'BusinessActor',
          imagePath: 'images/\u0001.png',
          restore: true,
        },
        'the image path of a changed specialization': {
          type: 'setProfile',
          target: { kind: 'profile', id: 'flagless' },
          imagePath: 'images/\uD800.png',
          expected: await profileVersion(),
          restore: true,
        },
      };
      const answers: Record<string, string> = {};
      for (const [what, operation] of Object.entries(refused)) {
        answers[what] = refusal(await send(operation));
      }
      expect(answers).toEqual({
        'a viewpoint with a control character': '400 InvalidText',
        'a viewpoint with half of a surrogate pair': '400 InvalidText',
        'the image path of a created specialization': '400 InvalidText',
        'the image path of a changed specialization': '400 InvalidText',
      });
    });
  },
);
