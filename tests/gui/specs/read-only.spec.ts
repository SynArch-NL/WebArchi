// A reader's workbench (ADR-0016, iteration 20 workset 8b): a user made for the test, given `reader`
// on an imported model, signs in and opens a view: no palette, a view whose objects a drag neither
// moves nor resizes while the selection tool stays and a double click on the background does not
// zoom (#300), no drag from the model tree to the view or to a folder (#357), no edits in the
// tree's menu, the name field disabled, and Delete refused with a message. Then the admin takes
// the grant away, and the reader's next read sends them back to the library with a message. The
// user and the model are made and deleted by the test.

import { expect, test, type Page, type Request } from '@playwright/test';

import { MUTATION_HEADERS, SIGNED_OUT, WEB_URL } from '../auth.ts';
import { GUI_MAIL_DOMAIN, firstSignIn } from '../mailpit.ts';
import {
  boxOf,
  closeFolders,
  deleteModel,
  figure,
  importArchisurance,
  openFolders,
  treeRow,
  viewCanvas,
  viewRoot,
} from '../support.ts';

const LAYERED = '4056';
const PASSWORD = 'a password for the gui reader';
const READ_ONLY = 'You may read this model, not change it.';

/** Drags from one point to another with the mouse, in steps. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test('shows a reader the model without the palette and the edits, and sends them to the library when the grant goes', async ({
  request,
  browser,
}) => {
  const name = `gui-reader-${Date.now().toString(36)}`;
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
    data: { role: 'reader' },
  });
  expect(given.status()).toBe(200);
  // The reader's own browser context, without the admin's storage state.
  const context = await browser.newContext({
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true,
    storageState: SIGNED_OUT,
  });
  try {
    const theirs = await context.newPage();
    await theirs.goto(`/#/models/${modelId}/views/${LAYERED}`);
    // The first sign-in verifies the address with the mailed code (ADR-0017).
    await firstSignIn(theirs, email, PASSWORD);
    await expect(theirs.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    await expect(theirs.locator(`[data-view="${LAYERED}"] > div > svg`)).toBeVisible();
    await expect(theirs.getByRole('complementary', { name: 'Palette' })).toHaveCount(0);

    // The view's engine is read-only (#300): a drag of an object moves nothing, and the press
    // selects it, as it does for an editor. Nothing was tried, so no message says so.
    const client = figure(theirs, LAYERED, 'Client');
    await expect(client).toBeVisible();
    const place = await client.getAttribute('transform');
    const box = await boxOf(client);
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await drag(theirs, centre, { x: centre.x + 60, y: centre.y + 36 });
    await expect(
      theirs.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
    ).toBeVisible();
    // The selection's marks: its border and the eight handles.
    const marks = viewCanvas(theirs, LAYERED).locator(':scope > g > g:nth-child(4) > rect');
    await expect(marks).toHaveCount(9);
    await expect(client).toHaveAttribute('transform', place ?? '');
    // The handle at its bottom right corner resizes nothing. The handle is measured as an
    // editor's flows measure theirs; the south-east one is the fifth. Its middle is the object's
    // corner, where the object ends, so the press is one pixel inside both: on the handle, which
    // a read-only engine does not take, and on the object, which stays selected.
    const handles = viewCanvas(theirs, LAYERED).locator('[data-handle="primary"]');
    await expect(handles).toHaveCount(8);
    const handle = await boxOf(handles.nth(4));
    expect(handle.width).toBeGreaterThan(4);
    expect(handle.height).toBeGreaterThan(4);
    const grip = { x: handle.x + handle.width / 2 - 1, y: handle.y + handle.height / 2 - 1 };
    await drag(theirs, grip, { x: grip.x + 36, y: grip.y + 24 });
    await expect(client).toHaveAttribute('transform', place ?? '');
    expect(await boxOf(client)).toEqual(box);
    await expect(marks).toHaveCount(9);
    expect(await boxOf(handles.nth(4))).toEqual(handle);
    await expect(
      theirs.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
    ).toBeVisible();
    await expect(theirs.getByText(READ_ONLY)).toHaveCount(0);
    // The selection tool stays. At 10% the view is small in the middle of the area, so its corner
    // is background: a double click there does not zoom, and a click selects the view.
    for (let step = 0; step < 4; step += 1) {
      await theirs.getByRole('button', { name: 'Zoom Out' }).click();
    }
    const zoom = theirs.getByRole('button', { name: 'Normal (100%)' });
    await expect(zoom).toHaveText('10%');
    const area = await boxOf(viewCanvas(theirs, LAYERED));
    const corner = { x: area.x + area.width - 20, y: area.y + area.height - 20 };
    const shown = await viewRoot(theirs, LAYERED).getAttribute('transform');
    await theirs.mouse.dblclick(corner.x, corner.y);
    await expect(
      theirs.getByRole('heading', { level: 2, name: 'Layered View', exact: true }),
    ).toBeVisible();
    // A guard that the double click does not zoom, so a pause and a look rather than a wait for a
    // state: longer than the zoom of a double click by the engine's library would take to show
    // (d3-zoom zooms a double click with a transition of 250 ms; the engine switches that handler
    // off). A busy machine can only make it too short to see a zoom, never fail a view that does
    // not zoom.
    await theirs.waitForTimeout(400);
    await expect(zoom).toHaveText('10%');
    await expect(viewRoot(theirs, LAYERED)).toHaveAttribute('transform', shown ?? '');
    // A marquee from the background around the whole view selects its objects and connections,
    // and moves neither the view nor anything in it.
    await drag(theirs, corner, { x: area.x + 20, y: area.y + 20 });
    await expect(
      theirs.getByRole('heading', { level: 2, name: '(Multiple Selection)' }),
    ).toBeVisible();
    await expect.poll(() => marks.count()).toBeGreaterThan(18);
    await expect(viewRoot(theirs, LAYERED)).toHaveAttribute('transform', shown ?? '');
    await expect(client).toHaveAttribute('transform', place ?? '');

    // A drag from the model tree is not started (#357): a row dropped on the view adds nothing,
    // and dropped on a folder of its layer moves nothing; neither reads for an edit nor says why.
    // Each row is selected first, so that the reads of its properties are done.
    const recordEditReads = () => {
      const seen: string[] = [];
      const onRequest = (sent: Request) => {
        const path = new URL(sent.url()).pathname;
        if (path.includes('/concepts/') || path.endsWith('/operations')) {
          seen.push(`${sent.method()} ${path}`);
        }
      };
      theirs.on('request', onRequest);
      return async () => {
        // A guard that nothing is read or sent, so a pause and a look rather than a wait for a
        // state: longer than an editor's drop or move takes to read what it changes. A busy
        // machine can only make it too short to see a late request, never fail a drop that sends
        // nothing.
        await theirs.waitForTimeout(500);
        theirs.off('request', onRequest);
        return seen;
      };
    };
    await openFolders(theirs, ['Business', 2], ['Actors', 3]);
    const customer = treeRow(theirs, 'Customer', 4);
    await customer.click();
    await expect(
      theirs.getByRole('heading', { level: 2, name: 'Customer (Business Role)' }),
    ).toBeVisible();
    const dropReads = recordEditReads();
    await customer.dragTo(viewCanvas(theirs, LAYERED), {
      targetPosition: { x: area.width / 2, y: area.height / 2 },
    });
    expect(await dropReads()).toEqual([]);
    await expect(figure(theirs, LAYERED, 'Customer')).toHaveCount(0);
    // Functions and Processes are small: both stay in sight, as the drag needs.
    await closeFolders(theirs, ['Actors', 3]);
    await openFolders(theirs, ['Functions', 3]);
    const asset = treeRow(theirs, 'Asset Management', 4);
    await asset.click();
    await expect(
      theirs.getByRole('heading', { level: 2, name: 'Asset Management (Business Function)' }),
    ).toBeVisible();
    const moveReads = recordEditReads();
    await asset.dragTo(treeRow(theirs, 'Processes', 3));
    expect(await moveReads()).toEqual([]);
    await expect(treeRow(theirs, 'Processes', 3)).toHaveAttribute('aria-expanded', 'false');
    await expect(asset).toBeVisible();
    await expect(theirs.getByText(READ_ONLY)).toHaveCount(0);
    await closeFolders(theirs, ['Functions', 3], ['Business', 2]);

    await treeRow(theirs, 'Views', 2).click({ button: 'right' });
    const menu = theirs.getByRole('menu');
    await expect(menu).toBeVisible();
    for (const edit of [
      'New',
      'Delete',
      'Rename...',
      'Cut',
      'Paste',
      'Import',
      'Save As Template...',
    ]) {
      await expect(menu.getByRole('menuitem', { name: edit }), edit).toHaveCount(0);
    }
    await expect(menu.getByRole('menuitem', { name: 'Properties' })).toBeVisible();
    await theirs.keyboard.press('Escape');

    await treeRow(theirs, 'Views', 2).click();
    await expect(theirs.getByRole('textbox', { name: 'Name:' })).toBeDisabled();
    await treeRow(theirs, 'Views', 2).press('Delete');
    await expect(theirs.getByText(READ_ONLY)).toBeVisible();

    // The admin takes the grant away; the reader's next read of the model meets the refusal.
    const taken = await request.delete(`/api/models/${modelId}/access/${userId}`, {
      headers: MUTATION_HEADERS,
    });
    expect(taken.status()).toBe(204);
    // The window regains focus: the model is read again (TanStack Query listens on the window).
    await theirs.evaluate(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(theirs.getByRole('heading', { level: 1, name: 'WebArchi' })).toBeVisible();
    await expect(theirs.getByText('You no longer have access to Archisurance.')).toBeVisible();
  } finally {
    await context.close();
    await deleteModel(request, modelId);
    const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
  }
});
