// The Validator (iteration 16, workset 4): "Validate Model" in the model tree's menu shows the
// Validator panel next to Properties, with the categories and issues that the app-api finds; the
// selected issue's explanation is the hint; a double click reveals a concept in the model tree,
// opens an empty view, and opens the view of a component with it selected; Ctrl+Shift+8 brings the
// panel to the front again. On a small model with issues of every level that the test imports and deletes again.
// An object stored with an ID that no new object may have shows above the issues, and `New ID`
// repairs it, undoably (issue #459); a view with the ID `..` opens, says why it cannot be read,
// and is read after its repair (issue #489).

import { expect, test, type Page } from '@playwright/test';

import {
  MUTATION_HEADERS,
  deleteModel,
  exportPassesTheChecker,
  treeRow,
  viewCanvas,
} from '../support.ts';

/**
 * Two actors with one name, a role nested in one of them without a relationship, a node in a view
 * with the Organization viewpoint, an assignment from an actor to the node, a Junction with an
 * assignment in and a triggering out, and an empty view.
 */
const MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Validator Test" id="vt-model" version="5.0.0">
  <folder name="Strategy" id="vt-strategy" type="strategy"/>
  <folder name="Business" id="vt-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Client" id="vt-client"/>
    <element xsi:type="archimate:BusinessActor" name="Client" id="vt-client2"/>
    <element xsi:type="archimate:BusinessRole" name="Insurant" id="vt-role"/>
  </folder>
  <folder name="Application" id="vt-application" type="application"/>
  <folder name="Technology &amp; Physical" id="vt-technology" type="technology">
    <element xsi:type="archimate:Node" name="Server" id="vt-node"/>
  </folder>
  <folder name="Motivation" id="vt-motivation" type="motivation"/>
  <folder name="Implementation &amp; Migration" id="vt-implementation" type="implementation_migration"/>
  <folder name="Other" id="vt-other" type="other">
    <element xsi:type="archimate:Junction" id="vt-junction"/>
  </folder>
  <folder name="Relations" id="vt-relations" type="relations">
    <element xsi:type="archimate:AssignmentRelationship" id="vt-bogus" source="vt-client" target="vt-node"/>
    <element xsi:type="archimate:AssignmentRelationship" id="vt-into" source="vt-client2" target="vt-junction"/>
    <element xsi:type="archimate:TriggeringRelationship" id="vt-out" source="vt-junction" target="vt-role"/>
  </folder>
  <folder name="Views" id="vt-views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="Main" id="vt-main" viewpoint="organization">
      <child xsi:type="archimate:DiagramObject" id="vt-client-object" archimateElement="vt-client">
        <bounds x="24" y="24" width="300" height="200"/>
        <child xsi:type="archimate:DiagramObject" id="vt-role-object" archimateElement="vt-role">
          <bounds x="24" y="48" width="120" height="55"/>
        </child>
      </child>
      <child xsi:type="archimate:DiagramObject" id="vt-client2-object" archimateElement="vt-client2">
        <bounds x="360" y="24" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="vt-node-object" archimateElement="vt-node">
        <bounds x="360" y="120" width="120" height="55"/>
      </child>
    </element>
    <element xsi:type="archimate:ArchimateDiagramModel" name="Empty" id="vt-empty"/>
  </folder>
</archimate:model>
`;

function issues(page: Page) {
  return page.getByRole('treegrid', { name: 'Issues' });
}

test('validates a model from the model tree, and reveals the objects of its issues', async ({
  page,
  request,
}) => {
  const imported = await request.post('/api/models/import?fileName=Validator.archimate', {
    headers: {
      ...MUTATION_HEADERS,
      'content-type': 'application/octet-stream',
      accept: 'application/json',
    },
    data: Buffer.from(MODEL),
    timeout: 60_000,
  });
  expect(imported.status()).toBe(201);
  const modelId = ((await imported.json()) as { id: string }).id;
  try {
    const expected = (await (await request.get(`/api/models/${modelId}/validation`)).json()) as {
      issues: { level: string }[];
    };
    const count = (level: string) =>
      expected.issues.filter((issue) => issue.level === level).length;

    await page.goto(`/#/models/${encodeURIComponent(modelId)}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Validator Test' })).toBeVisible();

    // Validate Model in the model tree's menu shows the panel, which validates.
    await treeRow(page, 'Validator Test', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Validate Model' }).click();
    await expect(page.getByRole('tab', { name: 'Validator', selected: true })).toBeVisible();
    const grid = issues(page);
    for (const [level, name] of [
      ['error', 'Errors'],
      ['warning', 'Warnings'],
      ['advice', 'Advice'],
    ] as const) {
      const n = count(level);
      expect(n).toBeGreaterThan(0);
      await expect(
        grid.getByRole('row', { name: `${name} (${String(n)} ${n === 1 ? 'item' : 'items'})` }),
      ).toBeVisible();
    }
    await expect(
      page.getByRole('status').filter({ hasText: 'Validator Test: validated at' }),
    ).toBeVisible();

    // The selected issue's explanation is the hint.
    const illegal = grid.getByRole('row', {
      name: /Assignment relation is not allowed between 'Client' and 'Server'/,
    });
    await illegal.click();
    await expect(illegal).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('article', { name: /Illegal relation/ })).toContainText(
      'Delete this relation and use a valid relation instead.',
    );

    // A concept is revealed in the model tree.
    await grid.getByRole('row', { name: /Junction relationships/ }).dblclick();
    await expect(treeRow(page, 'Junction')).toHaveAttribute('aria-selected', 'true');

    // An empty view opens.
    await grid.getByRole('row', { name: /'Empty' is empty/ }).dblclick();
    await expect(page.getByRole('tab', { name: 'Empty', selected: true })).toBeVisible();

    // A component opens its view, selected.
    await grid
      .getByRole('row', { name: /'Server' does not belong in 'Main' \(Organization Viewpoint\)/ })
      .dblclick();
    await expect(page.getByRole('tab', { name: 'Main', selected: true })).toBeVisible();
    // One object is selected, with its eight handles.
    await expect(viewCanvas(page, 'vt-main').locator('[data-handle="primary"]')).toHaveCount(8);

    // Ctrl+Shift+8 brings the Validator to the front again.
    await page.getByRole('tab', { name: 'Properties', exact: true }).first().click();
    await expect(issues(page)).toBeHidden();
    await page.keyboard.press('Control+Shift+Digit8');
    await expect(issues(page)).toBeVisible();

    // A Validator that was closed validates again when Ctrl+Shift+8 opens it: the empty view,
    // deleted meanwhile, is gone from its issues.
    await page
      .locator('.dv-default-tab', { hasText: 'Validator' })
      .locator('.dv-default-tab-action')
      .click();
    await expect(page.getByRole('tab', { name: 'Validator' })).toHaveCount(0);
    const versions = (await (
      await request.get(`/api/models/${modelId}/versions?ids=vt-empty`)
    ).json()) as { items: { version: string }[] };
    const deleted = await request.post(`/api/models/${modelId}/operations`, {
      headers: MUTATION_HEADERS,
      data: {
        operation: {
          type: 'delete',
          targets: [
            { target: { kind: 'view', id: 'vt-empty' }, expected: versions.items[0]?.version },
          ],
        },
      },
    });
    expect(deleted.status()).toBe(200);
    await page.keyboard.press('Control+Shift+Digit8');
    await expect(issues(page).getByRole('row', { name: /^Errors/ })).toBeVisible();
    await expect(issues(page).getByRole('row', { name: /'Empty' is empty/ })).toHaveCount(0);

    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});

test('checks only the rules that are on in Preferences..., kept for this browser', async ({
  page,
  request,
}) => {
  const imported = await request.post('/api/models/import?fileName=Validator.archimate', {
    headers: {
      ...MUTATION_HEADERS,
      'content-type': 'application/octet-stream',
      accept: 'application/json',
    },
    data: Buffer.from(MODEL),
    timeout: 60_000,
  });
  expect(imported.status()).toBe(201);
  const modelId = ((await imported.json()) as { id: string }).id;
  try {
    await page.goto(`/#/models/${encodeURIComponent(modelId)}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Validator Test' })).toBeVisible();
    await page.keyboard.press('Control+Shift+Digit8');
    const grid = issues(page);
    await expect(grid.getByRole('row', { name: /^Errors/ })).toBeVisible();

    // Only Empty views stays on.
    await page.getByRole('button', { name: 'Preferences...' }).click();
    const dialog = page.getByRole('dialog', { name: 'Validator' });
    const group = dialog.getByRole('group', { name: 'Rules to check' });
    for (const box of await group.getByRole('checkbox').all()) {
      if (
        (await box.isChecked()) &&
        (await box.locator('xpath=..').textContent()) !== 'Empty views'
      ) {
        await box.uncheck();
      }
    }
    await dialog.getByRole('button', { name: 'OK' }).click();
    await page.getByRole('button', { name: 'Validate', exact: true }).click();
    await expect(grid.getByRole('row', { name: 'Advice (1 item)' })).toBeVisible();
    await expect(grid.getByRole('row', { name: /^Errors|^Warnings/ })).toHaveCount(0);

    // The rules are kept for this browser.
    await page.reload();
    await expect(issues(page).getByRole('row', { name: 'Advice (1 item)' })).toBeVisible();

    // Restore Defaults turns them all on again.
    await page.getByRole('button', { name: 'Preferences...' }).click();
    await dialog.getByRole('button', { name: 'Restore Defaults' }).click();
    await dialog.getByRole('button', { name: 'OK' }).click();
    await page.getByRole('button', { name: 'Validate', exact: true }).click();
    await expect(issues(page).getByRole('row', { name: /^Errors/ })).toBeVisible();

    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});

test('lists an object whose ID no new object may have, and repairs it with a new ID (#459)', async ({
  page,
  request,
}) => {
  const imported = await request.post('/api/models/import?fileName=Validator.archimate', {
    headers: {
      ...MUTATION_HEADERS,
      'content-type': 'application/octet-stream',
      accept: 'application/json',
    },
    data: Buffer.from(MODEL),
    timeout: 60_000,
  });
  expect(imported.status()).toBe(201);
  const modelId = ((await imported.json()) as { id: string }).id;
  try {
    // The node gets an ID with white space, as a model stored before the rule of issue #326 can
    // hold: only a changeId that restores, as an inverse does, gives such an ID now.
    const versions = (await (
      await request.get(`/api/models/${modelId}/versions?ids=vt-node`)
    ).json()) as { items: { version: string }[] };
    const broken = await request.post(`/api/models/${modelId}/operations`, {
      headers: MUTATION_HEADERS,
      data: {
        operation: {
          type: 'changeId',
          target: { kind: 'concept', id: 'vt-node' },
          id: 'vt node',
          expected: versions.items[0]?.version,
          restore: true,
        },
      },
    });
    expect(broken.status()).toBe(200);

    await page.goto(`/#/models/${encodeURIComponent(modelId)}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Validator Test' })).toBeVisible();
    await page.keyboard.press('Control+Shift+Digit8');
    await expect(issues(page).getByRole('row', { name: /^Errors/ })).toBeVisible();
    const repairs = page.getByRole('region', { name: 'IDs to repair' });
    await expect(repairs).toContainText('Server');
    await expect(repairs).toContainText('The ID holds white space');

    // New ID repairs it, and the Validator validates again.
    await repairs.getByRole('button', { name: 'New ID for Server' }).click();
    await expect(repairs).toBeHidden();
    const after = (await (await request.get(`/api/models/${modelId}/validation`)).json()) as {
      invalidIds: unknown[];
    };
    expect(after.invalidIds).toEqual([]);

    // Undo gives the old ID back, which the next validation names again.
    await page.getByRole('button', { name: 'Undo New ID' }).click();
    await expect(page.getByRole('button', { name: 'Redo New ID' })).toBeVisible();
    await page.getByRole('button', { name: 'Validate', exact: true }).click();
    await expect(repairs.getByRole('button', { name: 'New ID for Server' })).toBeVisible();

    // Repaired again, the model's export passes the checker.
    await repairs.getByRole('button', { name: 'New ID for Server' }).click();
    await expect(repairs).toBeHidden();
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});

test('opens a view with the ID .., says why it cannot be read, and reads it after New ID (#489)', async ({
  page,
  request,
}) => {
  const imported = await request.post('/api/models/import?fileName=Validator.archimate', {
    headers: {
      ...MUTATION_HEADERS,
      'content-type': 'application/octet-stream',
      accept: 'application/json',
    },
    data: Buffer.from(MODEL),
    timeout: 60_000,
  });
  expect(imported.status()).toBe(201);
  const modelId = ((await imported.json()) as { id: string }).id;
  try {
    // The empty view gets the ID `..`, as a model stored before the rule of issue #326 can hold.
    const versions = (await (
      await request.get(`/api/models/${modelId}/versions?ids=vt-empty`)
    ).json()) as { items: { version: string }[] };
    const broken = await request.post(`/api/models/${modelId}/operations`, {
      headers: MUTATION_HEADERS,
      data: {
        operation: {
          type: 'changeId',
          target: { kind: 'view', id: 'vt-empty' },
          id: '..',
          expected: versions.items[0]?.version,
          restore: true,
        },
      },
    });
    expect(broken.status()).toBe(200);

    // A link to the view: the browser would read `..` as a step of the request's path, so the web
    // asks for nothing and says why, where the editor failed on the model's answer.
    await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/..`);
    const unreadable = page.getByText(
      'The view cannot be read: no address can name its ID. New ID in the Validator gives the view an ID that one can.',
    );
    await expect(unreadable).toBeVisible();

    // The Validator names the view, and New ID gives it an ID that its tab follows and reads.
    await page.keyboard.press('Control+Shift+Digit8');
    const repairs = page.getByRole('region', { name: 'IDs to repair' });
    await expect(repairs).toContainText('The ID is . or .., which no address can name.');
    await repairs.getByRole('button', { name: 'New ID for Empty' }).click();
    await expect(repairs).toBeHidden();
    await expect(unreadable).toBeHidden();
    await expect(page.locator('[data-view] svg')).toBeVisible();
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});
