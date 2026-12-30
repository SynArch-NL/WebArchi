// @vitest-environment happy-dom

// The edits that wait on the page when the user signs out (#612; ADR-0016, "A sign-out holds once the
// app-api has answered it"): behind another one in the command stack or in the order of their view, or
// for what they read first. The session ends after them, and fifteen seconds after the click at the
// latest. The app-api here refuses an edit that comes after the end. When one is not stored, or not known
// to be, the sign-in screen says so, as the screens of the edit are gone. What the user has not entered or
// confirmed is no edit. What a field holds that the sign-out leaves, and what is typed for several objects,
// is in `leaving.test.tsx`.

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { closeFindReplace } from '../src/model/findReplace.ts';
import { ASK_AGAIN_MS } from '../src/session/Leaving.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { useBrowserDialogs } from './browserDialogs.ts';
import { failReads, notes, returnToWindow } from './failingReads.ts';
import { ADMIN_PASSWORD, session } from './fixtures/session.ts';
import { gate } from './gate.ts';
import { useHeldTimers } from './heldTimers.ts';
import {
  click,
  drag,
  drop,
  editElsewhere,
  FIRST,
  host,
  nextTask,
  openView,
  pointIn,
  row,
  SECOND,
  THIRD,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { refused } from './mocks/handlers.ts';
import { notices } from './notices.ts';
import { dropImage, editLabel, ownImage, READ_FIRST, replaceIn } from './readFirst.ts';
import { server } from './render.tsx';
import { LAYERED, type StoredView } from './storedView.ts';
import { endUnderWay } from './underWay.ts';
import { ARM, holdClient, MAGIC, NEW_CONNECTION } from './viewQuestions.ts';

const USER_KEY = 'webarchi.session.user';

useLayeredView();
useBrowserDialogs();
// What a test that failed leaves is over before the next one, which else waits for it.
afterEach(async () => {
  act(closeFindReplace);
  await endUnderWay();
});
/** The fifteen seconds of the wait for the edits, of a try, and between two tries. */
const { timers, pass } = useHeldTimers(ASK_AGAIN_MS);

/**
 * The Layered View of a signed-in user, with what the app-api gets from here on: the edits by their type,
 * one that comes after the end of the session, which it refuses, with `late` before it, and each `end`.
 */
const signedIn = async () => {
  const stored = await openView((workbench) => <SessionGate>{workbench}</SessionGate>);
  const got: string[] = [];
  let over = false;
  const end = () => {
    got.push('end');
    if (over) {
      return refused(401, 'Unauthenticated', 'Sign in first');
    }
    over = true;
    return new HttpResponse(null, { status: 204 });
  };
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.clone().json()) as OperationRequest;
      got.push(over ? `late ${operation.type}` : operation.type);
      return over ? refused(401, 'Unauthenticated', 'Sign in first') : undefined;
    }),
    http.delete('*/api/session', end),
    http.post('*/api/session/end-all', end),
  );
  return { stored, got };
};

/** Lets what is answered go on, and what it draws show; it waits for no read, as a test holds some. */
const settled = async () => {
  for (let task = 0; task < 20; task += 1) {
    await act(nextTask);
  }
};
const choose = async (entry = 'Sign Out') => {
  fireEvent.click(screen.getByRole('button', { name: /^Signed in as / }));
  fireEvent.click(screen.getByRole('menuitem', { name: entry }));
  await settled();
};
/** Signs in with the password on the sign-in screen, as the user or as `who`. */
const signInAgain = async (who = session) => {
  server.use(
    http.post('*/api/session', () => HttpResponse.json(who)),
    http.get('*/api/session', () => HttpResponse.json(who)),
  );
  fireEvent.change(screen.getByLabelText('E-mail address'), { target: { value: who.user.email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: ADMIN_PASSWORD } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('button', { name: `Signed in as ${who.user.displayName}` });
  await settled();
};
const another = { ...session, user: { ...session.user, id: 'other', displayName: 'Another' } };
const signInShows = () => screen.queryByRole('heading', { name: 'Sign in' }) !== null;
const signInScreen = () => screen.findByRole('heading', { name: 'Sign in' });
const waitsForChange = () => screen.queryByText(/A change of yours is still being stored/) !== null;
/** Whether the sign-in screen says that an edit may not be stored. */
const tells = () =>
  screen.queryByText(
    'Your last changes may not all be stored. Check them after you sign in again.',
  ) !== null;

/** Holds the reads of a path of the model, which `answer` then answers, or whatever else does. */
const holdReads = (path: string, answer?: () => Response) => {
  const reads = gate();
  server.use(
    http.get(`*/api/models/:modelId/${path}`, async () => {
      await reads.passed;
      return answer?.();
    }),
  );
  return reads;
};
/** Holds the relationships of every concept, which a drop and a nesting read first. */
const holdRelationships = (answer: () => Response = () => HttpResponse.json({ items: [] })) =>
  holdReads('concepts/:conceptId/relations', answer);
const unavailable = () => refused(503, 'Unavailable', 'It starts');
const fillOf = (stored: StoredView, id: string): Operation => {
  const { target, expected } = stored.boundsAsStored(id);
  return { type: 'setFormat', target, formats: { fillColor: '#ff0000' }, expected };
};
/** Fills an object by an edit from outside the view, as the Properties make it. */
const fill = (stored: StoredView, id: string) => {
  editElsewhere(fillOf(stored, id));
};
/** Drags an object, whose answer is held, and fills another one, which waits for it. */
const fillBehindDrag = async (stored: StoredView) => {
  const answer = stored.holdAnswer('setBounds');
  drag(THIRD, 10, 5);
  await settled();
  fill(stored, FIRST);
  await settled();
  return answer;
};
const dropOnService = () => {
  drop('1337', pointIn(SECOND));
};

describe('an edit that waits when the user signs out goes out before the session ends (#612)', () => {
  describe.each(['Sign Out', 'Sign Out Everywhere'])('by %s', (entry) => {
    it.each([
      {
        what: 'one behind another in the command stack',
        ask: fillBehindDrag,
        stores: ['setBounds', 'setFormat'],
      },
      {
        what: 'one behind a drop in its view, and the drop, which reads the relationships',
        ask: () => {
          const reads = holdRelationships();
          dropOnService();
          drag(THIRD, 10, 5);
          return reads;
        },
        stores: ['addComponents', 'setBounds'],
      },
      {
        what: 'an Undo behind the edit that it undoes',
        ask: async (stored: StoredView) => {
          const answer = stored.holdAnswer('setBounds');
          drag(THIRD, 10, 5);
          await settled();
          undo();
          return answer;
        },
        stores: ['setBounds', 'setBounds'],
      },
      {
        what: 'an Undo that waits in the view',
        ask: () => {
          const reads = holdRelationships();
          dropOnService();
          undo();
          return reads;
        },
        stores: ['addComponents', 'delete'],
      },
    ])('$what', async ({ ask, stores }) => {
      const { stored, got } = await signedIn();
      const held = await ask(stored);
      await choose(entry);
      expect(got).not.toContain('end');
      expect(screen.queryByRole('tree')).toBeNull();
      expect(waitsForChange()).toBe(true);
      held.open();
      await signInScreen();
      expect(got).toEqual([...stores, 'end']);
      expect(stored.statuses).toEqual(stores.map(() => 200));
      expect(tells()).toBe(false);
      expect(timers.size).toBe(0);
    });
  });

  it('and with none the end is asked for at once', async () => {
    const { got } = await signedIn();
    await choose();
    expect(got).toEqual(['end']);
    expect(signInShows()).toBe(true);
    expect(tells()).toBe(false);
  });

  it('for fifteen seconds: then the session ends, and what comes late is refused and told', async () => {
    const { stored, got } = await signedIn();
    const answer = await fillBehindDrag(stored);
    await choose();
    expect(got).toEqual(['setBounds']);
    pass();
    await settled();
    expect(got).toEqual(['setBounds', 'end']);
    // The answer to the drag still has to come, as before the end was asked for.
    expect(signInShows()).toBe(false);
    expect(waitsForChange()).toBe(true);
    answer.open();
    await signInScreen();
    // The end is asked for once more after each change that had no answer yet.
    expect(got.filter((each) => each !== 'end')).toEqual(['setBounds', 'late setFormat']);
    expect(tells()).toBe(true);
  });

  it('for no longer when what one reads first gets no answer: it is given up and told', async () => {
    const { got } = await signedIn();
    holdRelationships();
    dropOnService();
    await choose();
    expect(got).toEqual([]);
    pass();
    await signInScreen();
    await settled();
    expect(got).toEqual(['end']);
    expect(tells()).toBe(true);
  });

  it('once: a sign-out that fails after it is asked for again without another wait', async () => {
    const { stored, got } = await signedIn();
    const answer = await fillBehindDrag(stored);
    server.use(http.delete('*/api/session', unavailable, { once: true }));
    await choose();
    pass();
    await screen.findByRole('heading', { name: 'You are still signed in' });
    expect(got).toEqual(['setBounds']);
    pass();
    await settled();
    expect(got).toEqual(['setBounds', 'end']);
    answer.open();
    await signInScreen();
  });

  it('unless another tab signs out first: nothing more is sent here, and the sign-in screen tells', async () => {
    const { stored, got } = await signedIn();
    const answer = await fillBehindDrag(stored);
    await choose();
    server.use(http.get('*/api/session', () => refused(401, 'Unauthenticated', 'Sign in first')));
    await elsewhere(undefined);
    expect(signInShows()).toBe(true);
    answer.open();
    await waitFor(() => {
      expect(tells()).toBe(true);
    });
    await settled();
    expect(got).toEqual(['setBounds']);
    expect(timers.size).toBe(0);
  });
});

describe('what an edit reads first holds a sign-out from the word of the user on (#612)', () => {
  it.each(READ_FIRST)('$name is stored', async ({ given, start, stores }) => {
    const { stored, got } = await signedIn();
    await given?.(stored);
    const goOn = await start();
    await settled();
    await choose();
    expect(got).toEqual([]);
    expect(waitsForChange()).toBe(true);
    goOn('answered');
    await signInScreen();
    await settled();
    expect(got).toEqual([stores, 'end']);
    expect(stored.statuses).toEqual([200]);
    expect(tells()).toBe(false);
  });

  it.each(READ_FIRST)('$name is told when what it reads is refused', async ({ given, start }) => {
    const { stored, got } = await signedIn();
    await given?.(stored);
    const goOn = await start();
    await settled();
    await choose();
    expect(got).toEqual([]);
    goOn('refused');
    await signInScreen();
    await settled();
    expect(got).toEqual(['end']);
    expect(tells()).toBe(true);
  });

  it('a Replace All in a view that has frozen is told at once, and holds nothing', async () => {
    const { stored, got } = await signedIn();
    // The drag gets no answer, and the read of the view that would tell what it left is held.
    stored.loseAnswer('setBounds');
    const again = holdReads(`views/${LAYERED}`);
    drag(THIRD, 10, 5);
    await settled();
    await replaceIn(host(), 'Replace All');
    await settled();
    expect(notices()).toContainEqual(expect.stringContaining('it takes no change until then'));
    await choose();
    again.open();
    await signInScreen();
    expect(got).toEqual(['setBounds', 'end']);
  });
});

describe('what the user has not entered or confirmed is no edit (#612)', () => {
  it('a name that is not changed holds no sign-out, although its editor reads the concept', async () => {
    const { got } = await signedIn();
    const goOn = await editLabel();
    expect(screen.getByRole('textbox', { name: 'Label' })).toBeTruthy();
    await choose();
    expect(got).toEqual(['end']);
    expect(signInShows()).toBe(true);
    goOn('answered');
    await settled();
    expect(tells()).toBe(false);
  });

  it.each([
    {
      from: 'the view',
      ask: () => {
        click(THIRD);
        fireEvent.keyDown(host(), { key: 'Delete', shiftKey: true });
      },
    },
    {
      from: 'the model tree',
      ask: () => {
        fireEvent.click(row('Layered View'));
        fireEvent.keyDown(row('Layered View'), { key: 'Delete' });
      },
    },
  ])('a delete from $from before its question', async ({ ask }) => {
    const { got } = await signedIn();
    const reads = holdReads('versions', unavailable);
    ask();
    await settled();
    await choose();
    expect(got).toEqual(['end']);
    expect(signInShows()).toBe(true);
    reads.open();
    await settled();
    expect(tells()).toBe(false);
  });

  it.each([
    {
      what: 'answered',
      answer: () => HttpResponse.json({ dryRun: true, changed: true, valid: true, versions: [] }),
    },
    { what: 'refused', answer: unavailable },
  ])('nor is a delete whose dry run is $what after the end', async ({ answer }) => {
    const { got } = await signedIn();
    const held = gate();
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { dryRun } = (await request.clone().json()) as OperationRequest;
        if (dryRun !== true) {
          return undefined;
        }
        await held.passed;
        return answer();
      }),
    );
    click(THIRD);
    fireEvent.keyDown(host(), { key: 'Delete', shiftKey: true });
    await settled();
    await choose();
    // The session ends at once. The sign-in screen comes after the dry run, a call that may renew the cookie.
    expect(got).toEqual(['end']);
    expect(signInShows()).toBe(false);
    held.open();
    await signInScreen();
    await settled();
    expect(got).toEqual(['end', 'end']);
    expect(tells()).toBe(false);
  });
});

/** Another tab of the browser names whose the browser is from here on. */
const elsewhere = async (userId: string | undefined) => {
  act(() => {
    if (userId === undefined) {
      window.localStorage.removeItem(USER_KEY);
    } else {
      window.localStorage.setItem(USER_KEY, userId);
    }
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
  });
  await settled();
};

describe('the sign-in screen tells of an edit that is not stored (#612)', () => {
  it.each([NEW_CONNECTION, MAGIC])(
    'when $name is left without an answer, and what waits behind it is stored',
    async (kind) => {
      const { stored, got } = await signedIn();
      const reads = gate();
      holdClient(reads);
      kind.ask();
      await act(nextTask);
      drag(THIRD, 10, 5);
      await choose();
      expect(got).toEqual([]);
      reads.open();
      await signInScreen();
      expect(got).toEqual(['setBounds', 'end']);
      expect(stored.statuses).toEqual([200]);
      expect(tells()).toBe(true);
    },
  );

  it("but a nesting is stored without ARM's question, as with None", async () => {
    const { got } = await signedIn();
    const reads = holdRelationships();
    ARM.ask();
    await choose();
    reads.open();
    await signInScreen();
    expect(got).toEqual(['reparentComponents', 'end']);
    expect(tells()).toBe(false);
  });

  it.each([
    {
      what: 'is refused',
      by: (stored: StoredView) => {
        stored.refuse('setFormat');
      },
    },
    {
      what: 'gets no answer',
      by: () => {
        server.use(http.post('*/api/models/:modelId/operations', () => HttpResponse.error()));
      },
    },
  ])('when it $what as the user leaves', async ({ by }) => {
    const { stored } = await signedIn();
    const answer = await fillBehindDrag(stored);
    by(stored);
    await choose();
    answer.open();
    await signInScreen();
    expect(tells()).toBe(true);
  });

  it('when it is an Undo that gets no answer', async () => {
    const { stored } = await signedIn();
    const answer = stored.holdAnswer('setBounds');
    drag(THIRD, 10, 5);
    await settled();
    undo();
    server.use(http.post('*/api/models/:modelId/operations', () => HttpResponse.error()));
    await choose();
    answer.open();
    await signInScreen();
    expect(stored.statuses).toEqual([200]);
    expect(tells()).toBe(true);
  });

  it('when what it reads first is refused', async () => {
    const { got } = await signedIn();
    const reads = holdRelationships(unavailable);
    dropOnService();
    await choose();
    reads.open();
    await signInScreen();
    expect(got).toEqual(['end']);
    expect(tells()).toBe(true);
  });

  it('and not of one that a screen told of before', async () => {
    const { stored } = await signedIn();
    stored.refuse('setFormat');
    fill(stored, FIRST);
    await waitFor(() => {
      expect(stored.statuses).toEqual([409]);
    });
    await settled();
    await choose();
    await signInScreen();
    expect(tells()).toBe(false);
  });

  it('until somebody signs in, and not after the next sign-out', async () => {
    const { stored } = await signedIn();
    const answer = await fillBehindDrag(stored);
    stored.refuse('setFormat');
    await choose();
    answer.open();
    await signInScreen();
    expect(tells()).toBe(true);
    await signInAgain();
    await choose();
    await signInScreen();
    expect(tells()).toBe(false);
  });

  it('also while the user signs in with a code', async () => {
    const { stored } = await signedIn();
    const answer = await fillBehindDrag(stored);
    stored.refuse('setFormat');
    await choose();
    answer.open();
    await signInScreen();
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: session.user.email },
    });
    fireEvent.click(screen.getByRole('button', { name: 'E-mail Me a Code Instead' }));
    await screen.findByRole('heading', { name: 'Enter your code' });
    expect(tells()).toBe(true);
  });

  it('nor to another user who signed in in another tab meanwhile', async () => {
    const { stored, got } = await signedIn();
    const answer = await fillBehindDrag(stored);
    server.use(http.get('*/api/session', () => HttpResponse.json(another)));
    await elsewhere('other');
    await screen.findByRole('button', { name: 'Signed in as Another' });
    answer.open();
    await settled();
    await settled();
    expect(got).toEqual(['setBounds']);
    await choose();
    await signInScreen();
    expect(tells()).toBe(false);
  });

  it('nor when that user signs out before the edit of the user before is over', async () => {
    const { stored, got } = await signedIn();
    const answer = await fillBehindDrag(stored);
    server.use(http.get('*/api/session', () => HttpResponse.json(another)));
    await elsewhere('other');
    await screen.findByRole('button', { name: 'Signed in as Another' });
    await choose();
    // The end is asked for at once, and again after the answer to the drag, which is a call under way.
    expect(got).toEqual(['setBounds', 'end']);
    answer.open();
    await signInScreen();
    await settled();
    expect(got).toEqual(['setBounds', 'end', 'end']);
    expect(tells()).toBe(false);
  });

  it.each(READ_FIRST)(
    'nor when $name still reads as that user signs in',
    async ({ given, start }) => {
      const { stored, got } = await signedIn();
      await given?.(stored);
      const goOn = await start();
      await settled();
      server.use(http.get('*/api/session', () => HttpResponse.json(another)));
      await elsewhere('other');
      await screen.findByRole('button', { name: 'Signed in as Another' });
      goOn('answered');
      await settled();
      await settled();
      expect(got).toEqual([]);
      await choose();
      await signInScreen();
      expect(got).toEqual(['end']);
      expect(tells()).toBe(false);
    },
  );

  it('nor when an image whose dry run waits for another edit comes to it only then', async () => {
    const { stored, got } = await signedIn();
    await ownImage(stored);
    const answer = stored.holdAnswer('setBounds');
    drag(THIRD, 10, 5);
    await dropImage();
    await settled();
    server.use(http.get('*/api/session', () => HttpResponse.json(another)));
    await elsewhere('other');
    await screen.findByRole('button', { name: 'Signed in as Another' });
    answer.open();
    await settled();
    await settled();
    expect(got).toEqual(['setBounds']);
  });

  // The end waits for the answer to a dry run, as a call that may renew the cookie.
  const reads = READ_FIRST.filter(({ limits }) => limits === undefined);
  it.each(reads)(
    'when the wait for $name is given up, and to nobody after',
    async ({ given, start }) => {
      const { stored, got } = await signedIn();
      await given?.(stored);
      const goOn = await start();
      await settled();
      await choose();
      pass();
      await signInScreen();
      expect(got).toEqual(['end']);
      expect(tells()).toBe(true);
      await signInAgain(another);
      // The next user has edited nothing: no wait, and nothing to tell, also as the read ends by then.
      await choose();
      await signInScreen();
      expect(got).toEqual(['end', 'end']);
      expect(tells()).toBe(false);
      goOn('refused');
      await settled();
      expect(got).toEqual(['end', 'end']);
      expect(tells()).toBe(false);
    },
  );

  it.each([
    { how: 'left before the sign-out', left: true, ends: 'the user signs out' },
    { how: 'left by the sign-out', left: false, ends: 'the user signs out' },
    { how: 'left before the end', left: true, ends: 'the session ends by itself' },
    // It was not entered, so it is no edit yet (#571).
    { how: 'but not one still typed', left: false, ends: 'the session ends by itself' },
  ])('when it is a text in a panel that could not be read again, $how', async ({ left, ends }) => {
    const { got } = await signedIn();
    fireEvent.click(row('Layered View'));
    const field = await screen.findByLabelText('Documentation:');
    act(() => {
      field.focus();
    });
    fireEvent.change(field, { target: { value: 'What the layers hold.' } });
    failReads(new RegExp(`/views/${LAYERED}$`));
    await returnToWindow();
    expect(notes()).not.toEqual([]);
    if (left) {
      act(() => {
        field.blur();
      });
      await settled();
    }
    expect(got).toEqual([]);
    if (ends === 'the user signs out') {
      await choose();
    } else {
      server.use(http.get('*/api/session', () => refused(401, 'Unauthenticated', 'Sign in first')));
      await elsewhere(undefined);
    }
    await signInScreen();
    await settled();
    expect(got).toEqual(ends === 'the user signs out' ? ['end'] : []);
    expect(tells()).toBe(left || ends === 'the user signs out');
  });
});
