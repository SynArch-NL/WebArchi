// @vitest-environment happy-dom

// The sign-out, here and everywhere (#580; ADR-0016, "A sign-out holds once the app-api has answered
// it"): the screens go at once, and the sign-in screen shows once the app-api has answered. Until
// then the page says that the user is still signed in, reads no session, and asks again, every
// fifteen seconds and by a button. What the browser keeps of the user goes with the answer too, and
// the other tabs hear of the sign-out then. A sign-out comes after the changes of the page that are under way,
// and after the edits that wait, which `signOutEdits.test.tsx` makes on a view.

import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import {
  AppApiError,
  expectData,
  expectOk,
  getApiModels,
  postApiModels,
  postApiModelsByModelIdOperations,
} from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forAnEdit } from '../src/api/changesUnderWay.ts';
import { api, importArchimateFile } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { ASK_AGAIN_MS } from '../src/session/Leaving.tsx';
import { changePassword } from '../src/session/session.ts';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { addTemplateFile } from '../src/templates/templatesApi.ts';
import { ADMIN_PASSWORD, session } from './fixtures/session.ts';
import { gate as gateOf } from './gate.ts';
import { useHeldTimers } from './heldTimers.ts';
import { refused } from './mocks/handlers.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const USER_KEY = 'webarchi.session.user';
const OTHER = {
  ...session,
  user: {
    ...session.user,
    id: '5b1d7c1e-0000-4000-8000-000000000002',
    iri: 'https://synarch.nl/id/user/5b1d7c1e-0000-4000-8000-000000000002',
    email: 'other@webarchi-smoke.test',
    displayName: 'Another user',
    level: 'user' as const,
  },
};
/** The two entries of the account's menu, each with its route. */
const SIGN_OUTS = [
  { entry: 'Sign Out', method: 'delete', path: '*/api/session', others: false },
  { entry: 'Sign Out Everywhere', method: 'post', path: '*/api/session/end-all', others: true },
] as const;

useFixtureServer();

/** The waits of `ASK_AGAIN_MS`, which pass when a test says so. */
const { timers: waits, pass } = useHeldTimers(ASK_AGAIN_MS);
const fifteenSeconds = async () => {
  pass();
  await settled();
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('webarchi.shell', 'classic');
  window.location.hash = '#/';
  resetShell();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  window.localStorage.clear();
  window.location.hash = '';
  resetShell();
});

const unavailable = () => refused(503, 'Unavailable', 'The app-api is starting');
const ended = () => new HttpResponse(null, { status: 204 });
const noSession = () => refused(401, 'Unauthenticated', 'Sign in first');

/** The answers of a sign-out, one per try and the last for every later one; counts the tries. */
function answers(
  { method, path }: (typeof SIGN_OUTS)[number],
  ...each: (() => Response | Promise<Response>)[]
) {
  const asked = { tries: 0 };
  server.use(
    http[method](path, () => {
      asked.tries += 1;
      return (each[asked.tries - 1] ?? each.at(-1) ?? ended)();
    }),
  );
  return asked;
}

/** Waits for the reads and the tries, and for what they draw. */
async function settled() {
  for (let round = 0; round < 3; round += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    await readsSettled();
  }
}

const gate = () =>
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );

/** The library of the classic shell, with the account's menu open. */
async function signedIn() {
  const rendered = gate();
  await screen.findByRole('link', { name: 'Open Archisurance' });
  await settled();
  fireEvent.click(screen.getByRole('button', { name: 'Signed in as Administrator' }));
  return rendered;
}

const choose = async (entry: string) => {
  fireEvent.click(screen.getByRole('menuitem', { name: entry }));
  await settled();
};

const returnToWindow = async () => {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settled();
};

/** What the page shows: the user's screens, the sign-in screen, or that the user is signed in. */
const shown = () => ({
  screens: screen.queryByRole('heading', { name: 'Models' }) !== null,
  signIn: screen.queryByRole('heading', { name: 'Sign in' }) !== null,
  stillSignedIn: screen.queryByRole('heading', { name: 'You are still signed in' }) !== null,
});
const SCREENS = { screens: true, signIn: false, stillSignedIn: false };
const SIGN_IN = { screens: false, signIn: true, stillSignedIn: false };
const STILL_SIGNED_IN = { screens: false, signIn: false, stillSignedIn: true };

describe.each(SIGN_OUTS)('$entry, until the app-api has answered it (#580)', (signOut) => {
  it('says that the user is still signed in and asks again by itself, and shows the sign-in screen at the answer', async () => {
    const { client } = await signedIn();
    client.setQueryData(['read by the user'], 'theirs');
    const asked = answers(signOut, unavailable, unavailable, ended);
    let reads = 0;
    server.use(
      http.get('*/api/session', () => {
        reads += 1;
        return HttpResponse.json(session);
      }),
    );
    await choose(signOut.entry);
    expect(shown()).toEqual(STILL_SIGNED_IN);
    const said = screen.getByRole('alert').textContent;
    expect(said).toContain('The error: The app-api is starting');
    expect(said).toContain('this browser stays signed in, also after a reload');
    expect(said).toContain('On a computer that others use, wait for the sign-in screen');
    expect(said.includes('so do your other browsers')).toBe(signOut.others);
    expect(asked.tries).toBe(1);
    // The session holds, so what the browser keeps is the user's still.
    expect(window.localStorage.getItem(USER_KEY)).toBe(session.user.id);

    // The answer to the sign-out decides, and no read of the session.
    await returnToWindow();
    await act(() => client.refetchQueries({ queryKey: ['session'], exact: true }));
    expect(reads).toBe(0);
    expect(shown()).toEqual(STILL_SIGNED_IN);
    expect(asked.tries).toBe(1);

    await fifteenSeconds();
    expect(asked.tries).toBe(2);
    expect(shown()).toEqual(STILL_SIGNED_IN);
    expect(client.getQueryData(['read by the user'])).toBe('theirs');

    await fifteenSeconds();
    expect(asked.tries).toBe(3);
    expect(shown()).toEqual(SIGN_IN);
    expect(screen.queryByText('Your session has ended. Sign in again to continue.')).toBeNull();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    expect(client.getQueryData(['read by the user'])).toBeUndefined();
    // Nothing is asked any more.
    expect(waits.size).toBe(0);
    expect(asked.tries).toBe(3);
  });

  it('takes the answer that there is no session as the end of it, at the first try and at a later one', async () => {
    const first = await signedIn();
    answers(signOut, noSession);
    await choose(signOut.entry);
    expect(shown()).toEqual(SIGN_IN);
    first.unmount();

    await signedIn();
    // The first try ended the session, and its answer got lost.
    const asked = answers(signOut, () => HttpResponse.error(), noSession);
    await choose(signOut.entry);
    expect(shown()).toEqual(STILL_SIGNED_IN);
    await fifteenSeconds();
    expect(asked.tries).toBe(2);
    expect(shown()).toEqual(SIGN_IN);
  });

  it.each([
    {
      answer: "a proxy's page with a 200",
      give: () => HttpResponse.html('<h1>Under maintenance</h1>'),
      message: /<h1>/,
    },
    {
      answer: 'other JSON with a 200',
      give: () => HttpResponse.json({ status: 'ok' }),
      message: 'The app-api answered 200',
    },
    {
      answer: "a proxy's page with a 401",
      give: () => HttpResponse.html('<h1>Who are you?</h1>', { status: 401 }),
      message: 'The app-api answered 401',
    },
    {
      answer: "a proxy's page with a 502",
      give: () => HttpResponse.html('<h1>Bad gateway</h1>', { status: 502 }),
      message: 'The app-api answered 502',
    },
    {
      answer: 'a refusal of the app-api',
      give: () => refused(403, 'CrossOrigin', 'Not from here'),
      message: 'Not from here',
    },
    { answer: 'nothing', give: () => HttpResponse.error(), message: /fetch|Network/i },
  ])('takes $answer for no answer of the app-api', async ({ give, message }) => {
    await signedIn();
    const asked = answers(signOut, give, ended);
    await choose(signOut.entry);
    expect(shown()).toEqual(STILL_SIGNED_IN);
    const said = screen.getByText(/^The error: /).textContent;
    expect(said.slice('The error: '.length)).toMatch(message);
    await fifteenSeconds();
    expect(asked.tries).toBe(2);
    expect(shown()).toEqual(SIGN_IN);
  });

  it('takes the screens away at once, and gives a try fifteen seconds to be answered', async () => {
    await signedIn();
    const aborted: boolean[] = [];
    const asked = { tries: 0 };
    server.use(
      http[signOut.method](signOut.path, ({ request }) => {
        asked.tries += 1;
        request.signal.addEventListener('abort', () => aborted.push(true));
        return asked.tries === 1 ? new Promise<never>(() => undefined) : ended();
      }),
    );
    await choose(signOut.entry);
    expect(shown()).toEqual({ screens: false, signIn: false, stillSignedIn: false });
    expect(screen.getByRole('status').textContent).toBe('Signing you out…');
    await fifteenSeconds();
    expect(shown()).toEqual(STILL_SIGNED_IN);
    screen.getByText('The error: The App API did not answer in time.');
    expect(aborted).toEqual([true]);
    await fifteenSeconds();
    expect(asked.tries).toBe(2);
    expect(shown()).toEqual(SIGN_IN);
  });
});

describe('a sign-out that the app-api has not answered (#580)', () => {
  const [HERE] = SIGN_OUTS;

  it('is asked for again by the button, in place of a try under way or the wait for the next', async () => {
    await signedIn();
    const asked = answers(HERE, unavailable, () => new Promise<never>(() => undefined), ended);
    await choose(HERE.entry);
    expect(screen.getByRole('status').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settled();
    expect(asked.tries).toBe(2);
    // The text stays while it asks, and says that it does.
    expect(shown()).toEqual(STILL_SIGNED_IN);
    expect(screen.getByRole('status').textContent).toBe('Signing you out…');
    expect(waits.size).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settled();
    expect(asked.tries).toBe(3);
    expect(shown()).toEqual(SIGN_IN);
    expect(waits.size).toBe(0);
  });

  it('is told while the browser is offline, and asked for again after it', async () => {
    await signedIn();
    const asked = answers(HERE, () => HttpResponse.error(), ended);
    act(() => {
      onlineManager.setOnline(false);
    });
    await choose(HERE.entry);
    expect(asked.tries).toBe(1);
    expect(shown()).toEqual(STILL_SIGNED_IN);
    act(() => {
      onlineManager.setOnline(true);
    });
    await settled();
    expect(shown()).toEqual(STILL_SIGNED_IN);
    await fifteenSeconds();
    expect(shown()).toEqual(SIGN_IN);
  });

  it('is told in the touch shell too', async () => {
    switchShell('touch');
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    answers(HERE, unavailable, ended);
    fireEvent.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Sign Out' }),
    );
    await settled();
    expect(shown()).toEqual(STILL_SIGNED_IN);
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    await fifteenSeconds();
    expect(shown()).toEqual(SIGN_IN);
  });

  it('leaves a page that loads meanwhile with the user, whose session holds', async () => {
    const { unmount } = await signedIn();
    answers(HERE, unavailable);
    await choose(HERE.entry);
    unmount();
    expect(waits.size).toBe(0);
    gate();
    await screen.findByRole('link', { name: 'Open Archisurance' });
    expect(shown()).toEqual(SCREENS);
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

  it('shows the sign-in screen when another tab signed out, and asks no more', async () => {
    await signedIn();
    const asked = answers(HERE, unavailable);
    await choose(HERE.entry);
    server.use(http.get('*/api/session', noSession));
    await elsewhere(undefined);
    expect(shown()).toEqual(SIGN_IN);
    expect(waits.size).toBe(0);
    expect(asked.tries).toBe(1);
  });

  it("shows another user's screens when that user signed in in another tab, and asks nothing for that session", async () => {
    await signedIn();
    let answer: (response: Response) => void = () => undefined;
    let aborted = false;
    let tries = 0;
    server.use(
      http.delete('*/api/session', ({ request }) => {
        tries += 1;
        request.signal.addEventListener('abort', () => {
          aborted = true;
        });
        return new Promise<Response>((resolve) => {
          answer = resolve;
        });
      }),
    );
    await choose(HERE.entry);
    server.use(http.get('*/api/session', () => HttpResponse.json(OTHER)));
    await elsewhere(OTHER.user.id);
    screen.getByRole('button', { name: 'Signed in as Another user' });
    expect(aborted).toBe(true);
    expect(waits.size).toBe(0);
    // The answer to the try that was under way comes late, and is nobody's.
    answer(ended());
    await settled();
    screen.getByRole('button', { name: 'Signed in as Another user' });
    expect(shown()).toEqual(SCREENS);
    expect(tries).toBe(1);
    expect(window.localStorage.getItem(USER_KEY)).toBe(OTHER.user.id);
  });
});

describe('Sign Out Everywhere that the app-api has not answered (#580)', () => {
  const [HERE, EVERYWHERE] = SIGN_OUTS;
  const ALONE = 'Sign out of this browser alone';

  it('makes way for a sign-out of this browser alone by a button, and asks for that one from then on', async () => {
    await signedIn();
    const everywhere = answers(EVERYWHERE, unavailable);
    const here = answers(HERE, () => new Promise<never>(() => undefined), ended);
    await choose(EVERYWHERE.entry);
    fireEvent.click(screen.getByRole('button', { name: ALONE }));
    await settled();
    expect([everywhere.tries, here.tries]).toEqual([1, 1]);
    expect(shown()).toEqual(STILL_SIGNED_IN);
    expect(screen.getByRole('status').textContent).toBe('Signing you out…');
    expect(screen.getByRole('alert').textContent).not.toContain('so do your other browsers');
    expect(screen.queryByRole('button', { name: ALONE })).toBeNull();
    await fifteenSeconds();
    expect(shown()).toEqual(STILL_SIGNED_IN);
    await fifteenSeconds();
    expect([everywhere.tries, here.tries]).toEqual([1, 2]);
    expect(shown()).toEqual(SIGN_IN);
  });

  it('is what the button is for: Sign Out has none', async () => {
    await signedIn();
    answers(HERE, unavailable);
    await choose(HERE.entry);
    expect(screen.queryByRole('button', { name: ALONE })).toBeNull();
  });
});

describe.each(SIGN_OUTS)(
  '$entry comes after the changes of the page that are under way (#580)',
  (signOut) => {
    /** Holds the answer to the next call of a route of the app-api. */
    const held = (method: 'get' | 'post', path: string) => {
      const answer = gateOf();
      server.use(
        http[method](path, async () => {
          await answer.passed;
          return HttpResponse.json({ id: 'a-new-one', items: [] });
        }),
      );
      return answer;
    };
    const file = () => new File(['<archimate:model/>'], 'a.archimate');

    it.each([
      {
        call: 'an edit',
        path: '*/api/models',
        make: () => expectData(postApiModels({ client: api, body: {} })),
      },
      { call: 'an import', path: '*/api/models/import', make: () => importArchimateFile(file()) },
      {
        call: 'a new template',
        path: '*/api/templates/import',
        make: () => addTemplateFile(file()),
      },
    ])('after $call: the end is asked for once more then', async ({ path, make }) => {
      await signedIn();
      const answer = held('post', path);
      const made = make();
      const asked = answers(signOut, ended, noSession);
      await choose(signOut.entry);
      expect(asked.tries).toBe(1);
      expect(shown()).toEqual({ screens: false, signIn: false, stillSignedIn: false });
      expect(window.localStorage.getItem(USER_KEY)).toBe(session.user.id);
      answer.open();
      await made;
      await settled();
      expect(asked.tries).toBe(2);
      expect(shown()).toEqual(SIGN_IN);
      expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    });

    /** Two calls, the second of which is made once the first is answered. */
    const oneAfterAnother = () =>
      expectData(postApiModels({ client: api, body: {} })).then(() =>
        expectOk(
          postApiModelsByModelIdOperations({
            client: api,
            path: { modelId: 'a-new-one' },
            body: { operation: { type: 'compound', operations: [] } },
          }),
        ),
      );

    it('after edits that wait for one another: the end is asked for once none is left, as the app-api refuses one after it (#612)', async () => {
      await signedIn();
      const first = held('post', '*/api/models');
      const asked = answers(signOut, ended);
      let made = 0;
      server.use(
        http.post('*/api/models/:modelId/operations', () => {
          made += 1;
          return asked.tries === 0 ? HttpResponse.json({ items: [] }) : noSession();
        }),
      );
      const edits = forAnEdit(oneAfterAnother());
      await choose(signOut.entry);
      expect(asked.tries).toBe(0);
      expect(shown()).toEqual({ screens: false, signIn: false, stillSignedIn: false });
      first.open();
      await edits;
      await settled();
      expect(made).toBe(1);
      expect(asked.tries).toBe(1);
      expect(shown()).toEqual(SIGN_IN);
    });

    it('after calls that follow one another and are no edits: the end is asked for until none is under way', async () => {
      await signedIn();
      const first = held('post', '*/api/models');
      const second = held('post', '*/api/models/:modelId/operations');
      const made = oneAfterAnother();
      const asked = answers(signOut, ended);
      await choose(signOut.entry);
      first.open();
      await settled();
      expect(asked.tries).toBe(2);
      expect(shown().signIn).toBe(false);
      second.open();
      await made;
      await settled();
      expect(asked.tries).toBe(3);
      expect(shown()).toEqual(SIGN_IN);
    });

    it('after a change that takes long, or fails, and says that it waits for it, not that the user is signed in', async () => {
      await signedIn();
      const answer = gateOf();
      server.use(
        http.post('*/api/models', async () => {
          await answer.passed;
          return HttpResponse.error();
        }),
      );
      const made = expectData(postApiModels({ client: api, body: {} })).catch(() => 'failed');
      const asked = answers(signOut, unavailable, ended);
      await choose(signOut.entry);
      // The app-api has not answered the first try, whatever is under way.
      expect(shown()).toEqual(STILL_SIGNED_IN);
      await fifteenSeconds();
      // It answered the second, and no limit ends the wait for the change.
      for (let round = 0; round < 2; round += 1) {
        expect(shown()).toEqual({ screens: false, signIn: false, stillSignedIn: false });
        screen.getByText(/A change of yours is still being stored/);
        await fifteenSeconds();
      }
      expect(asked.tries).toBe(2);
      answer.open();
      expect(await made).toBe('failed');
      await settled();
      expect(asked.tries).toBe(3);
      expect(shown()).toEqual(SIGN_IN);
    });

    it('says that the user is still signed in when the end that is asked for after the change is not answered', async () => {
      await signedIn();
      const answer = held('post', '*/api/models');
      const made = expectData(postApiModels({ client: api, body: {} }));
      const asked = answers(signOut, ended, unavailable, ended);
      await choose(signOut.entry);
      answer.open();
      await made;
      await settled();
      expect(asked.tries).toBe(2);
      expect(shown()).toEqual(STILL_SIGNED_IN);
      await fifteenSeconds();
      expect(shown()).toEqual(SIGN_IN);
    });

    it('and gives the end that is asked for after the change fifteen seconds as well', async () => {
      await signedIn();
      const answer = held('post', '*/api/models');
      const made = expectData(postApiModels({ client: api, body: {} }));
      const hanging = gateOf();
      const asked = answers(
        signOut,
        ended,
        async () => {
          await hanging.passed;
          return ended();
        },
        ended,
      );
      await choose(signOut.entry);
      screen.getByText(/A change of yours is still being stored/);
      answer.open();
      await made;
      await settled();
      expect(asked.tries).toBe(2);
      screen.getByText('Signing you out…');
      await fifteenSeconds();
      expect(shown()).toEqual(STILL_SIGNED_IN);
      screen.getByText('The error: The App API did not answer in time.');
      await fifteenSeconds();
      expect(asked.tries).toBe(3);
      expect(shown()).toEqual(SIGN_IN);
      hanging.open();
    });

    it('and after a change of the own password, whose answer brings no screens back', async () => {
      const { client } = await signedIn();
      const answer = gateOf();
      server.use(
        http.post('*/api/session/password', async () => {
          await answer.passed;
          return HttpResponse.json(session);
        }),
      );
      const changed = changePassword(client, {
        currentPassword: ADMIN_PASSWORD,
        newPassword: 'another long password',
      });
      const end = gateOf();
      answers(signOut, async () => {
        await end.passed;
        return ended();
      });
      await choose(signOut.entry);
      // The change is answered with a new session while the sign-out waits for its own answer.
      answer.open();
      await act(() => changed);
      await settled();
      expect(shown()).toEqual({ screens: false, signIn: false, stillSignedIn: false });
      end.open();
      await settled();
      expect(shown()).toEqual(SIGN_IN);
    });

    it('and stands when the rest of the answer to a change of the own password comes after it', async () => {
      const { client } = await signedIn();
      const rest = gateOf();
      // The head of the answer comes at once, with the cookie, and its body later: the mocked
      // server hands an answer over as a whole.
      const send = globalThis.fetch;
      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        if (!(input instanceof Request && input.url.endsWith('/api/session/password'))) {
          return send(input, init);
        }
        const answer = HttpResponse.json(session);
        const whole = answer.text();
        vi.spyOn(answer, 'text').mockImplementation(async () => {
          await rest.passed;
          return whole;
        });
        return Promise.resolve(answer);
      });
      const changed = changePassword(client, {
        currentPassword: ADMIN_PASSWORD,
        newPassword: 'another long password',
      });
      await settled();
      answers(signOut, ended);
      await choose(signOut.entry);
      expect(shown()).toEqual(SIGN_IN);
      rest.open();
      await act(() => changed);
      await settled();
      expect(shown()).toEqual(SIGN_IN);
    });

    it('and waits for no read', async () => {
      await signedIn();
      const answer = held('get', '*/api/models');
      const read = expectData(getApiModels({ client: api }));
      const asked = answers(signOut, ended);
      await choose(signOut.entry);
      expect(shown()).toEqual(SIGN_IN);
      expect(asked.tries).toBe(1);
      answer.open();
      await read;
    });

    it('and ends by its own answer alone, not by that of another call that finds no session', async () => {
      const { client } = await signedIn();
      const asked = answers(signOut, unavailable, ended);
      await choose(signOut.entry);
      await act(() =>
        client
          .query({
            queryKey: ['a read that goes on'],
            queryFn: () => Promise.reject(new AppApiError(401, 'Sign in first', 'Unauthenticated')),
          })
          .catch(() => undefined),
      );
      await settled();
      expect(shown()).toEqual(STILL_SIGNED_IN);
      await fifteenSeconds();
      expect(asked.tries).toBe(2);
      expect(shown()).toEqual(SIGN_IN);
      expect(screen.queryByText('Your session has ended. Sign in again to continue.')).toBeNull();
    });
  },
);

describe('a read of the session that was under way (#580)', () => {
  /** A read of the session that began, and whose answer comes when the test says so. */
  const heldRead = async (client: ReturnType<typeof gate>['client'], answer: () => Response) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let began = 0;
    server.use(
      http.get('*/api/session', async () => {
        began += 1;
        await held;
        return answer();
      }),
    );
    act(() => {
      void client.refetchQueries({ queryKey: ['session'], exact: true });
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(began).toBe(1);
    return async () => {
      release();
      await settled();
    };
  };

  it.each([
    { sign: 'a sign-out', answer: ended, then: SIGN_IN },
    { sign: 'a sign-out without an answer', answer: unavailable, then: STILL_SIGNED_IN },
  ])('decides nothing after $sign', async ({ answer, then }) => {
    const { client } = await signedIn();
    const release = await heldRead(client, () => HttpResponse.json(session));
    answers(SIGN_OUTS[0], answer);
    await choose('Sign Out');
    expect(shown()).toEqual(then);
    const kept = window.localStorage.getItem(USER_KEY);
    await release();
    expect(shown()).toEqual(then);
    expect(window.localStorage.getItem(USER_KEY)).toBe(kept);
  });

  it('decides nothing after a sign-in', async () => {
    server.use(http.get('*/api/session', noSession));
    const { client } = gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    await settled();
    const release = await heldRead(client, noSession);
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: session.user.email },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: ADMIN_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Models' });
    await release();
    expect(shown()).toEqual(SCREENS);
    expect(window.localStorage.getItem(USER_KEY)).toBe(session.user.id);
  });
});
