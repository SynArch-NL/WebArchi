// Recorded by scripts/record-web-fixtures.mjs from the app-api of the smoke stack: the answers of
// operations on a copy of Archisurance, whose Archi IDs are the demo model's and whose versions
// are the copy's. Frozen: record again only deliberately. Do not edit.

import type {
  OperationErrorResponse,
  OperationResult,
  VersionsResponse,
} from '@webarchi/app-api-client';

/** Client renamed to "Client (renamed)", and the answer to its inverse. */
export const renameResult: OperationResult = {
  dryRun: false,
  changed: true,
  valid: true,
  violations: [],
  versions: [
    { target: { kind: 'concept', id: '1337' }, version: '726a6cb9ab90ccdcd046cc03a3cf25eb' },
  ],
  inverse: {
    type: 'rename',
    target: { kind: 'concept', id: '1337' },
    name: 'Client',
    expected: '726a6cb9ab90ccdcd046cc03a3cf25eb',
  },
  lastChange: {
    by: 'https://synarch.nl/id/actor/local',
    at: '2026-10-16T10:41:20.418Z',
    operation: 'rename',
  },
};

export const renameUndoResult: OperationResult = {
  dryRun: false,
  changed: true,
  valid: true,
  violations: [],
  versions: [
    { target: { kind: 'concept', id: '1337' }, version: '3335f9279ac63fb4df78cbd2ca936bc2' },
  ],
  inverse: {
    type: 'rename',
    target: { kind: 'concept', id: '1337' },
    name: 'Client (renamed)',
    expected: '3335f9279ac63fb4df78cbd2ca936bc2',
  },
  lastChange: {
    by: 'https://synarch.nl/id/actor/local',
    at: '2026-10-16T10:41:21.663Z',
    operation: 'rename',
  },
};

/** A rename of Client that expects an outdated version (409 ConflictingChange). */
export const conflictError: OperationErrorResponse = {
  statusCode: 409,
  message: 'concept 1337 has changed since it was read',
  method: 'POST',
  path: '/api/models/dcce828d-5ddb-44a6-8b45-490102e94597/operations',
  timestamp: '2026-10-16T10:41:21.892Z',
  code: 'ConflictingChange',
  conflicts: [
    {
      target: { kind: 'concept', id: '1337' },
      expected: 'an outdated version',
      version: '3335f9279ac63fb4df78cbd2ca936bc2',
    },
  ],
};

/** A rename of the Business folder (400 FixedFolder). */
export const fixedFolderError: OperationErrorResponse = {
  statusCode: 400,
  message: 'The top-level folder folder 8c90fdfa keeps its name',
  method: 'POST',
  path: '/api/models/dcce828d-5ddb-44a6-8b45-490102e94597/operations',
  timestamp: '2026-10-16T10:41:22.036Z',
  code: 'FixedFolder',
};

/** The dry run of a delete of Client, with its impact. */
export const deleteDryRun: OperationResult = {
  dryRun: true,
  changed: true,
  valid: true,
  violations: [],
  versions: [],
  inverse: {
    type: 'restore',
    targets: [{ kind: 'concept', id: '1337' }],
    objects: [
      {
        container: { kind: 'component', id: '4065' },
        object: {
          eClass: 'DiagramModelArchimateObject',
          id: '4071',
          name: '',
          features: [],
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: '4140',
              name: '',
              features: [],
              sourceConnections: [],
              targetConnections: [],
              properties: [],
              documentation: '',
              lineWidth: 1,
              textAlignment: 2,
              textPosition: 1,
              bendpoints: [],
              type: 0,
              source: '4071',
              target: '4072',
              archimateRelationship: '1381',
            },
          ],
          targetConnections: [],
          lineWidth: 1,
          textAlignment: 2,
          alpha: 255,
          children: [],
          textPosition: 0,
          imagePosition: 2,
          type: 0,
          bounds: { eClass: 'Bounds', x: 370, y: 43, width: 90, height: 40 },
          fillColor: '#ff8080',
          archimateElement: '1337',
        },
        position: 1,
      },
      {
        container: { kind: 'folder', id: 'fa63373b' },
        object: {
          eClass: 'BusinessActor',
          name: 'Client',
          id: '1337',
          features: [],
          documentation: '',
          properties: [],
          profiles: [],
        },
        position: 0,
      },
      {
        container: { kind: 'folder', id: '61671e51' },
        object: {
          eClass: 'AssignmentRelationship',
          name: '',
          id: '1381',
          features: [],
          documentation: '',
          properties: [],
          profiles: [],
          source: '1337',
          target: '1368',
        },
        position: 8,
      },
    ],
    targetPositions: { '4140': 2 },
    positions: { '4140': 0 },
  },
  impact: {
    concepts: [
      { id: '1337', type: 'BusinessActor', name: 'Client' },
      { id: '1381', type: 'AssignmentRelationship', name: '' },
    ],
    views: [],
    folders: [],
    components: [
      { id: '4071', type: 'DiagramModelArchimateObject' },
      { id: '4140', type: 'DiagramModelArchimateConnection' },
    ],
  },
};

/** A Business Actor created in the Actors folder, and the answer to its inverse. */
export const createResult: OperationResult = {
  dryRun: false,
  changed: true,
  valid: true,
  violations: [],
  versions: [
    {
      target: { kind: 'concept', id: 'id-recorded-actor' },
      version: '28b2bb5c87611033bc5b9384612e7a08',
    },
  ],
  inverse: {
    type: 'delete',
    targets: [
      {
        target: { kind: 'concept', id: 'id-recorded-actor' },
        expected: '28b2bb5c87611033bc5b9384612e7a08',
      },
    ],
  },
  lastChange: {
    by: 'https://synarch.nl/id/actor/local',
    at: '2026-10-16T10:41:22.242Z',
    operation: 'createElement',
  },
};

export const createUndoResult: OperationResult = {
  dryRun: false,
  changed: true,
  valid: true,
  violations: [],
  versions: [],
  inverse: {
    type: 'restore',
    targets: [{ kind: 'concept', id: 'id-recorded-actor' }],
    objects: [
      {
        container: { kind: 'folder', id: 'fa63373b' },
        object: {
          eClass: 'BusinessActor',
          name: 'Business Actor',
          id: 'id-recorded-actor',
          features: [],
          documentation: '',
          properties: [],
          profiles: [],
        },
        position: 30,
      },
    ],
    targetPositions: {},
    positions: {},
  },
  impact: {
    concepts: [{ id: 'id-recorded-actor', type: 'BusinessActor', name: 'Business Actor' }],
    views: [],
    folders: [],
    components: [],
  },
  lastChange: {
    by: 'https://synarch.nl/id/actor/local',
    at: '2026-10-16T10:41:22.541Z',
    operation: 'delete',
  },
};

/** The versions of Client, the Business folder, and a missing ID. */
export const versions: VersionsResponse = {
  items: [
    {
      target: { kind: 'concept', id: '1337' },
      version: '3335f9279ac63fb4df78cbd2ca936bc2',
      name: 'Client',
    },
    {
      target: { kind: 'folder', id: '8c90fdfa' },
      version: 'bdd0d3c98818b59438547ee9ccfd811f',
      name: 'Business',
    },
  ],
  missing: ['missing'],
};
