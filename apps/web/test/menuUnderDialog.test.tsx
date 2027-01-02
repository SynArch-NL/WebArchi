// @vitest-environment happy-dom

// The Magic Connector's menu and a dialog that has nothing to do with it (#644): that of Delete from Model,
// the question of a view in an area beside this one, and the dialog of another panel. None of them takes part
// in the questions of the view (`oneQuestion.test.tsx`), and any of them can come while the menu is open, or
// before it. The menu waits until the dialog has gone, so the user answers both, and both edits are made.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import type * as DockviewModule from 'dockview-react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useBrowserDialogs } from './browserDialogs.ts';
import { gate } from './gate.ts';
import { canvas, choose, FIRST, host, nextTask, row, useLayeredView } from './layeredView.tsx';
import { server } from './render.tsx';
import {
  answerOther,
  LAYERED_NAME,
  nestOther,
  openBoth,
  OTHER_NAME,
  otherCanvas,
  settle,
  showLayered,
  showOther,
} from './secondView.ts';
import { ARM, MAGIC_OF_SERVICES as MAGIC, type Kind } from './viewQuestions.ts';

/** The dock of the workbench, to put a view in an area beside the other one, as a user drags its tab. */
const dock = vi.hoisted(() => ({ api: undefined as DockviewModule.DockviewApi | undefined }));
vi.mock('dockview-react', async (load) => {
  const actual = await load<typeof DockviewModule>();
  return {
    ...actual,
    DockviewReact: (props: DockviewModule.IDockviewReactProps) => (
      <actual.DockviewReact
        {...props}
        onReady={(event) => {
          dock.api = event.api;
          props.onReady(event);
        }}
      />
    ),
  };
});

useLayeredView();
useBrowserDialogs();
beforeEach(() => {
  dock.api = undefined;
});

const shown = ({ role, title }: Kind) => screen.queryByRole(role, { name: title });
const opens = ({ role, title }: Kind) => screen.findByRole(role, { name: title });
/** Presses an answer as the pointer does: a press outside a menu closes it. */
const press = async (kind: Kind) => {
  const [role, name] = kind.answer;
  const pressed = within(await opens(kind)).getByRole(role, { name });
  fireEvent.pointerDown(pressed);
  fireEvent.pointerUp(pressed);
  fireEvent.click(pressed);
};

/** Puts the two views in areas beside one another, both in sight. */
const showBeside = async () => {
  const panel = (title: string) => {
    const found = dock.api?.panels.find((each) => each.title === title);
    if (found === undefined) {
      throw new Error(`No panel ${title}`);
    }
    return found;
  };
  act(() => {
    panel(OTHER_NAME).api.moveTo({ group: panel(LAYERED_NAME).group, position: 'right' });
  });
  await waitFor(() => {
    expect(canvas()).not.toBeNull();
    expect(otherCanvas()).not.toBeNull();
  });
};

const DELETE: Pick<Kind, 'role' | 'title' | 'answer' | 'stores'> = {
  role: 'dialog',
  title: 'Delete',
  answer: ['button', 'Yes'],
  stores: 'delete',
};
/** The dialogs that take no part in the questions of the view, and whether the gesture comes first. */
const dialogs: readonly (Kind & { readonly isFirst?: boolean })[] = [
  {
    ...ARM,
    ...DELETE,
    name: 'the dialog of Delete from Model',
    ask: () => {
      void choose(FIRST, ['View menu', /^Delete from Model/]);
    },
  },
  // An edit asks in its turn, so one behind the Magic Connector's asks after that is answered.
  {
    ...ARM,
    name: 'the question of a view in an area beside this one',
    ask: nestOther,
    isFirst: true,
  },
  {
    ...ARM,
    ...DELETE,
    name: "the model tree's Delete",
    ask: () => {
      fireEvent.click(row(OTHER_NAME));
      fireEvent.keyDown(row(OTHER_NAME), { key: 'Delete', code: 'Delete' });
    },
  },
];

/**
 * Asks for the menu and for a dialog, and lets one of them come and then the other one. Gives the types of
 * the edits that are sent, in their order.
 */
const askBoth = async (dialog: (typeof dialogs)[number], menuFirst: boolean) => {
  const [ofMenu, ofDialog] = [gate(), gate()];
  const stored = await openBoth(ofDialog);
  answerOther();
  const sent: string[] = [];
  server.use(
    // The services are those of the menu; the two elements of the other view are what ARM asks about.
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
      const isOther = params.conceptId === '1337' || params.conceptId === '275';
      await (isOther ? ofDialog : ofMenu).passed;
      return HttpResponse.json({ items: [] });
    }),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation, dryRun } = (await request.clone().json()) as OperationRequest;
      if (dryRun !== true) {
        sent.push(operation.type);
      } else if (operation.type === 'delete') {
        await ofDialog.passed;
      }
      return undefined;
    }),
  );
  if (dialog.isFirst === true) {
    await showOther();
    dialog.ask();
    await showLayered();
  }
  MAGIC.ask();
  // The tool of the palette is put down first. Beside one another, each view shows a palette.
  await act(nextTask);
  await showBeside();
  if (dialog.isFirst !== true) {
    dialog.ask();
    await act(nextTask);
  }
  const [first, second] = menuFirst ? [ofMenu, ofDialog] : [ofDialog, ofMenu];
  first.open();
  await opens(menuFirst ? MAGIC : dialog);
  second.open();
  await opens(dialog);
  await settle();
  return { stored, sent };
};

describe('the menu of the Magic Connector and another dialog (#644)', () => {
  it.each(
    dialogs.flatMap((dialog) =>
      [true, false].map(
        (menuFirst) => [dialog.name, menuFirst ? 'after' : 'before', dialog, menuFirst] as const,
      ),
    ),
  )(
    '%s that comes %s the menu is answered, and then the menu',
    async (_name, _when, dialog, menuFirst) => {
      const { stored, sent } = await askBoth(dialog, menuFirst);
      expect(shown(dialog)).not.toBeNull();
      expect(shown(MAGIC)).toBeNull();
      await press(dialog);
      const menu = await opens(MAGIC);
      expect(shown(dialog)).toBeNull();
      expect(menu.contains(document.activeElement)).toBe(true);
      await press(MAGIC);
      await waitFor(() => {
        expect([...sent].sort()).toEqual([MAGIC.stores, dialog.stores].sort());
      });
      await waitFor(() => {
        expect(stored.statuses.filter((status) => status !== 200)).toEqual([]);
      });
      if (menuFirst) {
        expect(document.activeElement).toBe(host());
      }
    },
  );
});
