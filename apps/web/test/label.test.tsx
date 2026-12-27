// @vitest-environment happy-dom

// The Label tab (iteration 13, workset 6), as Archi's LabelRendererSection edits: the label
// expression of the selected components or folders, applied when the field loses the focus as one
// "Set expression", with WebArchi's preview of the label that the app-api renders.

import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { folderQuery, viewQuery } from '../src/api/queries.ts';
import { useEditingActions } from '../src/editing/EditingContext.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

const LAYERED = '4056';
const versions = fixtures.views[LAYERED]?.versions ?? {};
const BUSINESS = '8c90fdfa';

const client: Selected = {
  id: '1337',
  kind: 'element',
  type: 'BusinessActor',
  label: 'Client',
  component: { viewId: LAYERED, id: '4071' },
};
const insurant: Selected = {
  id: '1368',
  kind: 'element',
  type: 'BusinessRole',
  label: 'Insurant',
  component: { viewId: LAYERED, id: '4072' },
};
const business: Selected = {
  id: BUSINESS,
  kind: 'folder',
  type: 'Folder',
  label: 'Business',
  folderType: 'business',
};

/** The operations sent, and the previews asked for, answered as the app-api would. */
function routes() {
  const sent: OperationRequest[] = [];
  const previews: string[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
    http.get('*/api/models/:modelId/views/:viewId/label-preview', ({ request }) => {
      const url = new URL(request.url);
      const expression = url.searchParams.get('expression') ?? '';
      previews.push(`${url.searchParams.get('component') ?? ''}:${expression}`);
      return HttpResponse.json({ text: expression === '' ? null : `[${expression}]` });
    }),
    http.get('*/api/models/:modelId/tree/:folderId/label-preview', ({ request }) => {
      const expression = new URL(request.url).searchParams.get('expression') ?? '';
      return HttpResponse.json({
        text: expression === '' ? null : `{${expression}}`,
        object: { id: '1337', name: 'Client' },
      });
    }),
  );
  return { sent, previews };
}

function Choose({ selection }: { selection: readonly Selected[] }) {
  const { select } = useWorkbench();
  const { undo } = useEditingActions();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          select(selection);
        }}
      >
        Choose
      </button>
      <button type="button" onClick={() => void undo()}>
        Undo
      </button>
    </>
  );
}

let queries: QueryClient | undefined;

async function openLabel(chosen: readonly Selected[]) {
  ({ client: queries } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <Choose selection={chosen} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  ));
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
  fireEvent.click(await screen.findByRole('tab', { name: 'Label' }));
  return screen.findByRole('textbox', { name: 'Label Expression' });
}

const preview = () => screen.getByRole('status', { name: 'Preview:' });

describe('the Label tab', () => {
  it('previews the expression being typed, and applies it when the field loses the focus', async () => {
    const { sent, previews } = routes();
    const field = await openLabel([client]);
    expect(field.getAttribute('placeholder')).toBe('Add an expression here');
    fireEvent.change(field, { target: { value: '${name} (${type})' } });
    await waitFor(() => {
      expect(preview().textContent).toBe('[${name} (${type})]');
    });
    expect(previews).toContain('4071:${name} (${type})');
    expect(sent).toHaveLength(0);
    fireEvent.blur(field);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setLabelExpression',
      target: { kind: 'component', id: '4071' },
      expression: '${name} (${type})',
      expected: versions['4071'],
    });
  });

  it('applies on Ctrl+Enter, to every selected component as one command', async () => {
    const { sent } = routes();
    const field = await openLabel([client, insurant]);
    fireEvent.change(field, { target: { value: '${name}' } });
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'compound',
      operations: ['4071', '4072'].map((id) => ({
        type: 'setLabelExpression',
        target: { kind: 'component', id },
        expression: '${name}',
        expected: versions[id],
      })),
    });
  });

  it('asks no preview for an expression longer than the preview takes, and still applies it', async () => {
    const { sent, previews } = routes();
    const field = await openLabel([client]);
    const long = `\${name} ${'x'.repeat(2000)}`;
    fireEvent.change(field, { target: { value: long } });
    await waitFor(() => {
      expect(preview().textContent).toBe(
        'No preview for an expression of more than 2000 characters.',
      );
    });
    expect(previews.some((each) => each.includes('x'.repeat(2000)))).toBe(false);
    fireEvent.blur(field);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'setLabelExpression', expression: long });
  });

  it('applies once when the field is left after Ctrl+Enter, also after an Undo that waits (#573)', async () => {
    const { sent } = routes();
    const answer = gate();
    server.use(
      http.post('*/api/models/:modelId/operations', async () => {
        await answer.passed;
        return undefined;
      }),
    );
    const field = await openLabel([client]);
    fireEvent.change(field, { target: { value: '${name}' } });
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.focus(field);
    fireEvent.blur(field);
    answer.open();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    await readsSettled();
    expect(sent.map(({ operation }) => operation.type)).toEqual([
      'setLabelExpression',
      recorded.renameResult.inverse.type,
    ]);
  });

  it('applies nothing when the expression is unchanged', async () => {
    const { sent } = routes();
    const field = await openLabel([client]);
    fireEvent.blur(field);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(sent).toHaveLength(0);
  });

  it('applies a draft at the version on which the typing began, so that a later change conflicts', async () => {
    const { sent } = routes();
    const field = await openLabel([client]);
    fireEvent.change(field, { target: { value: '${name} draft' } });
    // Someone else changes the object meanwhile, and a read brings its new version.
    const view = viewQuery(fixtures.MODEL_ID, LAYERED);
    // React Query tells its observers after a tick: the panel shows the new version before the blur.
    await act(async () => {
      queries?.setQueryData(view.queryKey, (old) =>
        old === undefined ? old : { ...old, versions: { ...old.versions, '4071': 'v-later' } },
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    fireEvent.blur(field);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ expected: versions['4071'] });
  });

  it('applies a folder’s draft at the version on which the typing began', async () => {
    const { sent } = routes();
    const field = await openLabel([business]);
    fireEvent.change(field, { target: { value: '${name} draft' } });
    const folder = folderQuery(fixtures.MODEL_ID, BUSINESS);
    await act(async () => {
      queries?.setQueryData(folder.queryKey, (old) =>
        old === undefined ? old : { ...old, version: 'v-later' },
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    fireEvent.blur(field);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ expected: fixtures.folders[BUSINESS]?.version });
  });

  it('says when a folder holds no item to preview', async () => {
    routes();
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId/label-preview', () =>
        HttpResponse.json({ text: null }),
      ),
    );
    const field = await openLabel([business]);
    fireEvent.change(field, { target: { value: '${name}!' } });
    await waitFor(() => {
      expect(preview().textContent).toBe('(the folder holds no concepts or views of its own)');
    });
  });

  it('sets the expression of a folder, with a preview of its first item', async () => {
    const { sent } = routes();
    const field = await openLabel([business]);
    fireEvent.change(field, { target: { value: '${name}!' } });
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'Preview:' }).textContent).toBe('{${name}!}');
    });
    expect(screen.getByText('Preview of Client:')).toBeTruthy();
    fireEvent.blur(field);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setLabelExpression',
      target: { kind: 'folder', id: BUSINESS },
      expression: '${name}!',
      expected: fixtures.folders[BUSINESS]?.version,
    });
  });
});
