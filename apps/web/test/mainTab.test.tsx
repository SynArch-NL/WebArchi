// @vitest-environment happy-dom

// The Main tab edited in place (iteration 10), as Archi's property sections edit: documentation
// and purpose on Ctrl+Enter or leaving the field (Enter is a new line), the specialization of the
// concept's class, the fields of a relationship's class and of a junction, and the viewpoint of a
// view, each applied to every selected object that it applies to, with the versions as read.

import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConceptDetails, Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

const client = fixtures.concepts['1337'];
const customer = fixtures.concepts['521'];
if (client === undefined || customer === undefined) {
  throw new Error('The fixtures lack Client or Customer');
}

const asSelected = (concept: ConceptDetails): Selected => ({
  id: concept.id,
  kind: concept.kind,
  type: concept.type,
  label: concept.label,
});

/** The operations sent, answered with a recorded result; versions as `v-<id>`. */
function editingRoutes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
    http.get('*/api/models/:modelId/versions', ({ request }) => {
      const ids = new URL(request.url).searchParams.getAll('ids');
      return HttpResponse.json({
        items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
        missing: [],
      });
    }),
  );
  return sent;
}

/** A concept of another class than the fixtures have, answered by the concept route. */
function withConcept(details: ConceptDetails) {
  server.use(
    http.get(`*/api/models/:modelId/concepts/${details.id}`, () => HttpResponse.json(details)),
    http.get(`*/api/models/:modelId/concepts/${details.id}/relations`, () =>
      HttpResponse.json({ items: [] }),
    ),
    http.get(`*/api/models/:modelId/concepts/${details.id}/views`, () =>
      HttpResponse.json({ items: [] }),
    ),
  );
  return details;
}

function Choose({ selection }: { selection: readonly Selected[] }) {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select(selection);
      }}
    >
      Choose
    </button>
  );
}

function renderPanel(chosen: readonly Selected[]) {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <Choose selection={chosen} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  );
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
}

const field = (label: string) => screen.getByLabelText(label);
const options = (label: string) =>
  Array.from((field(label) as HTMLSelectElement).options, (option) => option.textContent);

describe('the Main tab', () => {
  it('applies documentation on Ctrl+Enter, with the version the panel read', async () => {
    const sent = editingRoutes();
    renderPanel([asSelected(client)]);
    const documentation = await screen.findByRole('textbox', { name: 'Documentation:' });
    fireEvent.change(documentation, { target: { value: 'First line' } });
    // Enter is a new line, as in Archi's documentation field.
    fireEvent.keyDown(documentation, { key: 'Enter' });
    fireEvent.change(documentation, { target: { value: 'First line\nSecond line' } });
    expect(sent).toHaveLength(0);
    fireEvent.keyDown(documentation, { key: 'Enter', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      operation: {
        type: 'setDocumentation',
        target: { kind: 'concept', id: client.id },
        documentation: 'First line\nSecond line',
        expected: client.version,
      },
    });
  });

  it("applies the model's purpose when the field loses the focus", async () => {
    const sent = editingRoutes();
    renderPanel([{ id: fixtures.MODEL_ID, kind: 'model', type: 'ArchimateModel', label: 'A' }]);
    const purpose = await screen.findByRole('textbox', { name: 'Purpose:' });
    fireEvent.change(purpose, { target: { value: 'A new purpose' } });
    fireEvent.blur(purpose);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      operation: { type: 'setPurpose', purpose: 'A new purpose', expected: fixtures.model.version },
    });
  });

  it("changes the model's ARM settings in its ARM tab, and a second change before the model is read again keeps the first (#570)", async () => {
    const sent = editingRoutes();
    // The app-api answers the model's new version, which this client's own edit made.
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        return HttpResponse.json({
          ...recorded.renameResult,
          versions: [{ target: { kind: 'model' }, version: 'model-after' }],
          inverse: body.operation,
        });
      }),
    );
    renderPanel([{ id: fixtures.MODEL_ID, kind: 'model', type: 'ArchimateModel', label: 'A' }]);
    fireEvent.click(await screen.findByRole('tab', { name: 'ARM' }));
    const offered = await screen.findByRole('group', {
      name: 'Relation types offered when creating new relations:',
    });
    // Archi's defaults: Composition is offered, and the offered types are enabled.
    expect(
      within(offered).getByRole<HTMLInputElement>('checkbox', { name: 'Composition relation' })
        .checked,
    ).toBe(true);
    expect((offered as HTMLFieldSetElement).disabled).toBe(false);
    fireEvent.click(within(offered).getByRole('checkbox', { name: 'Flow relation' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setArmSettings',
      settings: {
        ...fixtures.model.arm,
        newRelationsTypes: [
          'CompositionRelationship',
          'AggregationRelationship',
          'AccessRelationship',
          'AssignmentRelationship',
          'RealizationRelationship',
          'SpecializationRelationship',
          'FlowRelationship',
        ],
      },
      expected: fixtures.model.version,
    });
    // Before the model is read again, the next change is made on what the own edit left, with Flow, at
    // the version after it, and not on the settings as read, which would take Flow away again.
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Enable implicit connections in Views for nested elements',
      }),
    );
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toEqual({
      type: 'setArmSettings',
      settings: {
        ...(sent[0]?.operation as Extract<Operation, { type: 'setArmSettings' }>).settings,
        useNestedConnections: false,
      },
      expected: 'model-after',
    });
  });

  it("offers the specializations of the concept's class, and applies one to every concept of it", async () => {
    const sent = editingRoutes();
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}`, () =>
        HttpResponse.json({
          ...fixtures.model,
          profiles: [
            { id: 'p-z', name: 'Zealot', conceptType: 'BusinessActor' },
            { id: 'p-a', name: 'Agent', conceptType: 'BusinessActor' },
            { id: 'p-r', name: 'Representative', conceptType: 'BusinessRole' },
          ],
        }),
      ),
    );
    const other = withConcept({ ...client, id: 'id-other-actor', name: 'Other' });
    renderPanel([asSelected(client), asSelected(customer), asSelected(other)]);
    await screen.findByRole('heading', { name: '(Multiple Selection)' });
    await waitFor(() => {
      expect(options('Specialization:')).toEqual(['(none)', 'Agent', 'Zealot']);
    });
    fireEvent.change(field('Specialization:'), { target: { value: 'p-a' } });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The role is of another class, so the specialization leaves it alone. Client, which the
    // panel shows, expects the version it was shown at; the other its version as read now.
    expect(sent[0]).toEqual({
      operation: {
        type: 'compound',
        operations: [
          { id: client.id, expected: client.version },
          { id: other.id, expected: `v-${other.id}` },
        ].map(({ id, expected }) => ({
          type: 'setSpecialization',
          target: { kind: 'concept', id },
          profile: 'p-a',
          expected,
        })),
      },
    });
  });

  it("edits the fields of a relationship's class: access type, direction, and strength", async () => {
    const sent = editingRoutes();
    const access = withConcept({
      ...client,
      id: 'id-access',
      kind: 'relationship',
      type: 'AccessRelationship',
      name: '',
      accessType: 'write',
    });
    renderPanel([asSelected(access)]);
    await waitFor(() => {
      expect(options('Access Type:')).toEqual(['Access', 'Read', 'Write', 'Read/Write']);
    });
    fireEvent.change(field('Access Type:'), { target: { value: 'readWrite' } });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setAccessType',
      target: { kind: 'concept', id: 'id-access' },
      accessType: 'readWrite',
      expected: access.version,
    });
    cleanup();

    const association = withConcept({
      ...client,
      id: 'id-association',
      kind: 'relationship',
      type: 'AssociationRelationship',
      name: '',
      directed: false,
    });
    renderPanel([asSelected(association)]);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Directed:' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({ type: 'setDirected', directed: true });
    cleanup();

    const influence = withConcept({
      ...client,
      id: 'id-influence',
      kind: 'relationship',
      type: 'InfluenceRelationship',
      name: '',
      strength: '',
    });
    renderPanel([asSelected(influence)]);
    const strength = await screen.findByRole('textbox', { name: 'Strength:' });
    fireEvent.change(strength, { target: { value: '++' } });
    fireEvent.keyDown(strength, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(sent[2]?.operation).toMatchObject({ type: 'setStrength', strength: '++' });
  });

  it('edits the type of a junction', async () => {
    const sent = editingRoutes();
    const junction = withConcept({
      ...client,
      id: 'id-junction',
      type: 'Junction',
      name: '',
      junctionType: 'and',
    });
    renderPanel([asSelected(junction)]);
    await waitFor(() => {
      expect(options('Type:')).toEqual(['And', 'Or']);
    });
    fireEvent.change(field('Type:'), { target: { value: 'or' } });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'setJunctionType', junctionType: 'or' });
  });

  it('sets the viewpoint of a view from None and every viewpoint', async () => {
    const sent = editingRoutes();
    renderPanel([
      { id: '4056', kind: 'view', type: 'ArchimateDiagramModel', label: 'Layered View' },
    ]);
    await screen.findByRole('heading', { name: 'Layered View' });
    const viewpoints = options('Viewpoint:');
    expect(viewpoints[0]).toBe('None');
    expect(viewpoints).toContain('Layered');
    fireEvent.change(field('Viewpoint:'), { target: { value: '' } });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setViewpoint',
      target: { kind: 'view', id: '4056' },
      viewpoint: '',
      expected: fixtures.views['4056']?.version,
    });
  });

  it('sets the connection router of a view in its Appearance tab (DiagramModelConnectionSection)', async () => {
    const sent = editingRoutes();
    renderPanel([
      { id: '4056', kind: 'view', type: 'ArchimateDiagramModel', label: 'Layered View' },
    ]);
    await screen.findByRole('heading', { name: 'Layered View' });
    fireEvent.click(screen.getByRole('tab', { name: 'Appearance' }));
    await waitFor(() => {
      expect(options('Connection Router:')).toEqual(['Manual', 'Manhattan']);
    });
    expect((field('Connection Router:') as HTMLSelectElement).value).toBe('0');
    fireEvent.change(field('Connection Router:'), { target: { value: '2' } });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setConnectionRouter',
      target: { kind: 'view', id: '4056' },
      connectionRouterType: 2,
      expected: fixtures.views['4056']?.version,
    });
  });

  it('renames several objects with the first at the version it was shown at, so that a change by someone else conflicts', async () => {
    // The versions route answers what is stored now: someone else changed Client since the panel
    // read it.
    const sent = editingRoutes();
    renderPanel([asSelected(client), asSelected(customer)]);
    await screen.findByRole('heading', { name: '(Multiple Selection)' });
    const name = await screen.findByRole('textbox', { name: 'Name:' });
    fireEvent.change(name, { target: { value: 'Party' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'rename',
          target: { kind: 'concept', id: client.id },
          name: 'Party',
          expected: client.version,
        },
        {
          type: 'rename',
          target: { kind: 'concept', id: customer.id },
          name: 'Party',
          expected: `v-${customer.id}`,
        },
      ],
    });
  });

  it('applies a typed text at the version it was typed on, also when the object is read again meanwhile', async () => {
    const sent = editingRoutes();
    let reads = 0;
    server.use(
      http.get(`*/api/models/:modelId/concepts/${client.id}`, () => {
        reads += 1;
        // Someone else changed the documentation; a read after the first shows it.
        return HttpResponse.json(
          reads === 1 ? client : { ...client, documentation: 'Theirs', version: 'theirs' },
        );
      }),
    );
    renderPanel([asSelected(client)]);
    const documentation = await screen.findByRole('textbox', { name: 'Documentation:' });
    fireEvent.change(documentation, { target: { value: 'Mine' } });
    // The browser tab comes back into focus: the panel reads Client again while it is typed in.
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => {
      expect(reads).toBeGreaterThan(1);
    });
    fireEvent.keyDown(documentation, { key: 'Enter', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'setDocumentation',
      documentation: 'Mine',
      expected: client.version,
    });
  });
});
