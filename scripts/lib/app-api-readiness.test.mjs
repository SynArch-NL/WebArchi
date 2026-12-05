import { describe, expect, it } from 'vitest';

import { waitForMetamodel } from './app-api-readiness.mjs';

/** A fake clock that the fake sleep advances. */
function clock() {
  let time = 0;
  return {
    now: () => time,
    sleep: (/** @type {number} */ ms) => ((time += ms), Promise.resolve()),
  };
}

function healthAnswers(/** @type {unknown[]} */ ...answers) {
  let index = 0;
  return () => {
    const answer = answers[Math.min(index++, answers.length - 1)];
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
  };
}

/**
 * @param {string} value
 * @param {string} [code]
 */
const status = (value, code) => ({
  status: 'degraded',
  dependencies: { metamodel: { status: value, ...(code ? { code } : {}) } },
});

describe('waitForMetamodel', () => {
  it('waits until the metamodel is loaded', async () => {
    const result = await waitForMetamodel('http://localhost:3201', {
      fetch: healthAnswers(new Error('ECONNREFUSED'), status('loading'), status('loaded')),
      intervalMs: 1000,
      ...clock(),
    });
    expect(result).toMatchObject({ ok: true, status: 'loaded', waitedMs: 2000 });
  });

  it('gives up after the timeout and reports the last status', async () => {
    const result = await waitForMetamodel('http://localhost:3201', {
      fetch: healthAnswers(status('failed', 'MetamodelMismatch')),
      intervalMs: 1000,
      timeoutMs: 3000,
      ...clock(),
    });
    expect(result).toEqual({
      ok: false,
      status: 'failed',
      detail: 'MetamodelMismatch',
      waitedMs: 3000,
    });
  });
});
