// @vitest-environment happy-dom

// A view whose ID is `.` or `..` (issue #489): an address reads such a segment as a step in its
// path, also percent-encoded, so the request for view `..` would be the request for the model. The
// web asks for no such view, in either shell, and says why, naming the Validator's repair.

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { type FolderResponse, UnaddressableIdError } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { followModel } from '../src/api/modelEvents.ts';
import { exportUrl, imageUrl } from '../src/api/queries.ts';
import { csvExportOptions, csvExportUrl } from '../src/exchange/csv.ts';
import { exchangeExportOptions, exchangeExportUrl } from '../src/exchange/exportExchange.ts';
import { templateExportUrl, thumbnailUrl } from '../src/templates/templatesApi.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
/** The model's folder of views. */
const VIEWS_FOLDER = 'e64e9b49';
const DOT_IDS = ['..', '.'] as const;
const name = (id: string) => (id === '..' ? 'Two dots' : 'One dot');

useLayoutHeight(2000);
useFixtureServer();

/** The folder of views of the fixtures, with these objects before its own. */
function serveViewsFolder(objects: FolderResponse['items']) {
  const folder = fixtures.folders[VIEWS_FOLDER];
  if (folder === undefined) {
    throw new Error('No folder of views in the fixtures');
  }
  server.use(
    http.get(`*/api/models/${MODEL}/tree/${VIEWS_FOLDER}`, () =>
      HttpResponse.json({ ...folder, items: [...objects, ...folder.items] }),
    ),
  );
}

/** The paths of the app-api that the web asked for, as they reached the network. */
let paths: string[] = [];
/**
 * The addresses that the web built its requests from, before the URL standard resolved them: the
 * model's own read and that of view `..` reach the network as the same path.
 */
let built: string[] = [];

/** Whether an address has `.` or `..` as a segment of its path, also percent-encoded. */
const DOT_SEGMENT = /\/(?:\.|%2e){1,2}(?=[/?#]|$)/i;

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
  paths = [];
  built = [];
  const BrowserRequest = globalThis.Request;
  vi.stubGlobal(
    'Request',
    class extends BrowserRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        built.push(
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        );
        super(input, init);
      }
    },
  );
  server.events.on('request:start', ({ request }) => {
    paths.push(new URL(request.url).pathname);
  });
  serveViewsFolder(
    DOT_IDS.map((id) => ({
      id,
      kind: 'view',
      type: 'ArchimateDiagramModel',
      name: name(id),
      label: name(id),
      text: name(id),
      viewpoint: '',
    })),
  );
});
afterEach(() => {
  server.events.removeAllListeners();
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
});

/** The row of the model tree with this title. */
function row(title: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
}

/** What the view tabs and the touch shell's view say when they cannot read a view. */
const UNREADABLE = /cannot be read: no address can name its ID\. New ID in the Validator/;

/** The texts of the alerts on the screen. */
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);

describe('a view with the ID . or .. (#489)', () => {
  for (const id of DOT_IDS) {
    it(`opens view ${id} in the classic shell with a message, and asks for no view`, async () => {
      renderWithProviders(<Workbench modelId={MODEL} />);
      await waitFor(() => {
        expect(row(name(id))).toBeTruthy();
      });
      const before = paths.length;
      fireEvent.click(row(name(id)));
      fireEvent.doubleClick(row(name(id)));
      await waitFor(() => {
        expect(alerts()).toContainEqual(expect.stringMatching(UNREADABLE));
      });
      // The workbench still works: another view opens beside it.
      fireEvent.click(row('Layered View'));
      fireEvent.doubleClick(row('Layered View'));
      await waitFor(() => {
        expect(document.querySelector('[data-view="4056"] svg')).not.toBeNull();
      });
      // No request for the view reached the network, under its own path or the one that the URL
      // makes of it: the model's (`..`) or the views' (`.`).
      const asked = paths.slice(before);
      expect(built.filter((address) => address.endsWith('/views/4056'))).not.toEqual([]);
      expect(built.filter((address) => DOT_SEGMENT.test(address))).toEqual([]);
      expect(asked.filter((path) => path.startsWith(`/api/models/${MODEL}/views/`))).toEqual([
        `/api/models/${MODEL}/views/4056`,
      ]);
    });

    it(`opens view ${id} in the touch shell with a message, and asks for no view`, async () => {
      window.location.hash = `#/models/${MODEL}/views/${encodeURIComponent(id)}`;
      switchShell('touch');
      renderWithProviders(<App />);
      await waitFor(() => {
        expect(alerts()).toContainEqual(expect.stringMatching(UNREADABLE));
      });
      expect(built.filter((address) => DOT_SEGMENT.test(address))).toEqual([]);
      expect(paths.filter((path) => path.includes('/views/'))).toEqual([]);
    });
  }

  // A view with an ordinary ID whose read fails keeps the failure's own message: only an ID that
  // no address names gets the message that names the repair (review of #489).
  const failNormalView = () => {
    server.use(
      http.get(`*/api/models/${MODEL}/views/4056`, () =>
        HttpResponse.json(
          { error: 'Internal Server Error', message: 'Broken store' },
          { status: 500 },
        ),
      ),
    );
  };

  it('says that an ordinary view could not be read in the classic shell, without the repair', async () => {
    failNormalView();
    renderWithProviders(<Workbench modelId={MODEL} />);
    await waitFor(() => {
      expect(row('Layered View')).toBeTruthy();
    });
    fireEvent.click(row('Layered View'));
    fireEvent.doubleClick(row('Layered View'));
    await waitFor(() => {
      expect(alerts()).toContainEqual(expect.stringMatching(/^The view could not be read: /));
    });
    expect(alerts()).not.toContainEqual(expect.stringMatching(UNREADABLE));
  });

  it('says that an ordinary view could not be read in the touch shell, without the repair', async () => {
    failNormalView();
    window.location.hash = `#/models/${MODEL}/views/4056`;
    switchShell('touch');
    renderWithProviders(<App />);
    await waitFor(() => {
      expect(alerts()).toContainEqual(expect.stringMatching(/^The view could not be read: /));
    });
    expect(alerts()).not.toContainEqual(expect.stringMatching(UNREADABLE));
  });

  it('shows why the properties of an element or a folder with such an ID cannot be read', async () => {
    // An ID names one object of a model, so the element and the folder take the views' place.
    serveViewsFolder([
      {
        id: '..',
        kind: 'element',
        type: 'BusinessActor',
        name: 'Dotted actor',
        label: 'Dotted actor',
        text: 'Dotted actor',
        usedInViews: false,
      },
      {
        id: '.',
        kind: 'folder',
        type: 'Folder',
        name: 'Dotted folder',
        label: 'Dotted folder',
        text: 'Dotted folder',
        folderType: 'user',
        hasChildren: true,
      },
    ]);
    renderWithProviders(<Workbench modelId={MODEL} />);
    for (const title of ['Dotted actor', 'Dotted folder']) {
      await waitFor(() => {
        expect(row(title)).toBeTruthy();
      });
      fireEvent.click(row(title));
      // The client's refusal in the catalogue's text, which names the repair; the panel stays.
      const id = title === 'Dotted actor' ? '..' : '.';
      await waitFor(() => {
        expect(alerts()).toContainEqual(
          expect.stringContaining(
            `No address can name the ID ${id}. New ID in the Validator gives the object an ID that one can.`,
          ),
        );
      });
    }
    expect(built.filter((address) => DOT_SEGMENT.test(address))).toEqual([]);
  });

  it('builds no address of its own with such an ID of a model or a template', () => {
    // The app-api gives no model or template such an ID (ADR-0007); a request with one would name
    // another resource, so the address is refused before anything is sent.
    for (const id of DOT_IDS) {
      for (const build of [
        () => imageUrl(id, 'images/a.png'),
        () => exportUrl(id),
        () => csvExportUrl(id, csvExportOptions()),
        () => exchangeExportUrl(id, exchangeExportOptions()),
        () =>
          followModel(id, {} as Parameters<typeof followModel>[1], {
            connect: () => {
              throw new Error('connected');
            },
          }),
        () => thumbnailUrl(id, 1),
        () => templateExportUrl(id),
      ]) {
        expect(build).toThrow(UnaddressableIdError);
      }
    }
    expect(exportUrl('m 1')).toBe('/api/models/m%201/export');
  });
});
