// Another user's changes in an open view (ADR-0019, issue #145): two users have the same view of a
// copy of Archisurance open, the admin here and an editor made for the test in a browser context of
// their own. The editor renames an element and moves its figure in the view, and creates and deletes
// a relationship; each shows in the admin's open workbench within 2 s, without a reload or a return
// to the window, while the admin's zoom, selection, and a name being typed stay as they were. The
// user and the model are made and deleted by the test.

import { expect, test, type Page } from '@playwright/test';

import { MUTATION_HEADERS, SIGNED_OUT, WEB_URL } from '../auth.ts';
import { GUI_MAIL_DOMAIN, firstSignIn } from '../mailpit.ts';
import {
  boxOf,
  deleteModel,
  dragTo,
  figure,
  importArchisurance,
  openModel,
  propertiesTab,
  treeRow,
  viewRoot,
} from '../support.ts';

const LAYERED = '4056';
const PASSWORD = 'a password for the gui editor';
/**
 * How long the other user may wait for a change: the acceptance of issue #145, "a change by one
 * shows in the other within 2 seconds". A guard of that promise, not a wait for a state, so it
 * stays below the suite's default of 20 s for `expect`: what the event stream replaces comes later
 * (the browser connects again after 3 s, the web after a refusal from 5 s, and a read is fresh for
 * 60 s, ADR-0019), so a stream that lost the change and connected again would pass a wait of 20 s.
 * The clock starts when the editor's write is answered, after the app-api announced the change.
 * The spec runs alone (`ALONE` in `playwright.config.ts`, #232), as beside the other workers'
 * writes the reads after an event come late.
 */
const LIVE_MS = 2_000;

/** The transform of a figure's node: where the engine places it. */
const placeOf = (page: Page, text: string) => figure(page, LAYERED, text).getAttribute('transform');

test("shows another user's rename, move, and relationship within 2 s, keeping the zoom, the selection, and a name being typed", async ({
  page,
  request,
  browser,
}) => {
  const name = `gui-live-${Date.now().toString(36)}`;
  const email = `${name}@${GUI_MAIL_DOMAIN}`;
  const created = await request.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email,
      displayName: `GUI ${name}`,
      level: 'user',
      password: PASSWORD,
      mustChangePassword: false,
    },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  const modelId = await importArchisurance(request);
  const given = await request.put(`/api/models/${modelId}/access/${userId}`, {
    headers: MUTATION_HEADERS,
    data: { role: 'editor' },
  });
  expect(given.status()).toBe(200);
  const context = await browser.newContext({
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true,
    storageState: SIGNED_OUT,
  });
  try {
    // The editor opens the view in a context of their own.
    const theirs = await context.newPage();
    await theirs.goto(`/#/models/${modelId}/views/${LAYERED}`);
    await firstSignIn(theirs, email, PASSWORD);
    await expect(figure(theirs, LAYERED, 'Insurant')).toBeVisible();

    // The admin opens the same view, selects Client, zooms in, and starts typing a name. At 150%
    // Client and Insurant are out of the view's sight, where they are still drawn.
    await openModel(page, modelId);
    await treeRow(page, 'Layered View', 3).dblclick();
    await expect(figure(page, LAYERED, 'Insurant')).toBeVisible();
    await figure(page, LAYERED, 'Client').click({ position: { x: 8, y: 30 } });
    const selected = page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' });
    await expect(selected).toBeVisible();
    await page.getByRole('button', { name: 'Zoom In' }).click();
    await expect(page.getByRole('button', { name: 'Normal (100%)' })).toHaveText('150%');
    await expect(selected).toBeVisible();
    const viewport = await viewRoot(page, LAYERED).getAttribute('transform');
    const nameField = page.getByRole('textbox', { name: 'Name:' });
    await nameField.fill('Client, being typed');

    // The editor renames Insurant in place.
    await figure(theirs, LAYERED, 'Insurant').click({ position: { x: 8, y: 30 } });
    await theirs.keyboard.press('F2');
    const label = theirs.getByRole('textbox', { name: 'Label' });
    await expect(label).toHaveValue('Insurant');
    await label.fill('Policyholder');
    await label.press('Enter');
    await expect(theirs.getByRole('button', { name: 'Undo Rename' })).toBeVisible();
    await expect(figure(page, LAYERED, 'Policyholder')).toBeAttached({ timeout: LIVE_MS });
    // The admin's zoom, selection, and the name being typed stay.
    await expect(nameField).toHaveValue('Client, being typed');
    await expect(selected).toBeVisible();
    await expect(page.getByRole('button', { name: 'Normal (100%)' })).toHaveText('150%');
    expect(await viewRoot(page, LAYERED).getAttribute('transform')).toBe(viewport);
    await nameField.fill('Client');
    await nameField.press('Enter');

    // The editor moves the figure; the admin's figure follows to the same place.
    const before = await placeOf(page, 'Policyholder');
    const box = await boxOf(figure(theirs, LAYERED, 'Policyholder'));
    await dragTo(theirs, figure(theirs, LAYERED, 'Policyholder'), {
      x: box.x + box.width / 2 + 60,
      y: box.y + box.height / 2 + 36,
    });
    await expect(theirs.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
    const moved = await placeOf(theirs, 'Policyholder');
    expect(moved).not.toBe(before);
    await expect(figure(page, LAYERED, 'Policyholder')).toHaveAttribute('transform', moved ?? '', {
      timeout: LIVE_MS,
    });
    await expect(selected).toBeVisible();

    // The editor creates a relationship from Client to Policyholder and deletes it again; the
    // admin's analysis of Client shows it and then no longer.
    await propertiesTab(page, 'Analysis').click();
    const relations = page.getByRole('list', { name: 'Model Relations:' });
    const association = relations.getByRole('button', {
      name: 'Association relation (Client - Policyholder)',
    });
    await expect(relations).toBeVisible();
    await expect(association).toHaveCount(0);
    const idOf = async (text: string) => {
      const response = await theirs.request.get(
        `/api/models/${modelId}/search?text=${encodeURIComponent(text)}&types=BusinessActor,BusinessRole`,
      );
      const { matches } = (await response.json()) as { matches: { id: string; name: string }[] };
      const match = matches.find((each) => each.name === text);
      expect(match, text).toBeDefined();
      return match?.id ?? '';
    };
    const relationship = `live-${Date.now().toString(36)}`;
    const operate = async (operation: Record<string, unknown>) => {
      const response = await theirs.request.post(`/api/models/${modelId}/operations`, {
        headers: MUTATION_HEADERS,
        data: { operation },
      });
      expect(response.status(), await response.text()).toBe(200);
    };
    await operate({
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: await idOf('Client'),
      target: await idOf('Policyholder'),
      id: relationship,
    });
    await expect(association).toBeVisible({ timeout: LIVE_MS });
    const versions = await theirs.request.get(
      `/api/models/${modelId}/versions?ids=${relationship}`,
    );
    const { items } = (await versions.json()) as { items: { version: string }[] };
    await operate({
      type: 'delete',
      targets: [{ target: { kind: 'concept', id: relationship }, expected: items[0]?.version }],
    });
    await expect(association).toHaveCount(0, { timeout: LIVE_MS });
    await expect(selected).toBeVisible();
  } finally {
    await context.close();
    await deleteModel(request, modelId);
    const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
  }
});

test('sends the user back to the library when another user deletes the open model', async ({
  page,
  request,
}) => {
  const modelId = await importArchisurance(request);
  try {
    await openModel(page, modelId);
    await treeRow(page, 'Layered View', 3).dblclick();
    await expect(figure(page, LAYERED, 'Client')).toBeVisible();
    // The deletion comes from another session (the `request` fixture), not from this tab.
    await deleteModel(request, modelId);
    await expect(page.getByRole('heading', { level: 1, name: 'WebArchi' })).toBeVisible({
      timeout: LIVE_MS,
    });
    await expect(page.getByText('Archisurance was deleted.')).toBeVisible();
  } finally {
    await deleteModel(request, modelId);
  }
});
