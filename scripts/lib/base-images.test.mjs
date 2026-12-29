// The base images of the stacks (#319, ADR-0018): every Dockerfile and compose file of this
// repository names them by version and digest, and one image at one version everywhere; and the
// check and the update of scripts/base-images.mjs, against what Docker Hub answered on 2026-12-29
// (base-images.recorded.json, with a part of each list of tags), so that no test asks the registry.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  LINES,
  SILENT_DAYS,
  STATE_FILE,
  UPDATE_DAYS,
  checkImages,
  filesWithImages,
  problemsOf,
  referencesIn,
  updateImages,
} from './base-images.mjs';
import { readCompose, valueAt } from './compose-parity.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const DIGEST = `sha256:${'a'.repeat(64)}`;
const NODE = `node:24.1.2-bookworm-slim@${DIGEST}`;

/**
 * @typedef {{ tags: string[], manifests: Record<string, Record<string, string>>, link?: string }} Recorded
 *   `link` is the address of the next page of the tags, which Docker Hub did not give.
 * @typedef {{ build?: { context?: string, dockerfile?: string }, image?: string }} Service
 */

/** @returns {Record<string, Recorded>} */
const recorded = () =>
  JSON.parse(readFileSync(new URL('base-images.recorded.json', import.meta.url), 'utf8'));

describe('the images that the files of this repository name', () => {
  const files = filesWithImages(REPO_ROOT);
  const references = files.flatMap((file) => file.references);

  it('are full versions with their digests, one per image', () => {
    expect(problemsOf(references)).toEqual([]);
  });

  it('are those of the lines, so that no line is left of an image that is gone', () => {
    const names = references.map(({ reference }) => reference.split(':', 1).join(''));
    expect([...new Set(names)].sort()).toEqual([...LINES.keys()].sort());
  });

  it('are found in every compose file as Compose reads it, and in every Dockerfile that it builds', () => {
    const found = files.map(({ file }) => file);
    for (const stack of ['demo', 'preview', 'production', 'test']) {
      const file = `docker-compose.${stack}.yml`;
      const services = Object.values(
        /** @type {Record<string, Service>} */ (valueAt(readCompose(file), 'services')),
      );
      const own = files.find((read) => read.file === `infra/docker/${file}`)?.references ?? [];
      // An image beside a build is the name of what is built.
      expect(own.map(({ reference }) => reference).sort(), file).toEqual(
        services.flatMap(({ build, image }) => (build ? [] : [String(image)])).sort(),
      );
      const built = services.flatMap(({ build }) =>
        build
          ? [posix.join('infra/docker', build.context ?? '.', build.dockerfile ?? 'Dockerfile')]
          : [],
      );
      expect(built.length, file).toBeGreaterThan(5);
      for (const dockerfile of new Set(built)) {
        // Trilibre's own Dockerfile belongs to its repository.
        if (!dockerfile.startsWith('.cache/healthydata/')) {
          expect(found, `${file}: ${dockerfile}`).toContain(dockerfile);
        }
      }
    }
    expect(found).toContain('scripts/lib/pki.mjs');
  });
});

describe('what counts as naming an image', () => {
  /**
   * @param {string} file
   * @param {...string} lines
   */
  const named = (file, ...lines) =>
    referencesIn(file, lines.join('\n')).map(({ line, reference }) => `${line} ${reference}`);

  it('is every stage, copy, mount, and syntax of a Dockerfile, but not its own stages', () => {
    expect(
      named(
        'a/some.Dockerfile',
        '# syntax=docker/dockerfile:1',
        '# FROM a comment',
        'FROM --platform=linux/amd64 node:24 AS Build',
        'from build as next',
        'COPY --from=build --chown=1:1 /a /b',
        'COPY --from=0 /a /b',
        'COPY --chown=1:1 --from=busybox:1 /a /b',
        'RUN --mount=type=bind,from=alpine:3,target=/x true',
        'RUN --mount=from=alpine:4,target=/x true',
        'FROM scratch',
        'FROM ${BASE}',
      ),
    ).toEqual([
      '1 docker/dockerfile:1',
      '3 node:24',
      '7 busybox:1',
      '8 alpine:3',
      '9 alpine:4',
      '11 ${BASE}',
    ]);
  });

  it('is the image of a service and of a build context in a compose file, but not what a stack builds', () => {
    expect(
      named(
        'infra/docker/docker-compose.new.yml',
        '    image: postgres:16-alpine # the database',
        '    image: webarchi-healthydata:${HEALTHYDATA_REVISION:?start it}',
        '    # image: node:24',
        '        tools: docker-image://alpine:3',
        '        # tools: docker-image://alpine:3',
      ),
    ).toEqual(['1 postgres:16-alpine', '4 alpine:3']);
    expect(named('compose.yaml', 'image: nginx')).toEqual(['1 nginx']);
    expect(named('docs/testing.md', 'image: nginx')).toEqual([]);
  });

  it("leaves out the drawing of Archi's images, which no stack runs", () => {
    expect(named('scripts/archi-images/Dockerfile', 'FROM ubuntu:24.04')).toEqual([]);
  });
});

describe('what is wrong with a pin', () => {
  /** @param {...string} references */
  const problems = (...references) =>
    problemsOf(references.map((reference, index) => ({ file: 'f', line: index + 1, reference })));

  it('is nothing for one full version with one digest, however often it is named', () => {
    expect(problems(NODE, NODE, `smallstep/step-ca:0.30.2@${DIGEST}`)).toEqual([]);
  });

  it.each([
    ['no digest', 'node:24.1.2-bookworm-slim'],
    ['no full version', `node:24-bookworm-slim@${DIGEST}`],
    ['no version', `node@${DIGEST}`],
    ['another major version', `node:26.1.2-bookworm-slim@${DIGEST}`],
    ['another distribution', `node:24.1.2-alpine@${DIGEST}`],
    ["nginx's mainline", `nginx:1.31.2-alpine@${DIGEST}`],
    ['a short digest', `node:24.1.2-bookworm-slim@${DIGEST.slice(0, -1)}`],
    ['another version than the one it is held at', `goacme/lego:v4.35.2@${DIGEST}`],
    ['an image without a line', `busybox:1.37.0@${DIGEST}`],
    ['a variable', '${BASE}'],
    ['a variable as its version', 'postgres:${VERSION}'],
    ['another registry', `example.org/node:24.1.2-bookworm-slim@${DIGEST}`],
  ])('is %s', (_what, reference) => {
    expect(problems(reference)).toEqual([expect.stringContaining(`f:1: ${reference} is `)]);
  });

  it('is another version or another digest of one image in two places', () => {
    const others = [NODE.replace('24.1.2', '24.1.3'), NODE.replace('aaa', 'bbb')];
    for (const other of others) {
      expect(problems(NODE, other)).toEqual([`f:2: ${other} is ${NODE} in another place`]);
    }
  });
});

/** @type {string[]} */
const folders = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/**
 * A checkout with these files, last updated on 2026-12-01.
 * @param {Record<string, string>} files
 */
function checkout(files) {
  const root = mkdtempSync(join(tmpdir(), 'webarchi-base-images-'));
  folders.push(root);
  const all = { [STATE_FILE]: '{ "updated": "2026-12-01" }', ...files };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  expect(spawnSync('git', ['init', '--quiet'], { cwd: root }).status).toBe(0);
  return {
    root,
    /** @param {string} file */
    read: (file) => readFileSync(join(root, file), 'utf8'),
  };
}

/**
 * Docker Hub as it answered, with what a test changes in its answers.
 * @param {(answers: Record<string, Recorded>) => void} [change]
 */
function registry(change = () => undefined) {
  const answers = recorded();
  change(answers);
  /** @type {string[]} */
  const asked = [];
  /** @type {typeof globalThis.fetch} */
  const fetch = (input, init = {}) => {
    const url = new URL(String(input));
    const headers = new Headers(init.headers);
    asked.push(`${init.method ?? 'GET'} ${url.host}${url.pathname}`);
    expect(init.signal, 'every request has the time limit').toBeInstanceOf(AbortSignal);
    if (url.host === 'auth.docker.io') {
      const [, repository] =
        /^repository:(.+):pull$/.exec(url.searchParams.get('scope') ?? '') ?? [];
      return Promise.resolve(Response.json({ token: `for ${repository}` }));
    }
    const [, repository = '', what = '', tag = ''] =
      /^\/v2\/(.+)\/(tags|manifests)\/([^/]+)$/.exec(url.pathname) ?? [];
    expect(headers.get('authorization')).toBe(`Bearer for ${repository}`);
    const answer = answers[repository];
    const manifest = answer?.manifests[tag];
    if (answer !== undefined && what === 'tags') {
      const headers = answer.link === undefined ? {} : { link: answer.link };
      return Promise.resolve(Response.json({ name: repository, tags: answer.tags }, { headers }));
    }
    if (manifest !== undefined && headers.get('accept')?.includes('index')) {
      return Promise.resolve(new Response(null, { headers: manifest }));
    }
    return Promise.resolve(new Response('{"errors":[]}', { status: 404 }));
  };
  return { fetch, asked };
}

/** @param {string} name */
function newestPin(name) {
  const [[tag, headers] = ['', {}]] = Object.entries(
    recorded()[name.includes('/') ? name : `library/${name}`]?.manifests ?? {},
  );
  return `${name}:${tag}@${headers['docker-content-digest'] ?? ''}`;
}

const DOCKERFILE = 'apps/web/Dockerfile';
const COMPOSE = 'infra/docker/docker-compose.test.yml';

describe('the update', () => {
  const today = '2026-12-29';

  it('writes the newest version of every line with its digest, everywhere, and the day', async () => {
    const { root, read } = checkout({
      [DOCKERFILE]:
        '# node:24.9.0-bookworm-slim of a comment\r\n' +
        'FROM node:24.9.0-bookworm-slim AS build\r\nFROM nginx:1.30.8-alpine\r\n' +
        'COPY --from=build /a /b\r\n',
      [COMPOSE]: [
        'services:',
        '  a:',
        `    image: node:24.10.0-bookworm-slim@${DIGEST} # kept`,
        '  b:',
        '    image: postgres:16-alpine',
        '  c:',
        '    image: goacme/lego:v4.29.0',
        '',
      ].join('\n'),
      'scripts/lib/pki.mjs': "export const IMAGE = 'smallstep/step-cli:0.31.0';\n",
    });
    const { fetch, asked } = registry();
    const done = await updateImages({ root, fetch, today });

    expect(read(DOCKERFILE)).toBe(
      '# node:24.9.0-bookworm-slim of a comment\r\n' +
        `FROM ${newestPin('node')} AS build\r\nFROM ${newestPin('nginx')}\r\n` +
        'COPY --from=build /a /b\r\n',
    );
    expect(read(COMPOSE)).toBe(
      [
        'services:',
        '  a:',
        `    image: ${newestPin('node')} # kept`,
        '  b:',
        `    image: ${newestPin('postgres')}`,
        '  c:',
        `    image: ${newestPin('goacme/lego')}`,
        '',
      ].join('\n'),
    );
    expect(read('scripts/lib/pki.mjs')).toBe(
      `export const IMAGE = '${newestPin('smallstep/step-cli')}';\n`,
    );
    expect(read(STATE_FILE)).toBe(`{\n  "updated": "${today}"\n}\n`);
    expect(problemsOf(filesWithImages(root).flatMap(({ references }) => references))).toEqual([]);
    expect(done).toEqual([
      'goacme/lego: v4.29.0 becomes its newest build; held at this version by hand, and v4.35.2 is there',
      'nginx: 1.30.8-alpine becomes 1.30.9-alpine',
      'node: 24.10.0-bookworm-slim becomes 24.24.0-bookworm-slim',
      'postgres: 16-alpine becomes 16.16-alpine',
      'smallstep/step-cli: 0.31.0 becomes its newest build; held at this version by hand, and 0.31.1 is there',
    ]);
    // Only a HEAD of a manifest, which Docker Hub does not count to what an address may read.
    expect(asked.filter((request) => request.includes('/manifests/'))).toHaveLength(5);
    expect(asked.filter((request) => /^GET .*\/manifests\//.test(request))).toEqual([]);
  });

  it('writes the day when every pin is the newest already, and nothing else', async () => {
    const text = `FROM ${newestPin('node')}\n`;
    const { root, read } = checkout({ [DOCKERFILE]: text });
    expect(await updateImages({ root, fetch: registry().fetch, today })).toEqual([
      'node: 24.24.0-bookworm-slim is the newest',
    ]);
    expect(read(DOCKERFILE)).toBe(text);
    expect(JSON.parse(read(STATE_FILE))).toEqual({ updated: today });
  });

  /** @type {[string, string, (nginx: Recorded) => void][]} */
  const REFUSED = [
    ['does not know the image', 'answered with 404', (nginx) => (nginx.manifests = {})],
    [
      'no longer lists the pinned version, so that its list may miss the newest one',
      'or no longer has 1.30.8-alpine',
      (nginx) => {
        nginx.tags = ['1.30.0-alpine'];
        nginx.manifests['1.30.0-alpine'] = { ...nginx.manifests['1.30.9-alpine'] };
      },
    ],
    [
      'gives its list in pages',
      'list of tags is not whole',
      (nginx) => (nginx.link = '</v2/more>; rel="next"'),
    ],
    [
      'gives the image of one architecture',
      'no digest of an index for 1.30.9-alpine',
      (nginx) =>
        Object.assign(nginx.manifests['1.30.9-alpine'] ?? {}, {
          'content-type': 'application/vnd.oci.image.manifest.v1+json',
        }),
    ],
    [
      'gives something else than a digest',
      'no digest of an index for 1.30.9-alpine',
      (nginx) =>
        Object.assign(nginx.manifests['1.30.9-alpine'] ?? {}, {
          'docker-content-digest': `${DIGEST} AS other`,
        }),
    ],
  ];
  it.each(REFUSED)('writes nothing when the registry %s', async (_what, why, change) => {
    const files = {
      [DOCKERFILE]: 'FROM node:24.9.0-bookworm-slim\nFROM nginx:1.30.8-alpine\n',
      [STATE_FILE]: '{ "updated": "2026-12-01" }',
    };
    const { root, read } = checkout(files);
    const { fetch } = registry((answers) => {
      const nginx = answers['library/nginx'];
      if (nginx !== undefined) change(nginx);
    });
    const update = updateImages({ root, fetch, today });
    await expect(update).rejects.toThrow(
      'Nothing is written: the registry gave no answer for nginx',
    );
    await expect(update).rejects.toThrow(why);
    expect(read(DOCKERFILE)).toBe(files[DOCKERFILE]);
    expect(read(STATE_FILE)).toBe(files[STATE_FILE]);
  });
});

describe('the check', () => {
  /**
   * The day this many days after the last update.
   * @param {number} days
   */
  const after = (days) =>
    new Date(Date.parse('2026-12-01') + days * 86_400_000).toISOString().slice(0, 10);
  const since = (/** @type {number} */ days) =>
    `the last update was on 2026-12-01, ${days} days ago`;
  const NEWEST = newestPin('nginx');
  const OLDER = `nginx:1.30.8-alpine@${DIGEST}`;
  const REBUILT = NEWEST.replace(/sha256:.*/, DIGEST);

  /**
   * @param {string} image
   * @param {number} days
   * @param {typeof globalThis.fetch} [fetch]
   */
  const check = (image, days, fetch = registry().fetch) =>
    checkImages({
      root: checkout({ [DOCKERFILE]: `FROM ${image}\n` }).root,
      fetch,
      today: after(days),
    });

  it('has nothing against the newest pins, however long ago the last update was', async () => {
    expect(await check(NEWEST, 400)).toEqual({
      errors: [],
      warnings: [],
      notes: ['nginx: 1.30.9-alpine is the newest'],
    });
  });

  it.each([
    ['a newer version', OLDER, '1.30.8-alpine is behind, 1.30.9-alpine is there'],
    ['a newer build', REBUILT, '1.30.9-alpine is behind, a newer build of it is there'],
  ])(
    'says that there is %s, and fails from four weeks after the last update',
    async (_what, image, said) => {
      expect(UPDATE_DAYS).toBe(28);
      expect(await check(image, 27)).toEqual({
        errors: [],
        warnings: [],
        notes: [`nginx: ${said}; ${since(27)}`],
      });
      expect(await check(image, 28)).toEqual({
        errors: [`nginx: ${said}; ${since(28)}`],
        warnings: [],
        notes: [],
      });
    },
  );

  it('names a newer version than the one that an image is held at, and does not fail for it', async () => {
    expect(await check(newestPin('smallstep/step-cli'), 400)).toEqual({
      errors: [],
      warnings: [],
      notes: [
        'smallstep/step-cli: 0.31.0 is the newest; held at this version by hand, and 0.31.1 is there',
      ],
    });
  });

  /** @type {[string, typeof globalThis.fetch, string][]} */
  const SILENT = [
    [
      'does not answer',
      () => Promise.reject(new TypeError('fetch failed', { cause: new Error('no route') })),
      'no route',
    ],
    [
      'takes too long',
      () => Promise.reject(new DOMException('The operation timed out', 'TimeoutError')),
      'The operation timed out',
    ],
    [
      'answers with a fault',
      () => Promise.resolve(new Response('', { status: 503 })),
      'auth.docker.io answered with 503',
    ],
  ];
  it.each(SILENT)(
    'warns when the registry %s, and fails after eight weeks',
    async (_what, fetch, why) => {
      expect(SILENT_DAYS).toBe(56);
      const said = `nginx: not compared, as the registry gave no answer (${why})`;
      expect(await check(OLDER, 55, fetch)).toEqual({
        errors: [],
        warnings: [`${said}; ${since(55)}`],
        notes: [],
      });
      expect((await check(OLDER, 56, fetch)).errors).toEqual([`${said}; ${since(56)}`]);
    },
  );

  it('refuses a day of the last update that is none, or that is still to come', async () => {
    for (const updated of ['', 'soon', '2027-01-01']) {
      const { root } = checkout({ [STATE_FILE]: JSON.stringify({ updated }) });
      await expect(
        checkImages({ root, fetch: registry().fetch, today: '2026-12-31' }),
      ).rejects.toThrow(`${STATE_FILE} has no day of the last update`);
    }
  });
});

describe('scripts/base-images.mjs', () => {
  /**
   * Runs the command on this repository, with a registry that gives no answer, so that the update
   * writes nothing, and on a day of its own.
   * @param {string[]} args
   * @param {{ days?: number, env?: Record<string, string> }} [options]
   */
  function run(args, { days = 0, env = {} } = {}) {
    const { updated } = JSON.parse(readFileSync(join(REPO_ROOT, STATE_FILE), 'utf8'));
    const today = Date.parse(updated) + days * 86_400_000;
    const stand = `
      globalThis.fetch = () => Promise.resolve(new Response('', { status: 503 }));
      const Real = Date;
      globalThis.Date = class extends Real { constructor() { super(${today}); } };`;
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        `data:text/javascript,${encodeURIComponent(stand)}`,
        join(REPO_ROOT, 'scripts/base-images.mjs'),
        ...args,
      ],
      { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } },
    );
    return { status: result.status, out: result.stdout + result.stderr };
  }

  it('ends with 0 on a day without an answer of the registry, with a warning per image', () => {
    const { status, out } = run(['check'], { days: 27, env: { GITHUB_ACTIONS: 'true' } });
    expect(out.match(/^::warning title=Base images::/gm)).toHaveLength(LINES.size);
    expect(out).not.toContain('::error');
    expect(status).toBe(0);
  });

  it('ends with 1 when the check fails, and names the command that updates the pins', () => {
    const { status, out } = run(['check'], { days: SILENT_DAYS });
    expect(out).toContain('error: nginx: not compared');
    expect(out).toContain('error: Run "pnpm images:update"');
    expect(status).toBe(1);
  });

  it('ends with 1 when the update writes nothing, and when the check cannot be made', () => {
    const update = run(['update']);
    expect(update.out).toContain('error: Nothing is written: the registry gave no answer');
    expect(update.status).toBe(1);
    // The day of the last update is still to come.
    const check = run(['check'], { days: -1 });
    expect(check.out).toContain(`error: ${STATE_FILE} has no day of the last update`);
    expect(check.status).toBe(1);
  });

  it('refuses another command', () => {
    for (const args of [[], ['look'], ['check', 'update']]) {
      expect(run(args)).toEqual({
        status: 2,
        out: 'Usage: node scripts/base-images.mjs <check|update>\n',
      });
    }
  });
});
