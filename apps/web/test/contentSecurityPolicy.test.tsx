// @vitest-environment happy-dom

// What nginx says beside the pages and the answers of the web (`apps/web/nginx.conf`, #303), held to
// the code that has to live with it: the hashes in the content security policy against the styles
// that React Aria writes into the page, and nginx's refusal of a call of the session routes against
// what a user reads of it. The rest of the policy is held by `scripts/lib/web-config.test.mjs`, and
// by the GUI suite, which fails on anything that the browser refuses because of it.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Button, Dialog, Modal, ModalOverlay } from 'react-aria-components';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SessionGate } from '../src/session/SessionGate.tsx';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const NGINX = readFileSync(join(import.meta.dirname, '../nginx.conf'), 'utf8');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the content security policy and React Aria', () => {
  /** The styles in the page as the policy names them. */
  const hashesInThePage = () =>
    [...document.head.querySelectorAll('style')].map(
      ({ textContent }) => `sha256-${createHash('sha256').update(textContent).digest('base64')}`,
    );

  it('names the two styles that React Aria writes into the page by their hashes, and no other', () => {
    // React Aria leaves the first out where it finds itself in a test, and writes the second on
    // iOS alone.
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('navigator', {
      platform: 'iPhone',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
    });
    render(
      <>
        <Button>Something to press</Button>
        <ModalOverlay isOpen>
          <Modal>
            <Dialog aria-label="Something over the page">What it says</Dialog>
          </Modal>
        </ModalOverlay>
      </>,
    );
    const written = hashesInThePage();
    expect(written).toHaveLength(2);
    // When this fails after an update of React Aria: see what it writes now, and put the hash of
    // that into the policy.
    const named = [...NGINX.matchAll(/'(sha256-[^']+)'/g)].map((match) => match[1]);
    expect([...named].sort()).toEqual([...written].sort());
  });
});

describe('a call of the session routes that nginx refuses', () => {
  useFixtureServer();

  it('reads as too many attempts on the sign-in screen, which goes on at the next try', async () => {
    // What nginx answers, with the values of its variables.
    const answer = (/return 429 '(\{[^']*\})';/.exec(NGINX)?.[1] ?? '')
      .replace('$request_method', 'GET')
      .replace('$refused_path', '/api/session')
      .replace('$time_iso8601', '2026-12-26T10:00:00+00:00');
    const refusal = () =>
      HttpResponse.json(JSON.parse(answer) as Record<string, string | number>, { status: 429 });
    const signedOut = () =>
      HttpResponse.json(
        { statusCode: 401, code: 'Unauthenticated', message: 'Sign in first' },
        { status: 401 },
      );
    // The read of the session is not counted, so nginx never refuses it (`$session_client`).
    server.use(
      http.get('*/api/session', signedOut),
      http.get('*/api/session/methods', refusal, { once: true }),
      http.post('*/api/session', refusal),
    );
    renderWithProviders(
      <SessionGate>
        <p>The models</p>
      </SessionGate>,
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The ways to sign in could not be read: Too many attempts; try again later',
    );
    // The gate stands before both shells, so that both show it (ADR-0020).
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'admin@webarchi-smoke.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many attempts. Wait a minute, then try again.',
    );
  });
});
