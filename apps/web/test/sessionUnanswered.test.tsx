// @vitest-environment happy-dom

// A read of the session that gets no answer about it (#580): a page that knows its user keeps the
// screens of either shell, with what was typed, says beside them that the app-api does not answer,
// and reads the session again by itself; the login keeps what was typed there too. An answer
// decides as ever: a 401 shows the login, and another user's session builds the screens anew. Only
// a page that knows nothing of its session, or no longer, shows the failure in place of the
// screens. The later read of the open model, which the return to the window starts beside the
// session's, keeps the workbench and the view the same way.

import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { READ_AGAIN_MS } from '../src/api/answeredAgain.ts';
import { App } from '../src/App.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { session } from './fixtures/session.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const USER_KEY = 'webarchi.session.user';
const UNANSWERED = /^The App API does not answer as it should\./;
const TYPED = 'a brand new password 1';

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

const unavailable = () => refused(503, 'Unavailable', 'The app-api is starting');

/** What a read of the session can get that says nothing about the session. */
const FAILURES = [
  { answer: 'a 503', failing: unavailable, message: 'The app-api is starting' },
  {
    answer: 'a 429',
    failing: () =>
      HttpResponse.json(
        { statusCode: 429, message: 'Try again later', code: 'TooManyAttempts' },
        { status: 429, headers: { 'retry-after': '60' } },
      ),
    message: 'Try again later',
  },
  { answer: 'nothing', failing: () => HttpResponse.error(), message: /Network error$/ },
  {
    answer: "a proxy's page with a 502",
    failing: () => HttpResponse.html('<h1>Bad gateway</h1>', { status: 502 }),
    message: 'The app-api answered 502',
  },
  {
    answer: "a proxy's page with a 200",
    failing: () => HttpResponse.html('<h1>Under maintenance</h1>'),
    message: /<h1>/,
  },
  {
    answer: 'JSON that is no session',
    failing: () => HttpResponse.json({}),
    message: /./,
  },
] as const;

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('webarchi.shell', 'classic');
  window.location.hash = '#/';
  resetShell();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  window.localStorage.clear();
  window.location.hash = '';
  resetShell();
});

const gate = () =>
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );

/** The session's read answers so from here on. */
const sessionAnswers = (answer: () => Response | Promise<Response>) => {
  server.use(http.get('*/api/session', answer));
};

/**
 * Waits for the reads and for what they draw. Twice, as the test DOM runs the timers without a
 * delay in groups, so that the cache can tell its observers of a read just after the first wait.
 */
async function settled() {
  await readsSettled();
  await readsSettled();
}

/** Leaves the window and returns to it, which reads the session and what the screens show. */
async function returnToWindow() {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settled();
}

const notice = () => screen.queryByText(UNANSWERED);

/** The classic workbench of a model with the password dialog open and a password typed. */
async function workbenchWithTyping() {
  window.location.hash = `#/models/${MODEL}`;
  const rendered = gate();
  const heading = await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
  fireEvent.click(screen.getByRole('button', { name: 'Signed in as Administrator' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change Password...' }));
  const field = await screen.findByLabelText<HTMLInputElement>('New password');
  fireEvent.change(field, { target: { value: TYPED } });
  await readsSettled();
  return { ...rendered, heading, field };
}

describe('a later read of the session that says nothing about it (#580)', () => {
  it.each(FAILURES)(
    'keeps the workbench and what was typed after $answer, says so, and is quiet again after an answer',
    async ({ failing, message }) => {
      const { heading, field } = await workbenchWithTyping();
      sessionAnswers(failing);
      await returnToWindow();
      expect(screen.getByRole('heading', { level: 1, name: 'Archisurance' })).toBe(heading);
      expect(screen.getByLabelText('New password')).toBe(field);
      expect(field.value).toBe(TYPED);
      expect(screen.queryByText(/^The session could not be read/)).toBeNull();
      const said = notice()?.textContent ?? '';
      expect(said).toMatch(UNANSWERED);
      expect(said.slice(said.indexOf('The error: ') + 'The error: '.length)).toMatch(message);

      sessionAnswers(() => HttpResponse.json(session));
      await returnToWindow();
      expect(notice()).toBeNull();
      expect(screen.getByLabelText('New password')).toBe(field);
      expect(field.value).toBe(TYPED);
    },
  );

  it('keeps the screens of the touch shell, and says so there too', async () => {
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    switchShell('touch');
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Search the Model' }));
    const search = await screen.findByRole('dialog', { name: 'Search the Model' });
    const field = within(search).getByRole<HTMLInputElement>('searchbox');
    fireEvent.change(field, { target: { value: 'Clie' } });
    sessionAnswers(unavailable);
    await returnToWindow();
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('Clie');
    // The sheet leaves the rest of the page out of the accessibility tree, but not the notice;
    // putting it away is no press outside the sheet, which would close it.
    const said = screen.getByRole('alert');
    expect(said.textContent).toMatch(UNANSWERED);
    const dismiss = within(said).getByRole('button', { name: 'Dismiss' });
    fireEvent.pointerDown(dismiss);
    fireEvent.pointerUp(dismiss);
    fireEvent.click(dismiss);
    expect(notice()).toBeNull();
    expect(field.isConnected).toBe(true);
  });

  it('keeps the screens when the read is cancelled, without a word', async () => {
    const { client, field } = await workbenchWithTyping();
    sessionAnswers(async () => {
      await delay('infinite');
      return HttpResponse.json(session);
    });
    act(() => {
      void client.refetchQueries({ queryKey: ['session'], exact: true });
    });
    await act(() => client.cancelQueries({ queryKey: ['session'], exact: true }));
    expect(screen.getByLabelText('New password')).toBe(field);
    expect(field.value).toBe(TYPED);
    expect(notice()).toBeNull();
  });

  it('keeps the screens while the browser is offline, and reads the session once it is back', async () => {
    const { field } = await workbenchWithTyping();
    let reads = 0;
    sessionAnswers(() => {
      reads += 1;
      return HttpResponse.json(session);
    });
    act(() => {
      onlineManager.setOnline(false);
    });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => {
      expect(notice()?.textContent).toMatch(/The error: The browser is offline\.$/);
    });
    expect(screen.getByLabelText('New password')).toBe(field);
    expect(field.value).toBe(TYPED);
    expect(reads).toBe(0);
    act(() => {
      onlineManager.setOnline(true);
    });
    await waitFor(() => {
      expect(notice()).toBeNull();
    });
    expect(reads).toBe(1);
    expect(field.value).toBe(TYPED);
  });

  it('says nothing yet of a read whose second try waits for the user to return', async () => {
    const { client } = gate();
    // As the app reads (main.tsx); the client of the tests tries once.
    client.setQueryDefaults(['session'], { retry: 1, retryDelay: 20 });
    await screen.findByRole('heading', { name: 'Models' });
    await settled();
    let reads = 0;
    sessionAnswers(() => {
      reads += 1;
      return unavailable();
    });
    act(() => {
      void client.refetchQueries({ queryKey: ['session'], exact: true });
      focusManager.setFocused(false);
    });
    await waitFor(() => {
      expect(client.getQueryState(['session'])?.fetchStatus).toBe('paused');
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(reads).toBe(1);
    expect(notice()).toBeNull();
    await returnToWindow();
    await waitFor(() => {
      expect(notice()?.textContent).toMatch(/The error: The app-api is starting$/);
    });
    expect(reads).toBe(2);
  });

  it('is tried again by itself while the user looks at the page, until it is answered', async () => {
    const { client } = await workbenchWithTyping();
    let reads = 0;
    sessionAnswers(() => {
      reads += 1;
      return reads < 3 ? unavailable() : HttpResponse.json(session);
    });
    // The clock of the interval alone: the reads and the screen keep the real one.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await act(() => client.refetchQueries({ queryKey: ['session'], exact: true }));
    expect(reads).toBe(1);
    const pass = async (ms: number) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
      await settled();
    };
    await pass(READ_AGAIN_MS - 1);
    expect(reads).toBe(1);
    await pass(1);
    expect(reads).toBe(2);
    expect(notice()).not.toBeNull();
    // Not while the page is in the background: the return to it reads the session.
    act(() => {
      focusManager.setFocused(false);
    });
    await pass(3 * READ_AGAIN_MS);
    expect(reads).toBe(2);
    act(() => {
      focusManager.setFocused(true);
    });
    await settled();
    expect(reads).toBe(3);
    expect(notice()).toBeNull();
    // Answered: not read again until the user returns to the window.
    await pass(3 * READ_AGAIN_MS);
    expect(reads).toBe(3);
  });

  it('can be put away, and is told again when the app-api fails again after an answer', async () => {
    await workbenchWithTyping();
    sessionAnswers(unavailable);
    await returnToWindow();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(notice()).toBeNull();
    await returnToWindow();
    expect(notice()).toBeNull();
    sessionAnswers(() => HttpResponse.json(session));
    await returnToWindow();
    sessionAnswers(unavailable);
    await returnToWindow();
    expect(notice()).not.toBeNull();
  });

  it('keeps what a user typed who must change the password first', async () => {
    const forced = { ...session, user: { ...session.user, mustChangePassword: true } };
    sessionAnswers(() => HttpResponse.json(forced));
    gate();
    const field = await screen.findByLabelText<HTMLInputElement>('New password');
    fireEvent.change(field, { target: { value: TYPED } });
    sessionAnswers(unavailable);
    await returnToWindow();
    expect(notice()).not.toBeNull();
    expect(screen.getByLabelText('New password')).toBe(field);
    expect(field.value).toBe(TYPED);
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull();
  });

  it('keeps the login and what was typed there, without a word', async () => {
    sessionAnswers(() => refused(401, 'Unauthenticated', 'Sign in first'));
    gate();
    const field = await screen.findByLabelText<HTMLInputElement>('E-mail address');
    fireEvent.change(field, { target: { value: 'admin@webarchi-smoke.test' } });
    sessionAnswers(unavailable);
    await returnToWindow();
    expect(screen.getByLabelText('E-mail address')).toBe(field);
    expect(field.value).toBe('admin@webarchi-smoke.test');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('an answer about the session after one that failed (#580)', () => {
  it('shows the login after a 401', async () => {
    await workbenchWithTyping();
    sessionAnswers(unavailable);
    await returnToWindow();
    sessionAnswers(() => refused(401, 'Unauthenticated', 'The session has expired'));
    await returnToWindow();
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('heading', { level: 1, name: 'Archisurance' })).toBeNull();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(notice()).toBeNull();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
  });

  it('shows the login after a 401 of another call, while the session cannot be read', async () => {
    const { client } = await workbenchWithTyping();
    sessionAnswers(unavailable);
    await returnToWindow();
    server.use(
      http.get('*/api/models/:modelId', () =>
        refused(401, 'Unauthenticated', 'The session has expired'),
      ),
    );
    await act(() => client.refetchQueries({ queryKey: ['models', MODEL], exact: true }));
    await screen.findByRole('heading', { name: 'Sign in' });
    screen.getByText('Your session has ended. Sign in again to continue.');
    expect(notice()).toBeNull();
  });

  it("builds the screens anew for another user's session", async () => {
    const { client } = await workbenchWithTyping();
    client.setQueryData(['read by the user before'], 'theirs');
    sessionAnswers(unavailable);
    await returnToWindow();
    expect(client.getQueryData(['read by the user before'])).toBe('theirs');
    sessionAnswers(() => HttpResponse.json(OTHER));
    await returnToWindow();
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(client.getQueryData(['read by the user before'])).toBeUndefined();
    expect(notice()).toBeNull();
  });
});

describe('a page that knows nothing of its session (#580)', () => {
  it('shows the message when the first read fails, and the screens once it is answered', async () => {
    sessionAnswers(unavailable);
    gate();
    await screen.findByText('The session could not be read: The app-api is starting');
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull();
    expect(notice()).toBeNull();
    sessionAnswers(() => HttpResponse.json(session));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Models' });
  });

  it('takes the screens away at a sign-out in another tab, also when the session cannot be read', async () => {
    const { client } = await workbenchWithTyping();
    client.setQueryData(['read by the user before'], 'theirs');
    sessionAnswers(unavailable);
    await returnToWindow();
    expect(notice()).not.toBeNull();
    act(() => {
      window.localStorage.removeItem(USER_KEY);
      window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    });
    expect(client.getQueryData(['read by the user before'])).toBeUndefined();
    await screen.findByText('The session could not be read: The app-api is starting');
    expect(screen.queryByRole('heading', { level: 1, name: 'Archisurance' })).toBeNull();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(notice()).toBeNull();
  });
});

describe('the open model while the app-api does not answer (#580)', () => {
  /** Nothing of the app-api answers. */
  const down = () => {
    server.use(http.all('*/api/*', unavailable), http.all('*/api/*/*', unavailable));
  };
  const NOT_READ = 'The model could not be read again: The app-api is starting';

  it('keeps the workbench with what was typed in its panels, and reads again what failed once the session is answered', async () => {
    window.location.hash = `#/models/${MODEL}`;
    const { client } = gate();
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    fireEvent.click(await screen.findByRole('button', { name: 'Search' }));
    const field = await screen.findByRole<HTMLInputElement>('searchbox');
    fireEvent.change(field, { target: { value: 'Clie' } });
    // The filter applies once typing rests; the tree that it then draws would read the model again.
    await waitFor(() => {
      expect(
        client.getQueryCache().findAll({ queryKey: ['models', MODEL, 'search'] }),
      ).toHaveLength(1);
    });
    await settled();
    down();
    await returnToWindow();
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('Clie');
    screen.getByRole('heading', { level: 1, name: 'Archisurance' });
    screen.getByText(NOT_READ);
    expect(notice()).not.toBeNull();

    // The next try of the session alone, without a return to the window.
    server.resetHandlers();
    await act(() => client.refetchQueries({ queryKey: ['session'], exact: true }));
    await waitFor(() => {
      expect(screen.queryByText(NOT_READ)).toBeNull();
      expect(screen.queryByText(/could not be read/)).toBeNull();
    });
    expect(notice()).toBeNull();
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('Clie');
  });

  it('keeps the view of the touch shell', async () => {
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    switchShell('touch');
    gate();
    const view = await waitFor(() => {
      const drawn = document.querySelector(`[data-view="${LAYERED}"] > div > svg`);
      expect(drawn).not.toBeNull();
      return drawn;
    });
    await settled();
    down();
    await returnToWindow();
    expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).toBe(view);
    screen.getByText(NOT_READ);
    expect(notice()).not.toBeNull();
  });
});
