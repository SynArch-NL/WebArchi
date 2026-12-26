// The web's content security policy (#303, ADR-0016) as the browser holds a page to it. Every other
// flow of the suite runs under it too and fails on anything that it stops (`../test.ts`); these
// flows look at the policy itself: that it stops what does not belong to the page, a script or a
// form that the browser sends, and that the suite sees that, that ordinary documentation has it stop
// nothing, and that only a site that the installation names shows WebArchi in a frame, with the user
// signed in. The smoke stack names one (`WEBARCHI_WEB_FRAME_ANCESTORS` of
// `infra/docker/docker-compose.test.yml`); the pages of both sites are made here, as nothing listens
// there.

import { expect, test, type Page } from '../test.ts';

import { WEB_URL } from '../auth.ts';
import { deleteModel, importArchisurance, openModel, selectClient } from '../support.ts';

/** The site that the smoke stack names: another origin of the web's own site, as `localhost` is. */
const PORTAL = 'https://localhost:9443';
/** A site that it does not name. */
const ELSEWHERE = 'https://portal.example.org';

/**
 * Opens a page of a site that shows WebArchi in a frame. Chromium asks the user before a page of
 * the network, for which it takes a page that the test answers itself, reaches this machine; the
 * test allows it, so that nothing but the policy decides.
 */
async function openFramed(page: Page, site: string): Promise<void> {
  await page.context().grantPermissions(['local-network-access'], { origin: site });
  await page.route(`${site}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Portal</title><h1>Portal</h1>
        <iframe title="WebArchi" src="${WEB_URL}/" width="1300" height="700"></iframe>`,
    }),
  );
  await page.goto(`${site}/`);
  await expect(page.getByRole('heading', { name: 'Portal' })).toBeVisible();
}

test('shows WebArchi in a frame of the site that the installation names, with the user signed in', async ({
  page,
}) => {
  await openFramed(page, PORTAL);
  const web = page.frameLocator('iframe[title="WebArchi"]');
  // The session cookie is SameSite=Strict: the browser sends it, as both are of one site.
  await expect(web.getByRole('heading', { name: 'Models' })).toBeVisible();
  await expect(web.getByRole('button', { name: 'Signed in as Administrator' })).toBeVisible();
});

test('shows WebArchi in a frame of no other site', async ({ page, policyViolations }) => {
  await openFramed(page, ELSEWHERE);
  await expect.poll(() => policyViolations.length).toBeGreaterThan(0);
  expect(policyViolations.splice(0).join('\n')).toContain(`frame-ancestors ${PORTAL}`);
  const web = page.frameLocator('iframe[title="WebArchi"]');
  await expect(web.locator('#root')).toHaveCount(0);
});

test('runs no script that is put into the page, and the suite sees that it was stopped', async ({
  page,
  policyViolations,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
  expect(policyViolations).toEqual([]);
  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'document.documentElement.dataset.ran = "a script in the page";';
    document.body.append(script);
    const image = document.createElement('img');
    image.setAttribute('onerror', 'document.documentElement.dataset.ran = "a handler";');
    image.dispatchEvent(new Event('error'));
    return document.documentElement.dataset.ran;
  });
  expect(ran).toBeUndefined();
  await expect.poll(() => policyViolations.length).toBe(2);
  expect(policyViolations.splice(0).join('\n')).toContain("script-src 'self'");
});

test('lets the browser send no form, as the forms of the web are sent by its script', async ({
  page,
  policyViolations,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') {
      sent.push(request.url());
    }
  });
  await page.evaluate(() => {
    const form = document.createElement('form');
    form.method = 'post';
    form.action = '/api/models';
    document.body.append(form);
    form.submit();
  });
  await expect.poll(() => policyViolations.length).toBe(1);
  expect(policyViolations.splice(0).join('\n')).toContain("form-action 'none'");
  expect(sent).toEqual([]);
});

test('renders documentation with an aligned table without anything for the policy to stop', async ({
  page,
  request,
  policyViolations,
}) => {
  const modelId = await importArchisurance(request);
  try {
    await openModel(page, modelId);
    await selectClient(page);
    const documentation = page.getByRole('textbox', { name: 'Documentation' });
    await documentation.fill('| Year | Claims |\n|:-:|--:|\n| 2026 | 12 |');
    await documentation.press('Control+Enter');
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByRole('cell', { name: '2026' })).toBeVisible();
    expect(policyViolations).toEqual([]);
  } finally {
    await deleteModel(request, modelId);
  }
});
