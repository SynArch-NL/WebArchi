// @vitest-environment happy-dom

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConceptDetails } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { useEffect } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 4000,
  });
});
afterAll(() => {
  if (offsetHeight !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  }
});
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
});

/** The workbench's `select`, for the test to select as the model tree would. */
let selectInTest: (selected: Selected) => void = () => undefined;

function Select({ selected }: { selected?: Selected }) {
  const { select } = useWorkbench();
  selectInTest = select;
  useEffect(() => {
    if (selected !== undefined) {
      select(selected);
    }
  }, [select, selected]);
  return null;
}

function renderPanel(selected?: Selected, withTree = false) {
  return renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID}>
      {withTree ? <ModelTree /> : null}
      <Select {...(selected === undefined ? {} : { selected })} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  );
}

const conceptNamed = (name: string, kind?: string): ConceptDetails => {
  const concept = Object.values(fixtures.concepts).find(
    (each) => (kind === undefined || each.kind === kind) && (name === '' || each.name === name),
  );
  if (concept === undefined) {
    throw new Error(`No concept ${name} in the fixtures`);
  }
  return concept;
};
const asSelected = (concept: ConceptDetails): Selected => ({
  id: concept.id,
  kind: concept.kind,
  type: concept.type,
  label: concept.label,
});
const field = (label: string) => screen.getByLabelText(label);
const tab = (name: string) => screen.getByRole('tab', { name });
/** The text of the option chosen in a list field. */
const chosen = (label: string) =>
  (field(label) as HTMLSelectElement).selectedOptions[0]?.textContent ?? '';
const title = () => screen.getByRole('heading', { level: 2 }).textContent;

describe('the properties panel', () => {
  it('asks for a selection while there is none', () => {
    renderPanel();
    expect(screen.getByText('Select something in the model tree.')).toBeTruthy();
  });

  it('shows the model: name, file, and purpose, and its properties', async () => {
    renderPanel({ id: fixtures.MODEL_ID, kind: 'model', type: 'ArchimateModel', label: 'x' });
    expect(await screen.findByRole('heading', { name: 'Archisurance' })).toBeTruthy();
    expect(field('Name:')).toHaveProperty('value', fixtures.model.name);
    expect(field('File:')).toHaveProperty('value', fixtures.model.source ?? '');
    expect(field('Purpose:')).toHaveProperty('value', fixtures.model.purpose);
    expect(screen.queryByRole('tab', { name: 'Analysis' })).toBeNull();
    fireEvent.click(tab('Properties'));
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual(
      fixtures.model.properties.length === 0
        ? ['No properties.']
        : fixtures.model.properties.map((property) => `${property.key}${property.value}`),
    );
  });

  it('shows a folder: name and documentation, its properties, and its label expression', async () => {
    const actors = Object.values(fixtures.folders).find((each) => each.folder.name === 'Actors');
    if (actors === undefined) {
      throw new Error('No Actors folder in the fixtures');
    }
    renderPanel({ id: actors.folder.id, kind: 'folder', type: 'Folder', label: 'Actors' });
    expect(await screen.findByRole('heading', { name: 'Actors' })).toBeTruthy();
    expect(field('Name:')).toHaveProperty('value', 'Actors');
    expect(field('Documentation:')).toHaveProperty('value', actors.documentation);
    // A folder's label expression renders its contents in the model tree (iteration 13).
    expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual([
      'Main',
      'Properties',
      'Label',
    ]);
  });

  it("shows a concept with Archi's title, its specialization, and its analysis", async () => {
    const client = conceptNamed('Client');
    renderPanel(asSelected(client));
    expect(await screen.findByRole('heading', { name: 'Client (Business Actor)' })).toBeTruthy();
    expect(chosen('Specialization:')).toBe(client.specializations[0]?.name ?? '(none)');
    fireEvent.click(tab('Analysis'));
    const relations = await screen.findByRole('list', { name: 'Model Relations:' });
    expect(
      within(relations)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual((fixtures.relations[client.id]?.items ?? []).map((item) => item.relationship.text));
    const views = await screen.findByRole('list', { name: 'Used in Views:' });
    expect(
      within(views)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual((fixtures.conceptViews[client.id]?.items ?? []).map((view) => view.label));
  });

  it('shows what the type of a relationship adds, and its ends in the title', async () => {
    const relationship = conceptNamed('', 'relationship');
    renderPanel(asSelected(relationship));
    const source = relationship.source?.label ?? '';
    const target = relationship.target?.label ?? '';
    expect(
      await screen.findByRole('heading', {
        name: new RegExp(`\\(${source} - ${target}\\)$`),
      }),
    ).toBeTruthy();
    if (relationship.accessType !== undefined) {
      expect(field('Access Type:')).toBeTruthy();
    }
    if (relationship.directed !== undefined) {
      expect(field('Directed:')).toHaveProperty('checked', relationship.directed);
    }
  });

  it("shows a view's viewpoint", async () => {
    renderPanel({ id: '4056', kind: 'view', type: 'ArchimateDiagramModel', label: 'Layered View' });
    expect(await screen.findByRole('heading', { name: 'Layered View' })).toBeTruthy();
    expect(chosen('Viewpoint:')).toBe('Layered');
  });

  it('shows unused relationships in italics, as Archi', async () => {
    const client = conceptNamed('Client');
    const relations = fixtures.relations[client.id];
    const first = relations?.items[0];
    if (relations === undefined || first === undefined) {
      throw new Error('Client has no recorded relations');
    }
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/concepts/${client.id}/relations`, () =>
        HttpResponse.json({
          items: relations.items.map((item, index) => ({
            ...item,
            relationship: { ...item.relationship, usedInViews: index !== 0 },
          })),
        }),
      ),
    );
    renderPanel(asSelected(client));
    await screen.findByRole('heading', { name: 'Client (Business Actor)' });
    fireEvent.click(tab('Analysis'));
    const item = await screen.findByRole('button', { name: first.relationship.text });
    expect(within(item).getByText(first.relationship.text).className).toMatch(/unused/);
  });

  // The sanitising itself is tested in markdown.test.ts, in jsdom: DOMPurify sanitises wrongly in
  // happy-dom.
  it('shows documentation as text, or as Markdown, and keeps that choice', async () => {
    const client = conceptNamed('Client');
    const documentation = '**bold** ++inserted++ ~~struck~~ [Archi](https://www.archimatetool.com)';
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/concepts/${client.id}`, () =>
        HttpResponse.json({ ...client, documentation }),
      ),
    );
    renderPanel(asSelected(client));
    await screen.findByRole('heading', { name: 'Client (Business Actor)' });
    expect(field('Documentation:')).toHaveProperty('value', documentation);

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const rendered = field('Documentation:');
    await waitFor(() => {
      expect(rendered.querySelector('strong')).not.toBeNull();
    });
    expect(rendered.querySelector('strong')?.textContent).toBe('bold');
    expect(rendered.querySelector('ins')?.textContent).toBe('inserted');
    expect(rendered.querySelector('s')?.textContent).toBe('struck');
    expect(within(rendered).getByRole('link', { name: 'Archi' })).toBeTruthy();
    cleanup();

    // The choice holds for the next documentation, as Archi's preference does.
    renderPanel(asSelected(client));
    await screen.findByRole('heading', { name: 'Client (Business Actor)' });
    expect(screen.getByRole('button', { name: 'Text' })).toBeTruthy();
  });

  it('keeps the chosen tab for the next selection that has it', async () => {
    const client = conceptNamed('Client');
    const customer = conceptNamed('Customer');
    renderPanel(asSelected(client));
    await screen.findByRole('heading', { name: 'Client (Business Actor)' });
    fireEvent.click(tab('Analysis'));
    act(() => {
      selectInTest(asSelected(customer));
    });
    await screen.findByRole('heading', { name: /^Customer/ });
    expect(tab('Analysis').getAttribute('aria-selected')).toBe('true');
    // A view has no analysis: its main tab shows, and the analysis comes back after it.
    act(() => {
      selectInTest({ id: '4056', kind: 'view', type: 'ArchimateDiagramModel', label: 'Layered' });
    });
    await screen.findByRole('heading', { name: 'Layered View' });
    expect(tab('Main').getAttribute('aria-selected')).toBe('true');
    act(() => {
      selectInTest(asSelected(client));
    });
    await screen.findByRole('heading', { name: 'Client (Business Actor)' });
    expect(tab('Analysis').getAttribute('aria-selected')).toBe('true');
  });

  it('shows a relationship of the analysis in the model tree on a double click', async () => {
    const client = conceptNamed('Client');
    const relation = fixtures.relations[client.id]?.items[0];
    if (relation === undefined) {
      throw new Error('Client has no recorded relations');
    }
    renderPanel(undefined, true);
    // The tree selects the model when it opens; then the user selects Client.
    await screen.findByRole('heading', { name: 'Archisurance' });
    act(() => {
      selectInTest(asSelected(client));
    });
    await screen.findByRole('heading', { name: 'Client (Business Actor)' });
    fireEvent.click(tab('Analysis'));
    fireEvent.doubleClick(await screen.findByRole('button', { name: relation.relationship.text }));
    await waitFor(() => {
      const selected = screen
        .getAllByRole('treeitem')
        .filter((row) => row.getAttribute('aria-selected') === 'true');
      expect(selected.map((row) => row.title)).toEqual([relation.relationship.text]);
    });
    // The tree's selection is the panel's: it shows the relationship now.
    await waitFor(() => {
      expect(title()).toMatch(/\(Client - /);
    });
  });

  it('says so when the properties cannot be read', async () => {
    const client = conceptNamed('Client');
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/concepts/${client.id}`, () =>
        HttpResponse.json(
          { statusCode: 503, message: 'HealthyData is unavailable', code: 'StorageUnavailable' },
          { status: 503 },
        ),
      ),
    );
    renderPanel(asSelected(client));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The properties could not be read: HealthyData is unavailable',
    );
  });
});
