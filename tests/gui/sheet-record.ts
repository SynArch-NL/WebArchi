// A record of what may fold Modern UI's details sheet (#262), for a flow that saw it fold on CI
// without a cause in its trace. In the page it keeps the moves of the history (`pushState`,
// `replaceState`, `go`, `back`, `popstate`, `hashchange`), each change of the sheet's head
// (expanded or folded), and the action bar of the selection as it comes and goes; beside the page
// it keeps the edits and the reads of the views with their answers. All on one clock, the page's
// `Date.now()`. A flow that fails attaches the record to its result and prints it, so that the
// next failure on CI says which of the ways that fold the sheet did.

import type { Page, TestInfo } from '@playwright/test';

declare global {
  interface Window {
    webarchiSheetRecord?: string[];
  }
}

/** Starts the record before the page loads; answers what attaches it when the test failed. */
export async function recordSheetAndHistory(
  page: Page,
): Promise<(testInfo: TestInfo) => Promise<void>> {
  const beside: string[] = [];
  const isWatched = (url: string) =>
    /\/api\/models\/[^/]+\/(operations|views\/[^/?]+)(\?|$)/.test(url);
  page.on('request', (request) => {
    if (isWatched(request.url())) {
      beside.push(
        `${String(Date.now())} request ${request.method()} ${new URL(request.url()).pathname}`,
      );
    }
  });
  page.on('response', (response) => {
    if (isWatched(response.url())) {
      beside.push(
        `${String(Date.now())} answer ${String(response.status())} ${new URL(response.url()).pathname}`,
      );
    }
  });
  await page.addInitScript(() => {
    const record: string[] = [];
    window.webarchiSheetRecord = record;
    const note = (what: string) => {
      record.push(`${String(Date.now())} ${what} ${location.hash}`);
    };
    /** The action bar last noted, so that only its changes are. */
    let lastBar = 'none';
    for (const name of ['pushState', 'replaceState'] as const) {
      const original = history[name].bind(history);
      history[name] = (data: unknown, unused: string, url?: string | URL | null) => {
        note(`${name} ${JSON.stringify(data)} ${String(url ?? '')}`);
        original(data, unused, url);
      };
    }
    const go = history.go.bind(history);
    history.go = (delta?: number) => {
      note(`go ${String(delta)}`);
      go(delta);
    };
    const back = history.back.bind(history);
    history.back = () => {
      note('back');
      back();
    };
    window.addEventListener('popstate', (event) => {
      note(`popstate ${JSON.stringify(event.state)}`);
    });
    window.addEventListener('hashchange', () => {
      note('hashchange');
    });
    new MutationObserver((records) => {
      for (const each of records) {
        const target = each.target as Element;
        const label = target.getAttribute('aria-label') ?? '';
        if (each.type === 'attributes' && /details/i.test(label)) {
          note(`sheet ${label} expanded=${target.getAttribute('aria-expanded') ?? ''}`);
        }
        if (each.type === 'childList') {
          const bar = document.querySelector('[role="toolbar"][aria-label^="Actions of"]');
          const shown = bar?.getAttribute('aria-label') ?? 'none';
          if (shown !== lastBar) {
            lastBar = shown;
            note(`bar ${shown}`);
          }
        }
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-expanded'],
    });
  });
  return async (testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }
    const inPage = await page
      .evaluate(() => window.webarchiSheetRecord ?? [])
      .catch(() => [] as string[]);
    const lines = [...inPage, ...beside].sort(
      (a, b) => Number(a.split(' ')[0]) - Number(b.split(' ')[0]),
    );
    const body = lines.join('\n');
    await testInfo.attach('sheet-and-history', { body, contentType: 'text/plain' });
    console.log(`The record of the details sheet and the history (#262):\n${body}`);
  };
}
