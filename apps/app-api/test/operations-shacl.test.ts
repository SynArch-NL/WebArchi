// A sample of operations on Archisurance, with HealthyData in memory validating every write with
// the installed shapes as HealthyData does (shacl-engine, shapes and data in one graph), and the
// stored triples validated after every operation (#324). The other unit tests run without SHACL:
// a change that stores a broken model passes them, such as a delete that leaves a relationship
// whose source or target is gone. Here the store refuses it as the real one would, and what is
// stored conforms after each step.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel, type ModelObject } from '@webarchi/core';
import type { MemoryTriple, MemoryViolation } from '@webarchi/healthydata-client/testing';
import { shortForm, validateTriples } from '@webarchi/semantic-install/testing';
import { describe, expect, it } from 'vitest';

import type { OperationResult } from '../src/models/operations-contract.ts';
import { operate, operationsApp, versionOf, exists } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

/** The objects of Archisurance by their class. */
function objectsOf(className: string): ModelObject[] {
  const found: ModelObject[] = [];
  visitModel(archisurance, (object) => {
    if (object.eClass === className) {
      found.push(object);
    }
  });
  return found;
}

const idOf = (object: ModelObject | undefined) => (object as { id?: string } | undefined)?.id ?? '';
const [actor, role] = objectsOf('BusinessActor');
const [service] = objectsOf('BusinessService');
const folders = objectsOf('Folder');
const businessFolder = idOf(
  folders.find((folder) => (folder as { type?: string }).type === 'business'),
);
const userFolder = idOf(
  folders.find((folder) => ((folder as { type?: string }).type ?? 'user') === 'user'),
);

/** The violations of the stored triples with the installed shapes, as HealthyData reports them. */
async function violations(triples: readonly MemoryTriple[]): Promise<MemoryViolation[]> {
  return (await validateTriples(triples)).map((violation) => ({
    message: `${violation.constraint} ${violation.path ?? ''} (${shortForm(violation.sourceShape)})`,
    focusNode: violation.focusNode,
  }));
}

const concept = (id: string) => ({ kind: 'concept', id }) as const;

describe(
  'operations against HealthyData that validates with the shapes',
  { timeout: 120_000 },
  () => {
    it('store a model that conforms after every step, also a delete of a relationship that relationships start and end at', async () => {
      const { app, healthyData } = await operationsApp([['m1', archisurance]], {
        validate: violations,
      });
      const stored = () => healthyData.stored().map((item) => item.triple);
      const conforms = async (step: string) => {
        expect(await violations(stored()), step).toEqual([]);
      };
      const run = async (step: string, operation: Parameters<typeof operate>[1]) => {
        const response = await operate(app, operation);
        expect(response.statusCode, `${step}: ${response.body}`).toBe(200);
        await conforms(step);
        return response.json<OperationResult>();
      };
      await conforms('the import');

      await run('rename', {
        type: 'rename',
        target: concept(idOf(actor)),
        name: 'Customer, renamed',
        expected: await versionOf(app, concept(idOf(actor))),
      });
      await run('documentation', {
        type: 'setDocumentation',
        target: concept(idOf(role)),
        documentation: 'A role.',
        expected: await versionOf(app, concept(idOf(role))),
      });
      await run('property', {
        type: 'addProperty',
        target: concept(idOf(actor)),
        key: 'owner',
        value: 'Sales',
        expected: await versionOf(app, concept(idOf(actor))),
      });
      await run('element', {
        type: 'createElement',
        folder: businessFolder,
        elementType: 'BusinessActor',
        id: 'new-actor',
        name: 'Broker',
      });
      await run('move', {
        type: 'move',
        moves: [
          {
            target: concept('new-actor'),
            expected: await versionOf(app, concept('new-actor')),
            folder: userFolder,
          },
        ],
      });
      await run('relationship', {
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: 'new-actor',
        target: idOf(role),
        id: 'association',
      });
      // One relationship ends at the association, another starts at it.
      await run('relationship to a relationship', {
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: idOf(service),
        target: 'association',
        id: 'to-association',
      });
      await run('relationship from a relationship', {
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: 'association',
        target: idOf(actor),
        id: 'from-association',
      });

      const deleted = await run('delete of the relationship', {
        type: 'delete',
        targets: [
          {
            target: concept('association'),
            expected: await versionOf(app, concept('association')),
          },
        ],
      });
      for (const id of ['association', 'to-association', 'from-association']) {
        expect(await exists(app, concept(id)), id).toBe(false);
      }
      expect(await exists(app, concept('new-actor'))).toBe(true);

      await run('restore', deleted.inverse);
      for (const id of ['association', 'to-association', 'from-association']) {
        expect(await exists(app, concept(id)), id).toBe(true);
      }

      await run('delete of the element', {
        type: 'delete',
        targets: [
          { target: concept('new-actor'), expected: await versionOf(app, concept('new-actor')) },
        ],
      });
      for (const id of ['new-actor', 'association', 'to-association', 'from-association']) {
        expect(await exists(app, concept(id)), id).toBe(false);
      }
    });
  },
);
