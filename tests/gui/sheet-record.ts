// A record of what may fold Modern UI's details sheet (#262), for a flow that saw it fold on CI
// without a cause in its trace. In the page it keeps, on the page's clock (`Date.now()`):
// - the moves of the history: `pushState`, `replaceState`, `go`, `back`, `popstate`, and
//   `hashchange`. A `popstate` that a `hashchange` follows is a navigation of the address, such as
//   a change of the view; one without it, and without a `go` before it, is a back;
// - the sheet's head: each change of `aria-expanded` with the value before it, and a head that
//   comes or goes, as when the shell mounts again;
// - the pointer on the sheet's head (`pointerdown`, `pointerup`, `click`), so that a tap or a swipe
//   is told from a fold by the app;
// - the action bar of the selection, by its label;
// - the app-api's requests: each from when the page made it, with its answer or its failure, and
//   one still without an answer marked so. An answered request carries the browser's own times.
// A flow that fails attaches the record to its result and prints it, so that the next failure on
// CI says which of the ways that fold the sheet did.

import type { Page, Request, TestInfo } from '@playwright/test';

declare global {
  interface Window {
    webarchiSheetRecord?: string[];
  }
}

/** The longest wait for the page's record when a flow failed, so that its clean-up still runs. */
const RECORD_WAIT_MS = 5_000;

/** Starts the record before the page loads; answers what attaches it when the test failed. */
export async function recordSheetAndHistory(
  page: Page,
): Promise<(testInfo: TestInfo) => Promise<void>> {
  const beside: string[] = [];
  // Every request from when the page makes it, so that one that never ends is in the record too.
  const requests = new Map<Request, { sent: number; line: string; ended: boolean }>();
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) {
      // The test's clock until the browser's own time is known; both read the machine's clock.
      requests.set(request, {
        sent: Date.now(),
        line: `request ${request.method()} ${pathname}`,
        ended: false,
      });
    }
  });
  page.on('requestfinished', (request) => {
    const made = requests.get(request);
    if (made === undefined) {
      return;
    }
    made.ended = true;
    // The browser's own times: when it sent the request, and when its answer ended.
    const timing = request.timing();
    if (timing.startTime > 0) {
      made.sent = Math.round(timing.startTime);
    }
    const ended = timing.responseEnd >= 0 ? Math.round(made.sent + timing.responseEnd) : Date.now();
    beside.push(`${String(ended)} answer ${new URL(request.url()).pathname}`);
  });
  page.on('requestfailed', (request) => {
    const made = requests.get(request);
    if (made === undefined) {
      return;
    }
    made.ended = true;
    beside.push(
      `${String(Date.now())} failed ${new URL(request.url()).pathname} ${request.failure()?.errorText ?? ''}`,
    );
  });
  await page.addInitScript(() => {
    const record: string[] = [];
    window.webarchiSheetRecord = record;
    const note = (what: () => string) => {
      try {
        record.push(`${String(Date.now())} ${what()} ${location.hash}`);
      } catch {
        // A note that cannot be made changes nothing of the page.
      }
    };
    for (const name of ['pushState', 'replaceState'] as const) {
      const original = history[name].bind(history);
      history[name] = (data: unknown, unused: string, url?: string | URL | null) => {
        note(() => `${name} ${JSON.stringify(data)} ${String(url ?? '')}`);
        original(data, unused, url);
      };
    }
    const go = history.go.bind(history);
    history.go = (delta?: number) => {
      note(() => `go ${String(delta)}`);
      go(delta);
    };
    const back = history.back.bind(history);
    history.back = () => {
      note(() => 'back');
      back();
    };
    window.addEventListener('popstate', (event) => {
      note(() => `popstate ${JSON.stringify(event.state)}`);
    });
    window.addEventListener('hashchange', () => {
      note(() => 'hashchange');
    });
    /** The button of the sheet's head, whose label names the details. */
    const headOf = () => document.querySelector('button[aria-label$="the details"]');
    for (const type of ['pointerdown', 'pointerup', 'click'] as const) {
      document.addEventListener(
        type,
        (event) => {
          const head = headOf()?.parentElement;
          if (head && event.target instanceof Node && head.contains(event.target)) {
            note(() => `${type} on the sheet's head`);
          }
        },
        { capture: true },
      );
    }
    let lastBar = 'none';
    let lastHead: Element | null = null;
    new MutationObserver((records) => {
      const expanded = records.filter(
        (each) =>
          each.type === 'attributes' &&
          each.attributeName === 'aria-expanded' &&
          ((each.target as Element).getAttribute('aria-label') ?? '').endsWith('the details'),
      );
      expanded.forEach((each, index) => {
        // The value after this change is the one before the next change of the same head in the
        // batch, so that a fold and a re-expansion before the callback both show; the last change's
        // is the head's value now.
        const next = expanded.slice(index + 1).find((later) => later.target === each.target);
        const after =
          next === undefined
            ? ((each.target as Element).getAttribute('aria-expanded') ?? '')
            : String(next.oldValue);
        note(() => `sheet expanded ${String(each.oldValue)} -> ${after}`);
      });
      // Once per callback: a head that came or went, and the bar's label.
      const head = headOf();
      if (head !== lastHead) {
        lastHead = head;
        note(() =>
          head === null
            ? 'sheet head gone'
            : `sheet head mounted, expanded ${head.getAttribute('aria-expanded') ?? ''}`,
        );
      }
      const bar =
        document
          .querySelector('[role="toolbar"][aria-label^="Actions of"]')
          ?.getAttribute('aria-label') ?? 'none';
      if (bar !== lastBar) {
        lastBar = bar;
        note(() => `bar ${bar}`);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['aria-expanded', 'aria-label'],
    });
  });
  return async (testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }
    const inPage = await Promise.race([
      page.evaluate(() => window.webarchiSheetRecord ?? []).catch(() => [] as string[]),
      new Promise<string[]>((resolve) => {
        setTimeout(() => {
          resolve(['0 the page did not answer its record']);
        }, RECORD_WAIT_MS);
      }),
    ]);
    const made = [...requests.values()].map(
      ({ sent, line, ended }) => `${String(sent)} ${line}${ended ? '' : ', not answered'}`,
    );
    const lines = [...inPage, ...made, ...beside].sort(
      (a, b) => Number(a.split(' ')[0]) - Number(b.split(' ')[0]),
    );
    const body = lines.join('\n');
    try {
      await testInfo.attach('sheet-and-history', { body, contentType: 'text/plain' });
    } finally {
      console.log(`The record of the details sheet and the history (#262):\n${body}`);
    }
  };
}
