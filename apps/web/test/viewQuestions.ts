// The questions of the edits of a view in the classic shell (`ViewEdits.ask`), of the Layered View over
// the view as it is stored (`layeredView.tsx`): the gesture that brings each, what it opens, and an answer
// with what that stores. For the tests of a question behind another tab (#573) and of two questions of one
// view (#619).

import { fireEvent, screen, within } from '@testing-library/react';
import type { Operation, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';

import type { Gate } from './gate.ts';
import { canvas, click, drag, point, pointIn, SECOND, THIRD } from './layeredView.tsx';
import { server } from './render.tsx';

/** The objects of Client and of ArchiSurance, and the connection that ends at the role beside Client. */
export const [CLIENT, ARCHISURANCE, SERVING] = ['4071', '4095', '4150'];

/** Takes a tool of the palette. */
export const useTool = (name: string | RegExp) => {
  fireEvent.click(
    within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', { name }),
  );
};
/** Draws with a tool of the palette, from Client to ArchiSurance unless other objects are given. */
const connectWith = (tool: string, from = CLIENT, to = ARCHISURANCE) => {
  useTool(tool);
  click(from);
  click(to);
};
/** Nests a service's object in another service's, for which ARM asks. */
export const nest = () => {
  const [from, to] = [pointIn(THIRD), pointIn(SECOND)];
  drag(THIRD, to.clientX - from.clientX + 10, to.clientY - from.clientY + 4);
};
/** Drags the end of a connection to the object of Client. */
const reconnect = () => {
  const line = () => canvas()?.querySelector(`[data-id="${SERVING}"] polyline`);
  const points = (line()?.getAttribute('points') ?? '')
    .split(' ')
    .map((pair) => pair.split(',').map(Number));
  const [first = [], second = []] = points;
  const middle = {
    clientX: ((first[0] ?? 0) + (second[0] ?? 0)) / 2,
    clientY: ((first[1] ?? 0) + (second[1] ?? 0)) / 2,
  };
  point('pointerdown', middle);
  point('pointerup', middle);
  const last = points.at(-1) ?? [];
  const to = pointIn(CLIENT);
  point('pointerdown', { clientX: last[0] ?? 0, clientY: last[1] ?? 0 });
  point('pointermove', { clientX: to.clientX + 20, clientY: to.clientY + 8 });
  point('pointerup', { clientX: to.clientX + 20, clientY: to.clientY + 8 });
};

/** A kind of question: how a gesture brings it, what it opens, and an answer with what it stores. */
export interface Kind {
  readonly name: string;
  readonly ask: () => void;
  readonly role: 'dialog' | 'menu';
  readonly title: string;
  readonly answer: readonly ['button' | 'menuitem', string];
  readonly stores: Operation['type'];
  /** Whether the edit that asks is under way, so that its view shows no read until the answer. */
  readonly keepsScene: boolean;
  /** Whether it comes once the relationships of Client are read (`holdClient`). */
  readonly ofClient: boolean;
}
export const ARM: Kind = {
  name: "ARM's question",
  ask: nest,
  role: 'dialog',
  title: 'New Relationship',
  answer: ['button', 'OK'],
  stores: 'compound',
  keepsScene: true,
  ofClient: false,
};
export const NEW_CONNECTION: Kind = {
  name: "Archi's New Connection question",
  ask: () => {
    connectWith('Association relation');
  },
  role: 'dialog',
  title: 'New Connection',
  answer: ['button', 'New'],
  stores: 'compound',
  keepsScene: false,
  ofClient: true,
};
export const MAGIC: Kind = {
  name: "the Magic Connector's menu",
  ask: () => {
    connectWith('Magic Connector');
  },
  role: 'menu',
  title: 'Magic Connector',
  answer: ['menuitem', 'Serves'],
  stores: 'compound',
  keepsScene: false,
  ofClient: true,
};
/** The menu between two services, whose relationships come apart from those of Client. */
export const MAGIC_OF_SERVICES: Kind = {
  ...MAGIC,
  ask: () => {
    connectWith('Magic Connector', SECOND, THIRD);
  },
  ofClient: false,
};
export const RECONNECT: Kind = {
  name: 'the warning before a reconnect',
  ask: reconnect,
  role: 'dialog',
  title: 'Reconnect',
  answer: ['button', 'Yes'],
  stores: 'reconnect',
  keepsScene: true,
  ofClient: false,
};
export const kinds: readonly Kind[] = [ARM, NEW_CONNECTION, MAGIC, RECONNECT];

/** An association between Client and ArchiSurance, as the relations of Client answer it. */
export const association = {
  relationship: {
    id: 'existing-association',
    kind: 'relationship',
    type: 'AssociationRelationship',
    name: '',
    label: 'Association relation',
    text: 'Association relation (Client - ArchiSurance)',
    usedInViews: false,
  },
  source: { id: '1337', kind: 'element', type: 'BusinessActor', name: 'Client', label: 'Client' },
  target: {
    id: '275',
    kind: 'element',
    type: 'BusinessActor',
    name: 'ArchiSurance',
    label: 'ArchiSurance',
  },
  direction: 'outgoing',
};

/** Answers the relationships of Client and ArchiSurance once a gate is opened: the association. */
export const holdClient = (reads: Gate) => {
  for (const [id, items] of [
    ['1337', [association]],
    ['275', []],
  ] as const) {
    server.use(
      http.get(`*/api/models/:modelId/concepts/${id}/relations`, async () => {
        await reads.passed;
        return HttpResponse.json({ items });
      }),
    );
  }
};
/**
 * Answers what the stored view does not know: a reconnect, whose dry run says that it moves others once
 * the gate is opened. Gives the types of all edits sent from now on, in their order.
 */
export const reconnects = (dryRun: Gate): readonly Operation['type'][] => {
  const sent: Operation['type'][] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.clone().json()) as OperationRequest;
      if (body.dryRun !== true) {
        sent.push(body.operation.type);
      }
      if (body.operation.type !== 'reconnect') {
        return undefined;
      }
      if (body.dryRun === true) {
        await dryRun.passed;
      }
      return HttpResponse.json({
        dryRun: body.dryRun === true,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
        affectedViews: ['another-view'],
      } satisfies OperationResult);
    }),
  );
  return sent;
};
