// The issue of a red daily run (#381): scripts/lib/daily-run.mjs against a stand-in for GitHub, and
// scripts/announce-daily-run.mjs run as a command against the same stand-in behind HTTP, so that no
// test writes to GitHub.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTHOR, TITLE, announce, callsTo, jobsNotGreen } from './daily-run.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const REPOSITORY = 'https://github.com/example/webarchi';
const API = 'https://api.github.com/repos/example/webarchi';
const TOKEN = 'the-token-of-the-run';
const COMMIT = 'da6638ac00000000000000000000000000000000';

/**
 * @typedef {{ number: number, state: string, title: string, body: string | null,
 *   user: { login: string }, comments: string[], state_reason?: string, pull_request?: object }} Issue
 */

/**
 * A stand-in for GitHub's issues. It leaves the filters of the list to the script, but for the
 * order, so that a test shows what the script itself refuses.
 * @param {{ failing?: string, faults?: { method: string, status?: number, done?: boolean }[] }} [options]
 *   `failing` is the method that GitHub answers with 403; each of the `faults`, in their order, is
 *   the answer, 502 unless it says another, to the next request of its method, which GitHub has
 *   carried out when it is `done`
 */
function createGitHub({ failing, faults = [] } = {}) {
  /** @type {Issue[]} */
  const issues = [];
  /** @type {{ method: string, path: string, authorization: string | null, body: string }[]} */
  const requests = [];

  /** @param {Partial<Issue>} issue */
  const add = (issue) => {
    const added = {
      number: 700 + issues.length,
      state: 'open',
      title: TITLE,
      body: null,
      user: { login: AUTHOR },
      comments: [],
      ...issue,
    };
    issues.push(added);
    return added;
  };

  /**
   * @param {string} method
   * @param {string} path below the repository, with the query
   * @param {string | null} authorization
   * @param {string} body
   * @returns {{ status: number, answer: unknown }}
   */
  const handle = (method, path, authorization, body) => {
    requests.push({ method, path, authorization, body });
    if (method === failing) {
      return { status: 403, answer: { message: 'Resource not accessible by integration' } };
    }
    if (faults[0]?.method !== method) {
      return carryOut(method, path, body);
    }
    const { status = 502, done = false } = faults.shift() ?? {};
    if (done) {
      carryOut(method, path, body);
    }
    return { status, answer: { message: 'No answer of the service behind it' } };
  };

  /**
   * @param {string} method
   * @param {string} path
   * @param {string} body
   * @returns {{ status: number, answer: unknown }}
   */
  const carryOut = (method, path, body) => {
    const [, number, comments] = /^\/issues(?:\/(\d+)(\/comments)?)?(?:\?|$)/u.exec(path) ?? [];
    const found = issues.find((issue) => issue.number === Number(number));
    if (method === 'GET' && path.startsWith('/issues?')) {
      return { status: 200, answer: issues.toReversed() };
    }
    if (method === 'POST' && path === '/issues') {
      return { status: 201, answer: add(JSON.parse(body)) };
    }
    if (method === 'POST' && found !== undefined && comments !== undefined) {
      found.comments.push(JSON.parse(body).body);
      return { status: 201, answer: {} };
    }
    if (method === 'PATCH' && found !== undefined) {
      return { status: 200, answer: Object.assign(found, JSON.parse(body)) };
    }
    return { status: 404, answer: { message: 'Not Found' } };
  };

  /** @type {typeof globalThis.fetch} */
  const fetch = (input, init) => {
    const { status, answer } = handle(
      init?.method ?? 'GET',
      String(input).replace(API, ''),
      new Headers(init?.headers).get('authorization'),
      String(init?.body ?? ''),
    );
    return Promise.resolve(new Response(JSON.stringify(answer, null, 2), { status }));
  };

  return {
    issues,
    requests,
    add,
    handle,
    call: callsTo({ fetch, api: API, token: TOKEN }),
    /** The requests that change something. */
    writes: () => requests.filter(({ method }) => method !== 'GET'),
  };
}

const GREEN = {
  changes: { result: 'success', outputs: { code: 'true' } },
  checks: { result: 'success' },
  'integration-smoke': { result: 'success' },
  'ci-result': { result: 'success' },
};
const RED = {
  ...GREEN,
  'integration-smoke': { result: 'failure' },
  'ci-result': { result: 'failure' },
};

/**
 * The run of a day, whose id grows with the day.
 * @param {number} day
 * @param {number} [attempt]
 */
function runOf(day, attempt = 1) {
  return {
    id: 52_000_000_000 + day,
    number: 400 + day,
    attempt,
    commit: COMMIT,
    repository: REPOSITORY,
  };
}

/**
 * @param {number} day
 * @param {number} [attempt]
 */
function addressOf(day, attempt = 1) {
  return `${REPOSITORY}/actions/runs/${52_000_000_000 + day}/attempts/${attempt}`;
}

describe('the jobs that did not succeed', () => {
  it('are none for a green run', () => {
    expect(jobsNotGreen(GREEN)).toEqual([]);
  });

  it('are the failed, the cancelled, and the skipped ones, without the job that judges them', () => {
    expect(
      jobsNotGreen({
        changes: { result: 'success' },
        checks: { result: 'cancelled' },
        'integration-smoke': { result: 'skipped' },
        'dependency-audit': { result: 'failure' },
        'ci-result': { result: 'failure' },
      }),
    ).toEqual([
      { job: 'checks', result: 'cancelled' },
      { job: 'integration-smoke', result: 'skipped' },
      { job: 'dependency-audit', result: 'failure' },
    ]);
  });

  it('are the judging job when no other explains the red run', () => {
    expect(jobsNotGreen({ ...GREEN, 'ci-result': { result: 'cancelled' } })).toEqual([
      { job: 'ci-result', result: 'cancelled' },
    ]);
  });

  it('cannot be told from results without the judging job, which are never green', () => {
    expect(() => jobsNotGreen({})).toThrow('hold no ci-result');
    expect(() => jobsNotGreen({ checks: { result: 'success' } })).toThrow('hold no ci-result');
  });
});

describe('a red daily run', () => {
  it('opens an issue that names the jobs and links the run, when none is open', async () => {
    const github = createGitHub();
    await expect(announce({ run: runOf(1), needs: RED, call: github.call })).resolves.toBe(
      'The run is red: opened issue #700.',
    );
    expect(github.issues).toHaveLength(1);
    const [issue] = github.issues;
    expect(issue?.title).toBe('The daily run of CI on main failed and has to be green again');
    expect(issue?.body).toContain(
      `- [Run 401](${addressOf(1)}) of commit ${COMMIT}: \`integration-smoke\` failure\n`,
    );
    for (const part of ['Why', 'What happened', 'Expected', 'Steps to reproduce', 'Scope']) {
      expect(issue?.body).toContain(`\n## ${part}\n`);
    }
    expect(issue?.body).toContain('\n## Acceptance criteria\n');
    // Nothing but a title and a text: a label that does not exist would make the call fail.
    expect(Object.keys(JSON.parse(github.writes()[0]?.body ?? '{}'))).toEqual(['title', 'body']);
  });

  it('counts a cancelled run as red', async () => {
    const github = createGitHub();
    const needs = {
      ...GREEN,
      checks: { result: 'cancelled' },
      'integration-smoke': { result: 'cancelled' },
      'ci-result': { result: 'cancelled' },
    };
    await announce({ run: runOf(1), needs, call: github.call });
    expect(github.issues[0]?.body).toContain(
      ': `checks` cancelled, `integration-smoke` cancelled\n',
    );
  });

  it('adds its line to the open issue on the next day: no second issue, and no comment', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    const first = github.issues[0]?.body ?? '';
    await announce({
      run: runOf(2),
      needs: { ...RED, checks: { result: 'failure' } },
      call: github.call,
    });
    expect(github.issues).toHaveLength(1);
    expect(github.issues[0]).toMatchObject({ state: 'open', comments: [] });
    // The newest run first, and everything that was there is still there.
    const lines = (github.issues[0]?.body ?? '').split('\n');
    const at = lines.findIndex((line) => line.startsWith('- [Run 402]'));
    expect(lines[at]).toContain(
      `${addressOf(2)}) of commit ${COMMIT}: \`checks\` failure, \`integ`,
    );
    expect(lines[at + 1]).toMatch(/^- \[Run 401\]/u);
    expect(lines.filter((_line, index) => index !== at).join('\n')).toBe(
      first.replace(String(runOf(1).id), String(runOf(2).id)),
    );
  });

  it('writes nothing that a job put out', async () => {
    const github = createGitHub();
    const needs = {
      ...RED,
      'integration-smoke': { result: 'failure', outputs: { log: 'a line of the output' } },
    };
    await announce({ run: runOf(1), needs, call: github.call });
    await announce({ run: runOf(2), needs, call: github.call });
    expect(github.writes()).toHaveLength(2);
    expect(JSON.stringify(github.writes())).not.toContain('a line of the output');
  });
});

describe('a green daily run', () => {
  it('closes the open issue, with a comment that links the run', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await expect(announce({ run: runOf(2), needs: GREEN, call: github.call })).resolves.toBe(
      'The run is green: closed issue #700.',
    );
    expect(github.issues[0]).toMatchObject({
      state: 'closed',
      state_reason: 'completed',
      comments: [`[Run 402](${addressOf(2)}) of commit ${COMMIT} is green.`],
    });
    expect(github.issues[0]?.body).toContain(addressOf(1));
  });

  it('writes nothing when no issue was ever opened', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: GREEN, call: github.call });
    expect(github.writes()).toEqual([]);
  });

  it('only renews the mark of the newest issue when none is open', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await announce({ run: runOf(2), needs: GREEN, call: github.call });
    await announce({ run: runOf(3), needs: RED, call: github.call });
    await announce({ run: runOf(4), needs: GREEN, call: github.call });
    const before = structuredClone(github.issues);
    const written = github.writes().length;
    await expect(announce({ run: runOf(5), needs: GREEN, call: github.call })).resolves.toBe(
      'The run is green, and no issue of a red one is open.',
    );
    expect(github.writes().slice(written)).toEqual([
      expect.objectContaining({ method: 'PATCH', path: '/issues/701' }),
    ]);
    // The mark alone: not opened, no comment, and the text that a reader sees as it was.
    const [older, newest] = before;
    expect(github.issues).toEqual([
      older,
      {
        ...newest,
        body: newest?.body?.replace(`green ${runOf(4).id} -->`, `green ${runOf(5).id} -->`),
      },
    ]);
    expect(github.issues[1]?.body).not.toBe(newest?.body);
  });

  it('closes every open issue of a red run, each with its comment', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    Object.assign(github.issues[0] ?? {}, { state: 'closed' });
    await announce({ run: runOf(2), needs: RED, call: github.call });
    // Opened again before any green run: its failure is still that of the workflow.
    Object.assign(github.issues[0] ?? {}, { state: 'open' });
    await announce({ run: runOf(3), needs: RED, call: github.call });
    expect(github.issues[0]?.body).not.toContain(addressOf(3));
    expect(github.issues[1]?.body).toContain(addressOf(3));
    await expect(announce({ run: runOf(4), needs: GREEN, call: github.call })).resolves.toBe(
      'The run is green: closed issue #701, issue #700.',
    );
    const comments = [`[Run 404](${addressOf(4)}) of commit ${COMMIT} is green.`];
    expect(github.issues).toMatchObject([
      { state: 'closed', comments },
      { state: 'closed', comments },
    ]);
  });

  it('leaves the next failure an issue of its own', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await announce({ run: runOf(2), needs: GREEN, call: github.call });
    await announce({ run: runOf(3), needs: RED, call: github.call });
    expect(github.issues.map(({ state }) => state)).toEqual(['closed', 'open']);
  });
});

describe('a run that somebody starts again', () => {
  it('adds a line to its issue when it is red again, and closes it when it is green', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await announce({ run: runOf(1, 2), needs: RED, call: github.call });
    expect(github.issues).toHaveLength(1);
    expect(github.issues[0]?.body).toContain(
      `- [Run 401, attempt 2](${addressOf(1, 2)}) of commit`,
    );
    await announce({ run: runOf(1, 3), needs: GREEN, call: github.call });
    expect(github.issues[0]?.state).toBe('closed');
  });

  it('opens no second issue when the one it opened is closed already, by whomever', async () => {
    const byHand = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: byHand.call });
    Object.assign(byHand.issues[0] ?? {}, { state: 'closed' });
    await announce({ run: runOf(1, 2), needs: RED, call: byHand.call });
    expect(byHand.issues).toHaveLength(1);
    expect(byHand.issues[0]?.state).toBe('closed');

    const byTheWorkflow = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: byTheWorkflow.call });
    await announce({ run: runOf(1, 2), needs: GREEN, call: byTheWorkflow.call });
    await announce({ run: runOf(1, 3), needs: RED, call: byTheWorkflow.call });
    expect(byTheWorkflow.issues).toHaveLength(1);
  });

  it('changes nothing when a later run has ended since', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await announce({ run: runOf(2), needs: RED, call: github.call });
    const before = github.writes().length;
    // Green on the older commit says nothing of the later one.
    await announce({ run: runOf(1, 2), needs: GREEN, call: github.call });
    expect(github.issues[0]?.state).toBe('open');
    await announce({ run: runOf(1, 3), needs: RED, call: github.call });
    expect(github.writes()).toHaveLength(before);
    // Nor does red, once a later run is green.
    await announce({ run: runOf(3), needs: GREEN, call: github.call });
    await announce({ run: runOf(2, 2), needs: RED, call: github.call });
    expect(github.issues.map(({ state }) => state)).toEqual(['closed']);
  });

  it('changes nothing when the later run was green and found no issue to close', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await announce({ run: runOf(2), needs: GREEN, call: github.call });
    await announce({ run: runOf(3), needs: GREEN, call: github.call });
    const before = structuredClone(github.issues);
    await announce({ run: runOf(2, 2), needs: RED, call: github.call });
    expect(github.issues).toEqual(before);
  });

  it('opens an issue when it was green, and is red now', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await announce({ run: runOf(2), needs: GREEN, call: github.call });
    await announce({ run: runOf(3), needs: GREEN, call: github.call });
    // The closed issue holds the mark of this run, but not a word of its failure.
    await announce({ run: runOf(3, 2), needs: RED, call: github.call });
    expect(github.issues.map(({ state }) => state)).toEqual(['closed', 'open']);
    expect(github.issues[1]?.body).toContain(addressOf(3, 2));
  });
});

describe('an issue that is not the open one of the workflow', () => {
  /** A text with the mark of the workflow, as anyone can copy it. */
  const marked = `<!-- daily-run: red ${runOf(1).id} -->\n- a line`;

  /** @type {[string, Partial<Issue>][]} */
  const others = [
    ['of a person, with the same title and the mark', { body: marked, user: { login: 'octocat' } }],
    ['of another bot', { body: marked, user: { login: 'helper[bot]' } }],
    ['of the workflow account without the mark', { body: 'Something else' }],
    ['without a text', { body: null }],
    ['that is a pull request', { body: marked, pull_request: {} }],
  ];
  it.each(others)(
    'is neither changed nor closed nor taken for it: one %s',
    async (_what, issue) => {
      const github = createGitHub();
      const other = github.add(issue);
      const before = structuredClone(other);
      await announce({ run: runOf(1), needs: GREEN, call: github.call });
      expect(github.writes()).toEqual([]);
      await announce({ run: runOf(2), needs: RED, call: github.call });
      expect(github.issues).toHaveLength(2);
      await announce({ run: runOf(3), needs: GREEN, call: github.call });
      expect(github.issues[1]?.state).toBe('closed');
      expect(other).toEqual(before);
    },
  );

  it('stays as a person left it: closed by hand, the next red run opens another', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    const closed = Object.assign(github.issues[0] ?? {}, { state: 'closed' });
    const before = structuredClone(closed);
    await announce({ run: runOf(2), needs: RED, call: github.call });
    expect(github.issues.map(({ state }) => state)).toEqual(['closed', 'open']);
    expect(closed).toEqual(before);
  });

  it('stays as a person left it: opened again after a green run, it is theirs', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    await announce({ run: runOf(2), needs: GREEN, call: github.call });
    const reopened = Object.assign(github.issues[0] ?? {}, { state: 'open' });
    const before = structuredClone(reopened);
    await announce({ run: runOf(3), needs: GREEN, call: github.call });
    await announce({ run: runOf(4), needs: RED, call: github.call });
    expect(github.issues).toHaveLength(2);
    expect(reopened).toEqual(before);
  });

  it('is theirs also when a person or a fix had closed it, and whichever of the issues it is', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: github.call });
    Object.assign(github.issues[0] ?? {}, { state: 'closed' });
    await announce({ run: runOf(2), needs: RED, call: github.call });
    Object.assign(github.issues[1] ?? {}, { state: 'closed' });
    await announce({ run: runOf(3), needs: GREEN, call: github.call });
    // The green run opened neither, and said nothing in them.
    expect(github.issues).toMatchObject([
      { state: 'closed', comments: [] },
      { state: 'closed', comments: [] },
    ]);
    for (const issue of github.issues) {
      issue.state = 'open';
    }
    const before = structuredClone(github.issues);
    await announce({ run: runOf(4), needs: GREEN, call: github.call });
    expect(github.issues).toEqual(before);
  });
});

describe('a disturbance at GitHub', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /**
   * Runs the announcement to its end, without waiting for its pauses.
   * @param {Parameters<typeof announce>[0]} options
   * @returns {Promise<{ done?: string, error?: unknown, minutes: number }>} what it did or why it
   *   failed, and how long it paused
   */
  async function passing(options) {
    const start = Date.now();
    /** @type {{ done?: string, error?: unknown } | undefined} */
    let ended;
    void announce(options).then(
      (done) => (ended = { done }),
      (/** @type {unknown} */ error) => (ended = { error }),
    );
    while (ended === undefined) {
      await new Promise((resolve) => setImmediate(resolve));
      await vi.runOnlyPendingTimersAsync();
    }
    return { ...ended, minutes: (Date.now() - start) / 60_000 };
  }

  it.each([
    ['an answer of a fault of its own', 502],
    ['the answer to come back later', 429],
  ])('is waited out: %s', async (_what, status) => {
    const github = createGitHub({ faults: [{ method: 'GET', status }] });
    expect(await passing({ run: runOf(1), needs: RED, call: github.call })).toEqual({
      done: 'The run is red: opened issue #700.',
      minutes: 1,
    });
  });

  it('is waited out: no answer at all', async () => {
    const github = createGitHub();
    let calls = 0;
    /** @type {Parameters<typeof announce>[0]['call']} */
    const call = (method, path, body) =>
      (calls += 1) <= 2
        ? Promise.reject(new TypeError('fetch failed'))
        : github.call(method, path, body);
    expect(await passing({ run: runOf(1), needs: RED, call })).toEqual({
      done: 'The run is red: opened issue #700.',
      minutes: 6,
    });
  });

  it('opens no second issue, and adds no second line, when GitHub did what it did not answer', async () => {
    const opening = createGitHub({ faults: [{ method: 'POST', done: true }] });
    await passing({ run: runOf(1), needs: RED, call: opening.call });
    const once = createGitHub();
    await announce({ run: runOf(1), needs: RED, call: once.call });
    expect(opening.issues).toEqual(once.issues);

    const adding = createGitHub({ faults: [{ method: 'PATCH', done: true }] });
    await announce({ run: runOf(1), needs: RED, call: adding.call });
    await passing({ run: runOf(2), needs: RED, call: adding.call });
    await announce({ run: runOf(2), needs: RED, call: once.call });
    expect(adding.issues).toEqual(once.issues);
  });

  it('leaves one comment when the issue is closed at a later try', async () => {
    const github = createGitHub({ faults: [{ method: 'PATCH' }, { method: 'PATCH' }] });
    await announce({ run: runOf(1), needs: RED, call: github.call });
    expect(await passing({ run: runOf(2), needs: GREEN, call: github.call })).toEqual({
      done: 'The run is green: closed issue #700.',
      minutes: 6,
    });
    expect(github.issues).toMatchObject([
      { state: 'closed', comments: [`[Run 402](${addressOf(2)}) of commit ${COMMIT} is green.`] },
    ]);
  });

  it('that lasts ends the announcement with the last answer, after 21 minutes and four tries', async () => {
    const github = createGitHub({ faults: Array.from({ length: 9 }, () => ({ method: 'GET' })) });
    const { error, minutes } = await passing({ run: runOf(1), needs: RED, call: github.call });
    expect(String(error)).toContain('GitHub answered GET /issues?');
    expect(minutes).toBe(21);
    expect(github.requests).toHaveLength(4);
  });

  it('is not what a refused call is, which is not tried again', async () => {
    const github = createGitHub({ failing: 'POST' });
    const { error, minutes } = await passing({ run: runOf(1), needs: RED, call: github.call });
    expect(String(error)).toContain('GitHub answered POST /issues with 403: ');
    expect(minutes).toBe(0);
    expect(github.writes()).toHaveLength(1);
  });
});

describe('the calls to GitHub', () => {
  it('ask for the issues of the workflow account, open and closed, the newest first', async () => {
    const github = createGitHub();
    await announce({ run: runOf(1), needs: GREEN, call: github.call });
    const [list] = github.requests;
    expect(list?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(Object.fromEntries(new URL(`${API}${list?.path}`).searchParams)).toEqual({
      creator: 'github-actions[bot]',
      state: 'all',
      sort: 'created',
      direction: 'desc',
      per_page: '100',
    });
  });

  it('fail with what GitHub answered, on one line and without the token', async () => {
    const github = createGitHub({ failing: 'POST' });
    const failed = announce({ run: runOf(1), needs: RED, call: github.call });
    await expect(failed).rejects.toThrow(
      'GitHub answered POST /issues with 403: { "message": "Resource not accessible by integration" }',
    );
    await expect(failed).rejects.not.toThrow(TOKEN);
  });
});

describe('scripts/announce-daily-run.mjs', () => {
  /**
   * Runs the script as the job does, against the stand-in behind HTTP.
   * @param {ReturnType<typeof createGitHub>} github
   * @param {Record<string, string>} [env]
   */
  async function run(github, env = {}) {
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        const { status, answer } = github.handle(
          request.method ?? '',
          (request.url ?? '').replace('/repos/example/webarchi', ''),
          request.headers.authorization ?? null,
          body,
        );
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(answer, null, 2));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    try {
      const child = spawn(process.execPath, [join(REPO_ROOT, 'scripts/announce-daily-run.mjs')], {
        env: {
          PATH: process.env.PATH,
          GITHUB_EVENT_NAME: 'schedule',
          GITHUB_REPOSITORY: 'example/webarchi',
          GITHUB_RUN_ID: String(runOf(1).id),
          GITHUB_RUN_NUMBER: String(runOf(1).number),
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_SHA: COMMIT,
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_API_URL: `http://127.0.0.1:${port}`,
          GITHUB_TOKEN: TOKEN,
          NEEDS: JSON.stringify(RED, null, 2),
          ...env,
        },
      });
      let output = '';
      child.stdout.on('data', (chunk) => (output += chunk));
      child.stderr.on('data', (chunk) => (output += chunk));
      const status = await new Promise((resolve) => child.on('close', resolve));
      return { status, output };
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  it('opens the issue of a red run and closes it at the next green one', async () => {
    const github = createGitHub();
    expect(await run(github)).toEqual({
      status: 0,
      output: 'The run is red: opened issue #700.\n',
    });
    expect(github.issues[0]?.body).toContain(`- [Run 401](${addressOf(1)}) of commit ${COMMIT}`);
    const green = { GITHUB_RUN_ID: String(runOf(2).id), NEEDS: JSON.stringify(GREEN) };
    expect(await run(github, green)).toEqual({
      status: 0,
      output: 'The run is green: closed issue #700.\n',
    });
    expect(github.issues[0]?.state).toBe('closed');
  });

  it('ends with 1 when GitHub refuses a call, as an annotation of the run and without the token', async () => {
    const { status, output } = await run(createGitHub({ failing: 'POST' }));
    expect(status).toBe(1);
    expect(output).toContain(
      '::error title=Announcing the daily run::GitHub answered POST /issues with 403: ',
    );
    expect(output).not.toContain(TOKEN);
  });

  it('ends with 1, and calls nobody, for another event and without the results', async () => {
    const github = createGitHub();
    const pullRequest = await run(github, { GITHUB_EVENT_NAME: 'pull_request' });
    expect(pullRequest.status).toBe(1);
    expect(pullRequest.output).toContain('not a run of the event pull_request');
    expect((await run(github, { NEEDS: '' })).status).toBe(1);
    expect((await run(github, { NEEDS: '{}' })).status).toBe(1);
    expect((await run(github, { GITHUB_TOKEN: '' })).status).toBe(1);
    expect(github.requests).toEqual([]);
  });
});
