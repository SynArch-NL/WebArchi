// The edits that read first what they expect, or a file (#567), each as the user asks for it in the
// workbench over the view as it is stored (`layeredView.tsx`), with what it reads held: for the tests of
// the line of the edits (`lineOfEdits.test.tsx`) and of the sign-out (`signOutEdits.test.tsx`).

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';

import { closeFindReplace } from '../src/model/findReplace.ts';
import { gate } from './gate.ts';
import {
  click,
  closeView,
  host,
  nextTask,
  open,
  point,
  pointIn,
  row,
  tellChange,
  THIRD,
} from './layeredView.tsx';
import { refused } from './mocks/handlers.ts';
import { readsSettled, server } from './render.tsx';
import { LAYERED, type StoredView } from './storedView.ts';
import { CLIENT } from './viewQuestions.ts';

/** Lets what was held go on, answered or refused. */
export type GoOn = (how: 'answered' | 'refused') => void;

/** Holds what a gesture reads, and has the app-api answer it, or refuse it, once it is let go. */
export const hold = (
  method: 'get' | 'post',
  path: string,
  answer: () => Response | undefined,
  /** Of the operations, only those of this type. */
  type?: string,
): GoOn => {
  const held = gate();
  let isRefused = false;
  server.use(
    http[method](`*/api/models/:modelId/${path}`, async ({ request }) => {
      if (type !== undefined && !(await request.clone().text()).includes(`"type":"${type}"`)) {
        return undefined;
      }
      await held.passed;
      return isRefused ? refused(503, 'Unavailable', 'It starts') : answer();
    }),
  );
  return (how) => {
    isRefused = how === 'refused';
    held.open();
  };
};

export interface ReadsFirst {
  readonly name: string;
  /** What the view has before it. */
  readonly given?: (stored: StoredView) => Promise<void>;
  /** Asks for the edit, whose reads are held until the answer is called. */
  readonly start: () => Promise<GoOn>;
  readonly stores: Operation['type'];
  /** It is an edit of the view, and goes when a refusal of one before it takes the view back. */
  readonly inView?: boolean;
  /** Takes away the control that it was asked for in. */
  readonly leave: () => void | Promise<void>;
  /**
   * The limits of what it waits for, in seconds, when it has its place and is handed over once it is ready:
   * an Undo behind it then waits as well, and no gesture in a view is built on that.
   */
  readonly limits?: readonly number[];
}

const settled = async () => {
  for (let task = 0; task < 20; task += 1) {
    await act(nextTask);
  }
};
const asStored = () => undefined;
/** The Layered View as the find of the model tree and the versions of what a replace renames give it. */
const VIEW = { id: LAYERED, kind: 'view', name: 'Layered View', text: 'Layered View', path: [] };
const versions = () =>
  HttpResponse.json({
    items: [{ target: { kind: 'view', id: LAYERED }, version: 'v', name: VIEW.name }],
    missing: [],
  });
/** Replaces "Layered", or "Client" in the view, by a button of the dialog, opened on the tree or the view. */
export const replaceIn = async (part: HTMLElement, button: string) => {
  fireEvent.keyDown(part, { key: 'f', ctrlKey: true });
  const dialog = within(await screen.findByRole('dialog', { name: 'Find/Replace' }));
  const find = part === host() ? 'Client' : 'Layered';
  fireEvent.change(dialog.getByLabelText('Find:'), { target: { value: find } });
  fireEvent.change(dialog.getByLabelText('Replace With:'), { target: { value: 'Another' } });
  fireEvent.click(dialog.getByRole('button', { name: button }));
};
/** Types another name in the field of a rename, and enters it. */
export const typeName = (field: HTMLElement) => {
  fireEvent.change(field, { target: { value: 'Another name' } });
  fireEvent.keyDown(field, { key: 'Enter' });
};
/** Opens the editor of Client's name over the view, which reads the element. */
export const editLabel = async () => {
  click(CLIENT);
  await settled();
  const goOn = hold('get', 'concepts/:conceptId', asStored);
  fireEvent.keyDown(host(), { key: 'F2' });
  await settled();
  return goOn;
};
/** Presses a key with Ctrl on a row of the model tree. */
const pressOn = (name: string, key: string) => {
  fireEvent.click(row(name));
  for (const type of ['keyDown', 'keyUp'] as const) {
    fireEvent[type](row(name), { key, code: `Key${key.toUpperCase()}`, ctrlKey: true });
  }
};
/** Moves Client to another folder in the model tree, by a cut and a paste. */
export const moveClient = async () => {
  for (const folder of ['Business', 'Actors']) {
    await open(folder);
  }
  await waitFor(() => {
    row('Client');
  });
  pressOn('Client', 'x');
  const goOn = hold('get', 'versions', asStored);
  pressOn('Functions', 'v');
  return goOn;
};
/** Types a documentation for Client and Insurant, which it selects, in the Properties, and leaves the field. */
export const documentBoth = async () => {
  click(CLIENT);
  for (const type of ['pointerdown', 'pointerup']) {
    point(type, { ...pointIn('4072'), shiftKey: true });
  }
  await readsSettled();
  const goOn = hold('get', 'versions', asStored);
  const field = await screen.findByLabelText<HTMLTextAreaElement>('Documentation:');
  fireEvent.change(field, { target: { value: 'What both do.' } });
  fireEvent.blur(field);
  return goOn;
};
/** Drops a file as the image of Client, whose image is its own. */
export const dropImage = async () => {
  click(CLIENT);
  await settled();
  fireEvent.click(await screen.findByRole('tab', { name: 'Image' }));
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const file = new File([new Uint8Array(signature)], 'a.png', { type: 'image/png' });
  fireEvent.drop(await screen.findByTestId('image-preview'), {
    dataTransfer: { files: [file], types: ['Files'] },
  });
};
export const ownImage = async (stored: StoredView) => {
  stored.byAnother.change(CLIENT, {
    features: [{ eClass: 'Feature', name: 'imageSource', value: '1' }],
  });
  tellChange('setFormat');
  await readsSettled();
};
const closeFind = () => {
  act(closeFindReplace);
};
/** Selects another object than the edit is of, which the Properties then show. */
const selectAnother = async () => {
  click(THIRD);
  await settled();
};

export const READ_FIRST: readonly ReadsFirst[] = [
  {
    name: 'a Replace All in the view',
    start: async () => {
      const goOn = hold('get', `views/${LAYERED}`, asStored);
      await replaceIn(host(), 'Replace All');
      return goOn;
    },
    stores: 'rename',
    inView: true,
    leave: closeView,
  },
  {
    name: 'a Replace in the view',
    start: async () => {
      click(CLIENT);
      await settled();
      const goOn = hold('get', `views/${LAYERED}`, asStored);
      await replaceIn(host(), 'Replace');
      return goOn;
    },
    stores: 'rename',
    inView: true,
    leave: closeView,
  },
  {
    name: 'a Replace All in the model tree, which finds first',
    start: async () => {
      hold('get', 'versions', versions)('answered');
      const goOn = hold('get', 'find', () => HttpResponse.json({ matches: [VIEW], total: 1 }));
      await replaceIn(row('Layered View'), 'Replace All');
      return goOn;
    },
    stores: 'rename',
    leave: closeFind,
  },
  {
    name: 'a Replace in the model tree',
    start: async () => {
      const goOn = hold('get', 'versions', versions);
      await replaceIn(row('Layered View'), 'Replace');
      return goOn;
    },
    stores: 'rename',
    leave: closeFind,
  },
  {
    name: 'a rename in place',
    start: async () => {
      const goOn = await editLabel();
      typeName(screen.getByRole('textbox', { name: 'Label' }));
      return goOn;
    },
    stores: 'rename',
    inView: true,
    leave: closeView,
  },
  {
    name: 'a rename in the model tree',
    start: async () => {
      const goOn = hold('get', 'versions', versions);
      fireEvent.keyDown(row('Layered View'), { key: 'F2' });
      typeName(await screen.findByRole('textbox', { name: 'New name' }));
      return goOn;
    },
    stores: 'rename',
    leave: selectAnother,
  },
  {
    name: 'a move in the model tree',
    start: moveClient,
    stores: 'move',
    leave: selectAnother,
  },
  {
    name: 'a documentation of two objects in the Properties',
    start: documentBoth,
    stores: 'compound',
    leave: selectAnother,
  },
  {
    name: 'an image from a file',
    given: ownImage,
    start: async () => {
      // The model holds its bytes already.
      const known = {
        dryRun: true,
        changed: false,
        valid: true,
        versions: [],
        image: 'images/a.png',
      };
      const goOn = hold('post', 'operations', () => HttpResponse.json(known), 'addImage');
      await dropImage();
      return goOn;
    },
    stores: 'setFormat',
    leave: selectAnother,
    // The file, and the dry run that uploads it.
    limits: [10, 60],
  },
];
