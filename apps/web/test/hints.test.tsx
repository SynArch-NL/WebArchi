// @vitest-environment happy-dom

import { cleanup, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { HintsPanel, hintKey } from '../src/workbench/hints/HintsPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
});

function Select({ selected }: { selected: Selected }) {
  const { select } = useWorkbench();
  useEffect(() => {
    select(selected);
  }, [select, selected]);
  return null;
}

function renderHints(selected?: Selected) {
  return renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID}>
      {selected === undefined ? null : <Select selected={selected} />}
      <HintsPanel />
    </WorkbenchProvider>,
  );
}

const view = (type: string, viewpoint?: string): Selected => ({
  id: 'v',
  kind: 'view',
  type,
  label: 'A view',
  ...(viewpoint === undefined ? {} : { viewpoint }),
});

describe('the hints panel', () => {
  it('finds a hint as HintsView does: by class, with the viewpoint of an ArchiMate view', () => {
    expect(hintKey({ id: 'm', kind: 'model', type: 'ArchimateModel', label: 'M' })).toBe(
      'ArchimateModel',
    );
    expect(hintKey({ id: 'f', kind: 'folder', type: 'Folder', label: 'F' })).toBe('Folder');
    expect(hintKey({ id: 'a', kind: 'element', type: 'BusinessActor', label: 'A' })).toBe(
      'BusinessActor',
    );
    expect(hintKey(view('ArchimateDiagramModel', 'layered'))).toBe('ArchimateDiagramModellayered');
    expect(hintKey(view('ArchimateDiagramModel', ''))).toBe('ArchimateDiagramModel');
    expect(hintKey(view('SketchModel'))).toBe('SketchModel');
  });

  it('asks for a selection while there is none', () => {
    renderHints();
    expect(screen.getByText('Select something in the model tree.')).toBeTruthy();
  });

  it("shows Archi's hint of a concept type, with its title and icon", async () => {
    renderHints({ id: 'a', kind: 'element', type: 'BusinessActor', label: 'Client' });
    const hint = await screen.findByRole('article', { name: 'Hint: Business Actor' });
    expect(hint.querySelector('h2')?.textContent).toBe('Business Actor');
    expect(hint.querySelector('img')?.getAttribute('src')).toBe(
      '/icons/archimate/business-actor.png',
    );
    expect(hint.textContent).toContain('represents a business entity');
  });

  it('shows the hint of the viewpoint of a view, or of a view without one', async () => {
    renderHints(view('ArchimateDiagramModel', 'layered'));
    expect(await screen.findByRole('article', { name: 'Hint: Layered Viewpoint' })).toBeTruthy();
    cleanup();
    renderHints(view('ArchimateDiagramModel', ''));
    expect(await screen.findByRole('article', { name: 'Hint: View' })).toBeTruthy();
  });

  it('shows nothing for an object without a hint, as Archi', async () => {
    renderHints({ id: 'c', kind: 'view', type: 'CanvasModel', label: 'Canvas' });
    // The hints load; then there is no article and no message.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByText('Reading…')).toBeNull();
  });
});
