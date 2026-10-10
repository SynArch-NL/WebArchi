// Diagram engine measurements on the webarchi-smoke stack (iteration 6, workset 8; docs/testing.md):
// the spike page measures the own engine of ADR-0012 by itself (`spike.html?measure=1`) in
// headless Chromium, where animation frames run, and this script collects the results. In
// iteration 6 it measured JointJS beside it (docs/measurements/iteration06-engines.md).
//
//   pnpm stack:test:up && pnpm measure:engines
//
// Per view of the spike: the time to read the view, to build the scene, and until each engine has
// drawn it; and the fidelity of each engine, the drawn geometry against the scene. Then a synthetic
// view of 500 objects: the first render and dragging a group (24 nested elements) and a nested
// element, 60 steps each, timed per step until the next frame.
//
// Chromium is not a dependency of the repository: the script takes the browser from
// WEBARCHI_CHROMIUM, or else from Playwright's browser cache. The results are written to
// test-results/measurements/engines.json.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';

const WEB_URL = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'http://localhost:5274';
const TIMEOUT_MS = 180_000;

const log = (message) => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
};

/** A headless Chromium: the one named, or the newest in Playwright's cache. */
function findChromium() {
  if (process.env.WEBARCHI_CHROMIUM) {
    return process.env.WEBARCHI_CHROMIUM;
  }
  const caches = [
    join(process.env.LOCALAPPDATA ?? '', 'ms-playwright'),
    join(homedir(), '.cache', 'ms-playwright'),
    join(homedir(), 'Library', 'Caches', 'ms-playwright'),
  ];
  for (const cache of caches) {
    if (!existsSync(cache)) {
      continue;
    }
    const shells = readdirSync(cache)
      .filter((name) => name.startsWith('chromium_headless_shell-'))
      .sort()
      .reverse();
    for (const shell of shells) {
      for (const executable of [
        join(cache, shell, 'chrome-win', 'headless_shell.exe'),
        join(cache, shell, 'chrome-linux', 'headless_shell'),
        join(cache, shell, 'chrome-mac', 'headless_shell'),
      ]) {
        if (existsSync(executable)) {
          return executable;
        }
      }
    }
  }
  throw new Error('No headless Chromium found: set WEBARCHI_CHROMIUM to one');
}

/** Starts Chromium with remote debugging and answers the WebSocket URL of the browser. */
function startChromium(executable, profile) {
  const browser = spawn(
    executable,
    [
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--window-size=1600,1000',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const url = new Promise((resolve, reject) => {
    setTimeout(() => {
      reject(new Error('Chromium did not open its DevTools endpoint within 30 s'));
    }, 30_000).unref();
    let output = '';
    browser.stderr.on('data', (chunk) => {
      output += String(chunk);
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
      if (match) {
        resolve(match[1]);
      }
    });
    browser.on('exit', (code) => {
      reject(new Error(`Chromium stopped (${String(code)}): ${output.slice(-500)}`));
    });
  });
  return { browser, url };
}

/** A minimal Chrome DevTools Protocol client over the browser's WebSocket. */
function devtools(url) {
  const socket = new WebSocket(url);
  let next = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    const waiting = pending.get(message.id);
    if (waiting) {
      pending.delete(message.id);
      if (message.error) {
        waiting.reject(new Error(message.error.message));
      } else {
        waiting.resolve(message.result);
      }
    }
  });
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return {
    async send(method, params = {}, sessionId) {
      await opened;
      const id = ++next;
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    close() {
      socket.close();
    },
  };
}

const check = checkStack('test');
if (!check.ok) {
  throw new Error(check.message);
}
log(check.message);
const executable = findChromium();
log(`Chromium: ${executable}`);
const profile = mkdtempSync(join(tmpdir(), 'webarchi-measure-'));
const { browser, url } = startChromium(executable, profile);
try {
  const client = devtools(await url);
  const { targetId } = await client.send('Target.createTarget', {
    url: `${WEB_URL}/spike.html?measure=1`,
  });
  const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
  const started = Date.now();
  let results;
  while (results === undefined) {
    if (Date.now() - started > TIMEOUT_MS) {
      throw new Error('The spike page did not finish its measurements in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const { result } = await client.send(
      'Runtime.evaluate',
      {
        expression:
          "(() => { const output = document.getElementById('measurements'); return output?.dataset.done === 'true' ? output.textContent : null; })()",
        returnByValue: true,
      },
      sessionId,
    );
    if (typeof result.value === 'string') {
      results = JSON.parse(result.value);
    }
  }
  client.close();
  if (results.error) {
    throw new Error(`The spike page failed: ${results.error}`);
  }
  // A drag that did not move its object measured nothing.
  for (const engine of results.synthetic.engines) {
    for (const [name, drag] of [
      ['the group', engine.dragGroup],
      ['the nested element', engine.dragNestedElement],
    ]) {
      if (!drag.ok) {
        throw new Error(
          `${engine.engine} did not drag ${name} as asked: moved ${JSON.stringify(drag.moved)}`,
        );
      }
    }
  }
  const directory = join(REPO_ROOT, 'test-results', 'measurements');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'engines.json'), `${JSON.stringify(results, null, 2)}\n`);
  for (const view of results.views) {
    for (const engine of view.engines) {
      log(
        `${view.name}: ${engine.engine} drew ${String(view.objects)} objects in ${String(engine.firstRenderMs)} ms, largest deviation ${String(engine.fidelity.maxDeviation)} px, ${String(engine.fidelity.missing.length)} missing`,
      );
    }
  }
  for (const engine of results.synthetic.engines) {
    log(
      `${String(results.synthetic.objects)} objects: ${engine.engine} drew them in ${String(engine.firstRenderMs)} ms; dragging a group: frames ${String(engine.dragGroup.frame.median)} ms (p95 ${String(engine.dragGroup.frame.p95)}), work ${String(engine.dragGroup.work.median)} ms (p95 ${String(engine.dragGroup.work.p95)}); a nested element: frames ${String(engine.dragNestedElement.frame.median)} ms, work ${String(engine.dragNestedElement.work.median)} ms (p95 ${String(engine.dragNestedElement.work.p95)})`,
    );
  }
  log('written to test-results/measurements/engines.json');
} finally {
  // Wait for Chromium to stop, unless it already has: its exit event would not come again.
  if (browser.exitCode === null && browser.signalCode === null) {
    const exited = new Promise((resolve) => browser.once('exit', resolve));
    browser.kill();
    await exited;
  }
  // Chromium may hold its profile a moment longer.
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
