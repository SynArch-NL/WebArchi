// @vitest-environment happy-dom

// The Magic Connector's menu and another question that has nothing to do with it (#644): the dialog of
// Delete from Model, the question of a view in an area beside this one, which is a dialog or the same menu,
// and the dialog of another panel. None of them takes part in the questions of the view
// (`oneQuestion.test.tsx`), and any of them can come while the menu is open, or before it. They show one
// after the other, so the user answers both, and both edits are made. Over the dialog of an import, which
// stays until its edit is stored behind the menu's, the menu shows at once.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult } from '@webarchi/app-api-client';
import type * as DockviewModule from 'dockview-react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { openCsvImport, openModelImport } from '../src/exchange/exchangeDialogs.ts';
import { useBrowserDialogs } from './browserDialogs.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import {
  canvas,
  choose,
  FIRST,
  host,
  nextTask,
  openView,
  row,
  useLayeredView,
} from './layeredView.tsx';
import { server } from './render.tsx';
import {
  answerOther,
  clickOther,
  LAYERED_NAME,
  nestOther,
  openBoth,
  OTHER,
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
/** Presses as the pointer does: a press outside a menu closes it. */
const pressOn = (pressed: Element) => {
  fireEvent.pointerDown(pressed);
  fireEvent.pointerUp(pressed);
  fireEvent.click(pressed);
};
const press = async (kind: Kind) => {
  const [role, name] = kind.answer;
  pressOn(within(await opens(kind)).getByRole(role, { name }));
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

describe('the menus of the Magic Connector of two views beside one another (#644)', () => {
  /** Draws with the Magic Connector between the two elements of the other view, beside this one. */
  const drawInOther = () => {
    const palettes = (around: HTMLElement | null): HTMLElement[] => {
      const found =
        around === null ? [] : within(around).queryAllByRole('complementary', { name: 'Palette' });
      return found.length > 0 || around === null ? found : palettes(around.parentElement);
    };
    const [palette] = palettes(document.querySelector<HTMLElement>(`[data-view="${OTHER}"]`));
    fireEvent.click(
      within(palette ?? document.body).getByRole('button', { name: 'Magic Connector' }),
    );
    clickOther(60);
    clickOther(330);
  };
  const menus = () => screen.queryAllByRole('menu', { name: MAGIC.title });

  it.each(['this view', 'the other one'])(
    'the one of %s comes first, and then the other one',
    async (first) => {
      const [ofThis, ofOther] = [gate(), gate()];
      const stored = await openBoth(ofOther);
      const other = answerOther();
      const sent: string[] = [];
      server.use(
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
          const isOther = params.conceptId === '1337' || params.conceptId === '275';
          await (isOther ? ofOther : ofThis).passed;
          return HttpResponse.json({ items: [] });
        }),
        http.post('*/api/models/:modelId/operations', async ({ request }) => {
          const { operation, dryRun } = (await request.clone().json()) as OperationRequest;
          if (dryRun !== true) {
            sent.push(operation.type);
          }
          return undefined;
        }),
      );
      MAGIC.ask();
      await act(nextTask);
      await showBeside();
      drawInOther();
      await act(nextTask);
      const isThisFirst = first === 'this view';
      (isThisFirst ? ofThis : ofOther).open();
      const menu = await opens(MAGIC);
      (isThisFirst ? ofOther : ofThis).open();
      await settle();
      expect(menus()).toEqual([menu]);
      await press(MAGIC);
      await waitFor(() => {
        expect(menus()).toHaveLength(1);
      });
      const next = await opens(MAGIC);
      expect(next).not.toBe(menu);
      expect(next.contains(document.activeElement)).toBe(true);
      await press(MAGIC);
      await waitFor(() => {
        expect(sent).toEqual(['compound', 'compound']);
      });
      expect(other).toHaveLength(1);
      expect(menus()).toEqual([]);
      await waitFor(() => {
        expect(stored.statuses.filter((status) => status !== 200)).toEqual([]);
      });
    },
  );
});

describe('the menu of the Magic Connector and an import that waits behind its edit (#644)', () => {
  /**
   * Draws with the Magic Connector, and imports a file before the menu comes, or has the menu come while
   * the dialog of the import still asks. Gives the dialog, which waits, and the types of the edits that are
   * sent, in their order.
   */
  const importBehind = async (
    openImport: typeof openCsvImport,
    name: string,
    menuFirst = false,
  ) => {
    const reads = gate();
    await openView();
    const sent: string[] = [];
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', async () => {
        await reads.passed;
        return HttpResponse.json({ items: [] });
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation, dryRun } = (await request.clone().json()) as OperationRequest;
        if (dryRun !== true) {
          sent.push(operation.type);
        }
        return operation.type !== 'importCsv' && operation.type !== 'importModel'
          ? undefined
          : HttpResponse.json({
              dryRun: false,
              changed: true,
              valid: true,
              violations: [],
              versions: [],
              inverse: operation,
              importLog: [],
            } satisfies OperationResult);
      }),
    );
    MAGIC.ask();
    await act(nextTask);
    act(() => {
      openImport(fixtures.MODEL_ID, 'Archisurance');
    });
    const dialog = screen.getByRole('dialog');
    const input = dialog.querySelector('input[type="file"]') ?? dialog;
    fireEvent.change(input, { target: { files: [new File(['"ID"'], name)] } });
    if (menuFirst) {
      reads.open();
      await settle();
      expect(shown(MAGIC)).toBeNull();
    }
    pressOn(within(dialog).getByRole('button', { name: 'Import' }));
    await within(dialog).findByText('Importing…');
    if (!menuFirst) {
      await act(nextTask);
      expect(shown(MAGIC)).toBeNull();
      reads.open();
    }
    return { dialog, sent };
  };
  const imports = [
    ['importCsv', openCsvImport, 'my-elements.csv'],
    ['importModel', openModelImport, 'other.archimate'],
  ] as const;

  it.each(
    imports.flatMap(
      (each) =>
        [
          ['that came after Import', ...each, false],
          ['that waited for it to be pressed', ...each, true],
        ] as const,
    ),
  )(
    'the menu %s lies over the dialog of %s, and both are stored',
    async (_when, type, openImport, name, menuFirst) => {
      const { dialog, sent } = await importBehind(openImport, name, menuFirst);
      const menu = await opens(MAGIC);
      // What lies outside the dialog is inert.
      expect(dialog.contains(menu)).toBe(true);
      expect(menu.contains(document.activeElement)).toBe(true);
      expect(sent).toEqual([]);
      await press(MAGIC);
      await waitFor(() => {
        expect(sent).toEqual([MAGIC.stores, type]);
      });
      await waitFor(() => {
        expect(dialog.isConnected).toBe(false);
      });
    },
  );

  it.each(imports)('%s: an Escape ends the menu alone, and the import goes on', async (...each) => {
    const [type, openImport, name] = each;
    const { dialog, sent } = await importBehind(openImport, name);
    await opens(MAGIC);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(shown(MAGIC)).toBeNull();
    await waitFor(() => {
      expect(sent).toEqual([type]);
    });
    await waitFor(() => {
      expect(dialog.isConnected).toBe(false);
    });
  });
});
