// A second view beside the Layered View over its stored view (`layeredView.tsx`): the Actor Cooperation
// view with two of the same elements and a group, behind the other's tab or in front of it, with the
// messages of the workbench. For the tests of what one view does to the other one: a question of a view
// that is out of sight (#573), and the one line of the edits (#567).

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { expect } from 'vitest';

import * as fixtures from './fixtures/archisurance.ts';
import { conflictError } from './fixtures/operations.ts';
import type { Gate } from './gate.ts';
import { canvas, nextTask, open, openView } from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import type { StoredView } from './storedView.ts';

/** The second view, which has the same two elements and a group. */
export const OTHER = '4165';
export const [LAYERED_NAME, OTHER_NAME] = ['Layered View', 'Actor Cooperation view'];

const element = (id: string, concept: string, x: number) => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: concept,
  bounds: { eClass: 'Bounds', x, y: 240, width: 120, height: 55 },
});
/** Answers the second view, and the relationships of every concept once the gate is opened. */
export const secondView = (
  relations: Gate,
  ofClient: readonly unknown[] = [],
  groupName = 'Other group',
) => {
  const layered = fixtures.views['4056'];
  server.use(
    http.get(`*/api/models/:modelId/views/${OTHER}`, () =>
      HttpResponse.json({
        ...layered,
        view: {
          eClass: 'ArchimateDiagramModel',
          id: OTHER,
          name: OTHER_NAME,
          children: [
            {
              eClass: 'DiagramModelGroup',
              id: 'other-group',
              name: groupName,
              bounds: { eClass: 'Bounds', x: 40, y: 40, width: 400, height: 140 },
            },
            // In another colour, which the Format Painter takes along.
            { ...element('other-client', '1337', 40), fillColor: '#ffcc00' },
            element('other-archisurance', '275', 300),
          ],
        },
        views: [],
        labels: {},
        versions: { 'other-group': 'g-1', 'other-client': 'c-1', 'other-archisurance': 'a-1' },
      }),
    ),
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
      await relations.passed;
      return HttpResponse.json({ items: params.conceptId === '1337' ? ofClient : [] });
    }),
  );
};
/**
 * Answers the edits of the second view, as the stored view knows the Layered View alone, or refuses them;
 * gives them.
 */
export const answerOther = (refused = false): readonly Operation[] => {
  const sent: Operation[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.clone().json()) as OperationRequest;
      if (
        !JSON.stringify(operation).includes(`"${OTHER}"`) &&
        !JSON.stringify(operation).includes('"other-')
      ) {
        return undefined;
      }
      sent.push(operation);
      if (refused) {
        return HttpResponse.json(conflictError, { status: 409 });
      }
      return HttpResponse.json({
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: operation,
      } satisfies OperationResult);
    }),
  );
  return sent;
};
export const otherCanvas = () => document.querySelector(`[data-view="${OTHER}"] svg`);
/** Presses, moves, and releases the pointer in the second view. */
export const pointOther = (
  ...steps: readonly (readonly ['down' | 'move' | 'up', number, number])[]
) => {
  for (const [type, clientX, clientY] of steps) {
    otherCanvas()?.dispatchEvent(
      new PointerEvent(`pointer${type}`, {
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX,
        clientY,
      }),
    );
  }
};
/** Drags the group of the second view. */
export const dragOther = () => {
  pointOther(['down', 300, 120], ['move', 312, 132], ['up', 312, 132]);
};
/** Presses an element of the second view. */
export const clickOther = (x: number) => {
  pointOther(['down', x, 265], ['up', x, 265]);
};
/** Nests Client in ArchiSurance in the second view, for which ARM asks. */
export const nestOther = () => {
  pointOther(['down', 60, 250], ['move', 330, 256], ['up', 330, 256]);
};
export const tabs = () =>
  [...document.querySelectorAll('.dv-default-tab-content')].map((each) => each.textContent);
/** Shows the tab of a view by a press on it, as the user does. */
export const showTab = async (title: string, shown: () => Element | null) => {
  const tab = [...document.querySelectorAll<HTMLElement>('.dv-default-tab')].find((each) =>
    each.textContent.startsWith(title),
  );
  if (tab === undefined) {
    throw new Error(`No tab ${title}`);
  }
  fireEvent.pointerDown(tab);
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  await waitFor(() => {
    expect(shown()).not.toBeNull();
  });
};
export const showOther = () => showTab(OTHER_NAME, otherCanvas);
export const showLayered = () => showTab(LAYERED_NAME, canvas);
export const closeTab = (title: string) => {
  const tab = [...document.querySelectorAll('.dv-default-tab')].find((each) =>
    each.textContent.startsWith(title),
  );
  fireEvent.click(tab?.querySelector('.dv-default-tab-action') ?? document.body);
};
/** Opens both views, and shows the Layered View; `relations` lets the relationships be read. */
export const openBoth = async (
  relations: Gate,
  ofClient?: readonly unknown[],
): Promise<StoredView> => {
  const stored = await openView();
  secondView(relations, ofClient);
  await open(OTHER_NAME);
  await waitFor(() => {
    expect(otherCanvas()).not.toBeNull();
  });
  await showLayered();
  return stored;
};

/** The messages of the workbench; the Properties show their own elsewhere. */
export const messageElements = () => {
  const section = screen.queryByRole('region', { name: 'Messages' });
  return section === null ? [] : within(section).queryAllByRole('alert');
};
/** The message of a question that a view asks out of sight. */
export const asking = (view: string) =>
  messageElements().find((each) =>
    each.textContent.includes(`The view '${view}' asks a question.`),
  );
export const found = (view: string) =>
  waitFor(() => {
    const message = asking(view);
    if (message === undefined) {
      throw new Error(`No message of a question of ${view}`);
    }
    return message;
  });
export const messages = () => messageElements().map((each) => each.textContent);
/** Waits as long as a question would need to open. */
export const settle = async () => {
  await readsSettled();
  await act(nextTask);
};
