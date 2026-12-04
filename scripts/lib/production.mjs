// The production stack (issue #137; infra/docker/README.md, "The production stack") and the demo
// built like it beside it (issue #286, "The demo stack"): what scripts/stack.mjs needs beyond the
// preview's flow. Both run behind a reverse proxy on their host and publish their web alone on the
// loopback interface (scripts/lib/hosted-stacks.mjs); production has no reset, destroy or down,
// and the demo a reset but no backup:
//
//   - the checkout it builds from: clean, without a file that Git ignores and an image's build
//     would take all the same, and a commit of origin/main (a rollback to an earlier one included)
//     unless --allow-unmerged asks for a test run of the stack itself;
//   - the health check (`status`): every service in its state, the web's answer, and the app-api's
//     answer through the web, over TLS verified against the stack's root by the name the reverse
//     proxy uses; non-zero when anything fails, for a rollout to decide by;
//   - production's backup (`backup`): a dump of OneDB in pg_dump's custom format, read over
//     PostgreSQL's local socket as on the database host, which changes nothing, read back in full
//     by pg_restore before it gets its name.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { get } from 'node:https';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { BOOTSTRAP_ROLE } from './healthydata-database.mjs';
import { REPO_ROOT, STACKS, git, serviceContainer } from './healthydata.mjs';
import { hostedStack } from './hosted-stacks.mjs';
import { pkiDir } from './pki.mjs';

export const PRODUCTION = 'production';

/**
 * The web of a stack behind the reverse proxy as the proxy reaches it: the loopback address and the
 * certificate's name.
 * @param {'production' | 'demo'} stackName
 */
export function hostedWeb(stackName) {
  hostedStack(stackName);
  return Object.freeze({ url: STACKS[stackName].webUrl, servername: 'localhost' });
}

/** The production stack's {@link hostedWeb}. */
export const PRODUCTION_WEB = hostedWeb(PRODUCTION);

/** The services that keep running, each with a health check (the compose file). */
export const LONG_RUNNING_SERVICES = Object.freeze([
  'ca',
  'healthydata-postgres',
  'healthydata-postgres-cert',
  'healthydata-schema-cert',
  'healthydata-api',
  'healthydata-api-cert',
  'healthydata-db-cert',
  'semantic-install-cert',
  'app-api',
  'app-api-cert',
  'web',
  'web-cert',
]);

/** The services that run once per start and exit 0 (`restart: 'no'`). */
export const ONE_SHOT_SERVICES = Object.freeze([
  'ca-fingerprint',
  'healthydata-schema',
  'semantic-install',
]);

/**
 * The variable that names another folder for the backups than .cache/production-backups, which is
 * in the checkout under a folder that Git ignores: a clean of ignored files removes it.
 */
export const BACKUP_DIR_VARIABLE = 'WEBARCHI_PRODUCTION_BACKUP_DIR';

/** The flag that lets a test run build a commit that is not on origin/main. */
export const ALLOW_UNMERGED_FLAG = '--allow-unmerged';

/** The patterns of a `.dockerignore`, without its comments and empty lines. */
export function dockerignorePatterns(text) {
  const patterns = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  const exception = patterns.find((pattern) => pattern.startsWith('!'));
  if (exception !== undefined) {
    // An exception would bring back what an earlier pattern left out; this reader has none.
    throw new Error(
      `.dockerignore has the exception ${exception}, which the checkout rule cannot read`,
    );
  }
  return patterns;
}

/** A `.dockerignore` pattern as an expression over a path from the build context's root. */
function patternExpression(pattern) {
  const segments = pattern.replace(/^\/+|\/+$/g, '').split('/');
  const body = segments.map((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === '**') {
      // Any number of folders, none included.
      return last ? '.*' : '(?:[^/]+/)*';
    }
    const one = segment
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*+/g, '[^/]*')
      .replace(/\?/g, '[^/]');
    return last ? one : `${one}/`;
  });
  return new RegExp(`^${body.join('')}$`);
}

/**
 * Whether the patterns of a `.dockerignore` leave a path out of the build context: the path itself
 * or a folder above it matches, as Docker matches them, from the context's root (`.env` is the
 * root's only, a pattern needs a leading double star and slash for any depth).
 * @param {string} path a path from the repository's root, with forward slashes
 * @param {readonly string[]} patterns {@link dockerignorePatterns}
 */
export function leftOutOfBuild(path, patterns) {
  const segments = path.replace(/\/+$/, '').split('/');
  const expressions = patterns.map(patternExpression);
  return segments.some((_, index) => {
    const prefix = segments.slice(0, index + 1).join('/');
    return expressions.some((expression) => expression.test(prefix));
  });
}

/** The root `.dockerignore`: of the build context that the app-api's and the web's images take. */
function readDockerignore() {
  return readFileSync(join(REPO_ROOT, '.dockerignore'), 'utf8');
}

/**
 * The files and folders that Git ignores and an image's build would take all the same, of
 * `git status --porcelain --ignored --untracked-files=normal`: the app-api's and the web's images copy whole folders of the
 * working tree, so an ignored file in one, such as a `.env.local` that the web's build reads,
 * would ship without `git status` showing it (issue #321). A path that Git quotes is counted too.
 * @param {string} status
 * @param {readonly string[]} patterns
 * @returns {string[]}
 */
export function ignoredInBuild(status, patterns) {
  return status
    .split('\n')
    .filter((line) => line.startsWith('!! '))
    .map((line) => line.slice(3))
    .filter((path) => path.startsWith('"') || !leftOutOfBuild(path, patterns));
}

/**
 * Why the checkout may not be built into the production stack or the demo, or null. Every image is
 * built from the working tree (the compose files' build contexts), so a change that is not
 * committed, a file Git does not ignore, or an ignored file that `.dockerignore` does not leave out
 * would ship unseen; and both take main only, an earlier commit of it included (a rollback), unless
 * the flag asks for a test run of the stack.
 * @param {{ allowUnmerged: boolean, run?: (args: string[]) => string, dockerignore?: string }} options
 */
export function checkoutProblem({ allowUnmerged, run = git, dockerignore = readDockerignore() }) {
  // --untracked-files=normal: whatever Git's configuration says. With status.showUntrackedFiles=no
  // the status would list neither the untracked nor the ignored files, and the rule would pass.
  // Not `all`, which lists every file of an ignored folder such as node_modules by itself.
  const status = run(['status', '--porcelain', '--ignored', '--untracked-files=normal']);
  const changes = status === '' ? [] : status.split('\n').filter((line) => !line.startsWith('!! '));
  if (changes.length > 0) {
    const count = changes.length;
    return (
      `The checkout has ${count} change${count === 1 ? '' : 's'} that ${count === 1 ? 'is' : 'are'} ` +
      'not committed, or files Git does not ignore (git status): the images are built from the ' +
      'working tree, so the stack builds a clean checkout only. Nothing has been changed.'
    );
  }
  const taken = ignoredInBuild(status, dockerignorePatterns(dockerignore));
  if (taken.length > 0) {
    const shown = taken.slice(0, 5).join(', ') + (taken.length > 5 ? ', ...' : '');
    return (
      `The checkout has ${taken.length} path${taken.length === 1 ? '' : 's'} that Git ignores and ` +
      `an image's build would take all the same (${shown}; git status --ignored): the images ` +
      'copy folders of the working tree as they are. Remove them, or have .dockerignore leave ' +
      'them out. Nothing has been changed.'
    );
  }
  if (allowUnmerged) {
    return null;
  }
  try {
    run(['merge-base', '--is-ancestor', 'HEAD', 'origin/main']);
    return null;
  } catch {
    return (
      'HEAD is no commit of origin/main (git merge-base --is-ancestor HEAD origin/main): the stack ' +
      `takes main only. Fetch and check out main, or pass ${ALLOW_UNMERGED_FLAG} for a test run of ` +
      'the stack itself. Nothing has been changed.'
    );
  }
}

/**
 * GET over HTTPS that trusts the given root alone and verifies the certificate by `servername`.
 * @returns {Promise<{ status: number, headers: import('node:http').IncomingHttpHeaders, body: string }>}
 */
export function httpsGet(url, { ca, servername, headers = {}, timeoutMs = 10_000 }) {
  return new Promise((resolve, reject) => {
    const request = get(url, { ca, servername, headers, timeout: timeoutMs }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () =>
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
    request.on('timeout', () => request.destroy(new Error(`no answer within ${timeoutMs} ms`)));
    request.on('error', reject);
  });
}

/** The exported root of the CA of the production stack or the demo, or null before its first start. */
export function readHostedRoot(cacheDir, stackName = PRODUCTION) {
  hostedStack(stackName);
  const file = join(pkiDir(cacheDir, stackName), 'root_ca.crt');
  return existsSync(file) ? { file, pem: readFileSync(file, 'utf8') } : null;
}

/**
 * A `fetch` for {@link import('./app-api-readiness.mjs').waitForMetamodel} that reaches the
 * app-api through the web of the production stack or the demo, as the reverse proxy does.
 */
export function webFetch({ ca, servername = PRODUCTION_WEB.servername }) {
  return async (url, init = {}) => {
    const answer = await httpsGet(String(url), { ca, servername, headers: init.headers ?? {} });
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      json: async () => JSON.parse(answer.body),
    };
  };
}

/**
 * The containers of a stack (the production stack's by default) as `docker inspect` describes them,
 * one-off containers of `docker compose run` left out.
 * @returns {{ service: string, state: string, health: string | undefined, exitCode: number }[]}
 */
export function readContainers(project = STACKS.production.project) {
  const ids = execFileSync(
    'docker',
    ['ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${project}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
    .trim()
    .split(/\s+/)
    .filter((id) => id !== '');
  if (ids.length === 0) {
    return [];
  }
  const inspected = JSON.parse(
    execFileSync('docker', ['inspect', ...ids], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
  return inspected
    .filter((container) => container.Config?.Labels?.['com.docker.compose.oneoff'] !== 'True')
    .map((container) => ({
      service: container.Config?.Labels?.['com.docker.compose.service'] ?? container.Name,
      state: container.State?.Status ?? 'unknown',
      health: container.State?.Health?.Status,
      exitCode: container.State?.ExitCode ?? -1,
    }));
}

/**
 * Checks the containers against the compose file's services: every long-running one running and,
 * with a health check, healthy; every one-shot one exited 0.
 * @param {{ service: string, state: string, health?: string, exitCode: number }[]} containers
 * @returns {{ ok: boolean, lines: string[] }}
 */
export function checkContainers(containers) {
  const lines = [];
  let ok = true;
  const of = (service) => containers.filter((container) => container.service === service);
  for (const service of LONG_RUNNING_SERVICES) {
    const found = of(service);
    if (found.length === 0) {
      ok = false;
      lines.push(`FAIL ${service}: no container`);
      continue;
    }
    for (const container of found) {
      const healthy =
        container.state === 'running' &&
        (container.health === undefined || container.health === 'healthy');
      ok &&= healthy;
      lines.push(
        `${healthy ? 'OK  ' : 'FAIL'} ${service}: ${container.state}` +
          (container.health === undefined ? '' : ` (${container.health})`),
      );
    }
  }
  for (const service of ONE_SHOT_SERVICES) {
    const found = of(service);
    if (found.length === 0) {
      ok = false;
      lines.push(`FAIL ${service}: no container`);
      continue;
    }
    for (const container of found) {
      const done = container.state === 'exited' && container.exitCode === 0;
      ok &&= done;
      lines.push(
        `${done ? 'OK  ' : 'FAIL'} ${service}: ${container.state}` +
          (container.state === 'exited' ? ` with exit code ${container.exitCode}` : ''),
      );
    }
  }
  return { ok, lines };
}

/**
 * Checks the web's answers: the page at `/` with 200 and HTML, and the app-api's health through
 * the web's `/api` proxy with 200 and `ok` (HealthyData up and the metamodel loaded), and, when an
 * update asks, the revision the update built. `url` is the web's (production's by default).
 * @param {{ page: { status: number, headers: Record<string, unknown> } | Error,
 *   health: { status: number, body: string } | Error, expectedRevision?: string, url?: string }} answers
 * @returns {{ ok: boolean, lines: string[], revision?: string }}
 */
export function checkWebAnswers({ page, health, expectedRevision, url = PRODUCTION_WEB.url }) {
  const lines = [];
  let ok = true;
  if (page instanceof Error) {
    ok = false;
    lines.push(`FAIL the web does not answer ${url}/: ${page.message}`);
  } else {
    const html = String(page.headers['content-type'] ?? '').startsWith('text/html');
    const pageOk = page.status === 200 && html;
    ok &&= pageOk;
    lines.push(
      `${pageOk ? 'OK  ' : 'FAIL'} the web answers ${url}/ with ${page.status}` +
        (html ? '' : ', not HTML'),
    );
  }
  if (health instanceof Error) {
    ok = false;
    lines.push(`FAIL the app-api does not answer through the web: ${health.message}`);
    return { ok, lines };
  }
  let body;
  try {
    body = JSON.parse(health.body);
  } catch {
    body = undefined;
  }
  if (health.status !== 200 || body?.service !== 'webarchi-app-api') {
    lines.push(
      `FAIL the app-api does not answer through the web: /api/health answers ${health.status}`,
    );
    return { ok: false, lines };
  }
  const dependencies = body.dependencies ?? {};
  const healthOk = body.status === 'ok';
  const revisionOk = expectedRevision === undefined || body.revision === expectedRevision;
  lines.push(
    `${healthOk ? 'OK  ' : 'FAIL'} the app-api answers through the web: ${body.status} ` +
      `(HealthyData ${dependencies.healthyData?.status ?? 'unknown'}, metamodel ` +
      `${dependencies.metamodel?.status ?? 'unknown'}` +
      `${dependencies.metamodel?.code ? ` ${dependencies.metamodel.code}` : ''})`,
  );
  lines.push(
    `${revisionOk ? 'OK  ' : 'FAIL'} the app-api runs WebArchi ${body.revision}` +
      (expectedRevision === undefined || revisionOk
        ? ''
        : `, but the update built ${expectedRevision}`),
  );
  return { ok: ok && healthOk && revisionOk, lines, revision: body.revision };
}

/**
 * The health check of the production stack or the demo: the containers, the web, and the app-api
 * through the web, verified against the exported root by the name localhost, as the reverse proxy
 * reaches it.
 * @param {{ cacheDir: string, expectedRevision?: string, stackName?: 'production' | 'demo' }} options
 * @returns {Promise<{ ok: boolean, lines: string[] }>}
 */
export async function hostedStatus({ cacheDir, expectedRevision, stackName = PRODUCTION }) {
  const web = hostedWeb(stackName);
  const containers = checkContainers(readContainers(STACKS[stackName].project));
  const root = readHostedRoot(cacheDir, stackName);
  if (root === null) {
    return {
      ok: false,
      lines: [
        ...containers.lines,
        `FAIL no exported root in ${join(pkiDir(cacheDir, stackName), 'root_ca.crt')}: ` +
          `the stack has not started yet (pnpm ${hostedStack(stackName).script}:up)`,
      ],
    };
  }
  const options = { ca: root.pem, servername: web.servername };
  const settle = (promise) => promise.catch((error) => error);
  const [page, health] = await Promise.all([
    settle(httpsGet(`${web.url}/`, options)),
    settle(
      httpsGet(`${web.url}/api/health`, {
        ...options,
        headers: { accept: 'application/json' },
      }),
    ),
  ]);
  const answers = checkWebAnswers({ page, health, expectedRevision, url: web.url });
  return { ok: containers.ok && answers.ok, lines: [...containers.lines, ...answers.lines] };
}

/**
 * The WebArchi revision the running app-api was built from (`WEBARCHI_REVISION` in its container's
 * environment), or `unknown`: the revision a backup was taken of. The checkout's may already be
 * the next one, as a rollout checks it out before the backup.
 */
export function runningWebArchiRevision(stackName = PRODUCTION) {
  const container = serviceContainer(stackName, 'app-api');
  if (container === null) {
    return 'unknown';
  }
  const env = JSON.parse(
    execFileSync('docker', ['inspect', '--format', '{{json .Config.Env}}', container], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
  const entry = (env ?? []).find((line) => line.startsWith('WEBARCHI_REVISION='));
  return entry?.slice('WEBARCHI_REVISION='.length) || 'unknown';
}

/** The folder of the backups when none is named: `.cache/production-backups`, in the checkout. */
export function defaultBackupDirectory(cacheDir) {
  return join(cacheDir, 'production-backups');
}

/** The folder of the backups: WEBARCHI_PRODUCTION_BACKUP_DIR, or {@link defaultBackupDirectory}. */
export function backupDirectory({ cacheDir, env = process.env }) {
  const asked = (env[BACKUP_DIR_VARIABLE] ?? '').trim();
  return asked === '' ? defaultBackupDirectory(cacheDir) : asked;
}

/** The name of a backup taken at `date`, in UTC, which sorts by time. */
export function backupName(date = new Date()) {
  const stamp = date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
  return `webarchi-production-onedb-${stamp}.dump`;
}

/**
 * The tables whose rows pg_restore read, from the lines that `pg_restore --verbose` prints on
 * standard error ("processing data for table …").
 */
export function restoredTables(stderr) {
  return stderr.split('\n').filter((line) => line.includes('processing data for table '));
}

/**
 * Runs a command with its standard input from the file `input`, if any, and its standard output
 * through the streams of `output`, or nowhere, with back pressure. Resolves with its exit code, its
 * stderr, and the error of a stream that failed (the command is then stopped), so that the caller
 * reports both; throws only when the command cannot start. The exit is awaited on every path.
 */
async function run(command, args, { input, output = [] }) {
  const child = spawn(command, args, {
    stdio: [input ? 'pipe' : 'ignore', output.length > 0 ? 'pipe' : 'ignore', 'pipe'],
  });
  const stderr = [];
  child.stderr.on('data', (chunk) => stderr.push(chunk));
  const exited = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  const streams = Promise.all([
    output.length > 0 ? pipeline(child.stdout, ...output) : undefined,
    input ? pipeline(createReadStream(input), child.stdin) : undefined,
  ]).catch((error) => {
    child.kill();
    throw error;
  });
  const [code, piped] = await Promise.allSettled([exited, streams]);
  if (code.status === 'rejected') {
    throw code.reason;
  }
  return {
    code: code.value,
    stderr: Buffer.concat(stderr).toString('utf8'),
    streamError: piped.status === 'rejected' ? piped.reason : undefined,
  };
}

/** What went wrong with a command of {@link run}, for an error message. */
function failure(result) {
  return [
    result.streamError instanceof Error ? result.streamError.message : '',
    result.stderr
      .split('\n')
      .filter((line) => !line.startsWith('pg_restore: ') || /error|warning/i.test(line))
      .join('\n')
      .trim(),
  ]
    .filter((part) => part !== '')
    .join('; ');
}

/** A pass-through stream that feeds a hash. */
function hashing(hash) {
  return new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
}

/**
 * Writes a dump of OneDB of the production stack's running PostgreSQL to `dir`, mode 0600: pg_dump
 * in its custom format as the bootstrap superuser over the local socket, which only reads, in one
 * snapshot. The dump is written under a temporary name and read back in full by pg_restore in the
 * same container (`--file=/dev/null`: every table's rows are decoded, nothing is restored), and
 * named only when that succeeds and has read rows, together with a metadata file beside it that
 * records what it holds; a failure leaves neither. Returns what it wrote.
 * @param {{ container: string, dir: string, date?: Date, healthyDataRevision: string,
 *   webarchiRevision: string }} options
 */
export async function writeBackup({ container, dir, date = new Date(), ...revisions }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = backupName(date);
  const file = join(dir, name);
  if (existsSync(file)) {
    throw new Error(`${file} exists already; nothing has been written`);
  }
  // The name is reserved exclusively for this run, so that a second backup of the same second
  // (the name has seconds) neither shares nor removes this run's staged files.
  const reservation = `${file}.lock`;
  try {
    closeSync(openSync(reservation, 'wx', 0o600));
  } catch (error) {
    if (error?.code === 'EEXIST') {
      throw new Error(
        `${reservation} exists: another backup of the same second runs, or one was interrupted; ` +
          'nothing has been written',
        { cause: error },
      );
    }
    throw error;
  }
  const partial = `${file}.partial`;
  const describing = `${file}.json.partial`;
  const hash = createHash('sha256');
  let published = false;
  try {
    const dump = await run(
      'docker',
      ['exec', container, 'pg_dump', '-U', BOOTSTRAP_ROLE, '-d', 'onedb', '--format=custom'],
      { output: [hashing(hash), createWriteStream(partial, { mode: 0o600 })] },
    );
    if (dump.code !== 0 || dump.streamError !== undefined) {
      throw new Error(`pg_dump failed with exit code ${dump.code}: ${failure(dump)}`);
    }
    // The whole dump goes in, so pg_restore reads it to its end: a dump cut off fails here, which
    // a listing of its table of contents alone would not notice.
    const check = await run(
      'docker',
      ['exec', '-i', container, 'pg_restore', '--verbose', '--file=/dev/null'],
      { input: partial },
    );
    const tables = restoredTables(check.stderr);
    if (check.code !== 0 || check.streamError !== undefined || tables.length === 0) {
      const reason = failure(check);
      throw new Error(
        `pg_restore does not read the dump back (exit code ${check.code}, ` +
          `${tables.length} tables' rows read)${reason ? `: ${reason}` : ''}`,
      );
    }
    // Both files are staged first and named last, the dump before its description, so that a
    // failure leaves neither under its name: a rollout finds a complete backup or none.
    const backup = {
      file: name,
      createdAt: date.toISOString(),
      format: 'pg_dump --format=custom',
      database: 'onedb',
      bytes: statSync(partial).size,
      sha256: hash.digest('hex'),
      tables: tables.length,
      ...revisions,
    };
    writeFileSync(describing, `${JSON.stringify(backup, null, 2)}\n`, { mode: 0o600 });
    renameSync(partial, file);
    published = true;
    renameSync(describing, `${file}.json`);
    return { ...backup, path: file };
  } catch (error) {
    rmSync(partial, { force: true });
    rmSync(describing, { force: true });
    if (published) {
      rmSync(file, { force: true });
    }
    throw error;
  } finally {
    rmSync(reservation, { force: true });
  }
}
