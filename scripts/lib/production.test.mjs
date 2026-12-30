// The production stack (issue #137): its compose file against what scripts/lib/production.mjs and
// scripts/stack.mjs expect of it, the checks of its health and its checkout, and its backup with a
// stand-in for `docker` on the PATH.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { REPO_ROOT, STACKS } from './healthydata.mjs';
import {
  ALLOW_UNMERGED_FLAG,
  BACKUP_DIR_VARIABLE,
  LONG_RUNNING_SERVICES,
  ONE_SHOT_SERVICES,
  PRODUCTION_WEB,
  backupDirectory,
  backupName,
  checkContainers,
  checkWebAnswers,
  checkoutProblem,
  defaultBackupDirectory,
  dockerignorePatterns,
  ignoredInBuild,
  leftOutOfBuild,
  restoredTables,
  writeBackup,
} from './production.mjs';

const compose = parse(
  readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.production.yml'), 'utf8'),
  { merge: true },
);

describe('the root .dockerignore (#321)', () => {
  const lines = (path) =>
    readFileSync(join(REPO_ROOT, path), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
  const patterns = dockerignorePatterns(readFileSync(join(REPO_ROOT, '.dockerignore'), 'utf8'));

  it('matches a pattern from the root only, and at any depth with a leading double star', () => {
    expect(leftOutOfBuild('.env', ['.env'])).toBe(true);
    expect(leftOutOfBuild('apps/web/.env', ['.env'])).toBe(false);
    expect(leftOutOfBuild('apps/web/.env', ['**/.env'])).toBe(true);
    expect(leftOutOfBuild('.env', ['**/.env'])).toBe(true);
    expect(leftOutOfBuild('apps/web/.env.local', ['**/.env.*'])).toBe(true);
    expect(leftOutOfBuild('apps/web/.envrc', ['**/.env', '**/.env.*'])).toBe(false);
    // A folder that is left out takes everything in it along; a trailing slash is Git's.
    expect(leftOutOfBuild('apps/web/dist/assets/a.js', ['**/dist'])).toBe(true);
    expect(leftOutOfBuild('apps/web/dist/', ['**/dist'])).toBe(true);
    expect(leftOutOfBuild('apps/web/distribution', ['**/dist'])).toBe(false);
    expect(leftOutOfBuild('README.md', ['*.md'])).toBe(true);
    expect(leftOutOfBuild('apps/web/README.md', ['*.md'])).toBe(false);
    expect(leftOutOfBuild('docs/adr/README.md', ['docs'])).toBe(true);
    expect(leftOutOfBuild('a/b/c', ['a/**'])).toBe(true);
    expect(leftOutOfBuild('a+b', ['a?b'])).toBe(true);
    expect(leftOutOfBuild('a.b', ['a+b'])).toBe(false);
  });

  it('leaves out, at any depth, everything that .gitignore ignores', () => {
    const ignored = lines('.gitignore').filter((pattern) => !pattern.startsWith('!'));
    expect(ignored.length).toBeGreaterThan(10);
    for (const pattern of ignored) {
      // A sample path that the pattern ignores: `*.log` gives `x.log`, `dist/` gives `dist`.
      const sample = pattern.replace(/\/$/, '').replace(/\*/g, 'x');
      // A pattern with a slash inside is the root's alone; any other matches in every folder.
      const anchored = pattern.replace(/\/$/, '').includes('/');
      for (const path of anchored ? [sample] : [sample, `apps/web/${sample}`, `a/b/c/${sample}`]) {
        expect(leftOutOfBuild(path, patterns), `${path} (${pattern})`).toBe(true);
      }
    }
  });

  it('has no file of an example environment that .gitignore would let through', () => {
    // `.gitignore` keeps `.env.example` in Git; no image needs one, and none is tracked.
    expect(lines('.gitignore').filter((pattern) => pattern.startsWith('!'))).toEqual([
      '!.env.example',
    ]);
  });

  it('leaves out no file that an image copies', () => {
    const tracked = spawnSync('git', ['ls-files', 'apps', 'packages', 'infra', 'scripts'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    expect(tracked.status).toBe(0);
    const files = tracked.stdout.split('\n').filter((file) => file !== '');
    expect(files.length).toBeGreaterThan(500);
    // Documentation at any depth stays in; only `docs` and the Markdown files of the root that no image
    // takes are left out.
    expect(files.filter((file) => leftOutOfBuild(file, patterns))).toEqual([]);
  });

  it('names what an ignored path in a build would be', () => {
    expect(
      ignoredInBuild('!! node_modules/\n!! apps/web/.env.local\n!! apps/web/notes.txt', patterns),
    ).toEqual(['apps/web/notes.txt']);
  });
});

describe("the production stack's compose file", () => {
  it('is the project webarchi-production that scripts/stack.mjs addresses', () => {
    expect(compose.name).toBe(STACKS.production.project);
  });

  it('has the long-running and one-shot services that the health check expects', () => {
    const services = Object.entries(compose.services);
    expect(
      services.filter(([, service]) => service.restart === 'no').map(([name]) => name),
    ).toEqual(expect.arrayContaining([...ONE_SHOT_SERVICES]));
    expect(services.filter(([, service]) => service.restart === 'no')).toHaveLength(
      ONE_SHOT_SERVICES.length,
    );
    const longRunning = services.filter(([, service]) => service.restart !== 'no');
    expect(longRunning.map(([name]) => name).sort()).toEqual([...LONG_RUNNING_SERVICES].sort());
    // Every one comes back after a crash or a restart of Docker, and says whether it is healthy.
    for (const [name, service] of longRunning) {
      expect(service.restart, name).toBe('unless-stopped');
      expect(service.healthcheck?.test, name).toBeDefined();
    }
  });

  it('publishes the web alone, on the loopback interface, where the health check reaches it', () => {
    const published = Object.entries(compose.services).filter(([, service]) => service.ports);
    expect(published.map(([name]) => name)).toEqual(['web']);
    expect(compose.services.web.ports).toEqual(['127.0.0.1:5275:443']);
    expect(PRODUCTION_WEB.url).toBe('https://127.0.0.1:5275');
    // The name the reverse proxy and the health check verify the web's certificate by.
    expect(compose.services['web-cert'].environment.CERT_SANS.split(',')).toContain(
      PRODUCTION_WEB.servername,
    );
  });

  it('installs the profile empty, fixed and not from the environment', () => {
    expect(compose.services['semantic-install'].environment.WEBARCHI_INSTALL_PROFILE).toBe('empty');
  });

  it('has nothing of a development machine: no test client, Mailpit, mock provider or ACME', () => {
    for (const service of ['smoke-cert', 'mailpit', 'oidc-mock', 'web-acme']) {
      expect(Object.keys(compose.services)).not.toContain(service);
    }
    const appApi = compose.services['app-api'].environment;
    for (const name of Object.keys(appApi)) {
      expect(name).not.toMatch(/^WEBARCHI_(OIDC_|ALLOW_NOT_SECRET)/);
    }
    expect(appApi.WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE).toBeUndefined();
    expect(appApi.WEBARCHI_SESSION_COOKIE_NAME).toBe('webarchi_session_production');
  });

  it('keeps its data in named volumes, and subnets of its own beside the other stacks', () => {
    expect(Object.keys(compose.volumes)).toEqual(
      expect.arrayContaining(['ca_data', 'healthydata_postgres_data']),
    );
    const subnets = Object.values(compose.networks).map((network) => network.ipam.config[0].subnet);
    const others = ['docker-compose.preview.yml', 'docker-compose.test.yml'].flatMap((file) =>
      Object.values(
        parse(readFileSync(join(REPO_ROOT, 'infra/docker', file), 'utf8')).networks,
      ).map((network) => network.ipam.config[0].subnet),
    );
    for (const subnet of subnets) {
      expect(others).not.toContain(subnet);
    }
    // PostgreSQL's pg_hba.conf takes the roles from net-db alone.
    const postgres = compose.services['healthydata-postgres'].environment;
    expect(postgres.API_HOST_CIDR).toBe(compose.networks['net-db'].ipam.config[0].subnet);
    expect(postgres.ADMIN_HOST_CIDR).toBe(compose.networks['net-db'].ipam.config[0].subnet);
  });
});

describe('the actions of the production stack (scripts/stack.mjs)', () => {
  const stack = (...args) =>
    spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/stack.mjs'), 'production', ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });

  it.each(['down', 'destroy', 'reset', 'certificate'])(
    'has no %s: no script removes production data',
    (action) => {
      const result = stack(action, '--confirm');
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('production <stop|status|backup>');
    },
  );

  it('refuses the demo profile before anything changes, without the stack lock', () => {
    const result = stack('up', '--profile', 'demo');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('always installs the profile empty');
    expect(result.stderr).not.toContain('stack-lock');
  });

  it('takes the stack lock on a machine that has one, as a test run syncs the shared clone', () => {
    const result = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/stack.mjs'), 'production', 'up', '--profile', 'demo'],
      { encoding: 'utf8', env: { PATH: process.env.PATH, STACK_LOCK_DIR: '/nonexistent' } },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('pnpm stack:session');
  });

  it.each(['healthydata-fingerprint.mjs'])(
    'leaves the production stack out of %s, which needs a client on the host',
    (script) => {
      const result = spawnSync(
        process.execPath,
        [join(REPO_ROOT, 'scripts', script), 'production'],
        {
          encoding: 'utf8',
          env: { PATH: process.env.PATH, STACK_LOCK_DIR: 'none' },
        },
      );
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('[preview|test]');
    },
  );

  it('takes --new-secret for up and update alone, and for no secret of the CA (#321)', () => {
    // `status` only reads, so a refusal that did not come would change nothing either.
    const misplaced = stack('status', '--new-secret', 'session-key');
    expect(misplaced.status).toBe(1);
    expect(misplaced.stderr).toContain('--new-secret applies to up and update');
    const unknown = stack('status', '--new-secret=ca-password');
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain('no generated secret of that name is written anew');
    const unnamed = stack('status', '--new-secret');
    expect(unnamed.status).toBe(1);
    expect(unnamed.stderr).toContain('--new-secret needs a name');
  });

  it('refuses another HealthyData branch than main', () => {
    const result = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/stack.mjs'), 'production', 'update'],
      {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, WEBARCHI_HEALTHYDATA_REF: 'feat/other' },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('the production stack always follows main');
  });
});

describe('the checkout that production builds', () => {
  const git =
    ({ changes = '', onMain = true } = {}) =>
    (args) => {
      if (args[0] === 'status') {
        return changes;
      }
      if (args[0] === 'merge-base') {
        if (!onMain) {
          throw new Error('exit code 1');
        }
        return '';
      }
      throw new Error(`unexpected git ${args.join(' ')}`);
    };

  it('takes a clean commit of origin/main, an earlier one included', () => {
    expect(checkoutProblem({ allowUnmerged: false, run: git() })).toBeNull();
  });

  it('refuses changes that are not committed, or files Git does not ignore, flag or not', () => {
    for (const allowUnmerged of [false, true]) {
      expect(
        checkoutProblem({ allowUnmerged, run: git({ changes: ' M apps/web/src/main.tsx' }) }),
      ).toMatch(/1 change that is not committed/);
      expect(
        checkoutProblem({ allowUnmerged, run: git({ changes: '?? a.txt\n?? b.txt' }) }),
      ).toMatch(/2 changes that are not committed/);
    }
  });

  it('asks Git for the ignored files too', () => {
    const asked = [];
    checkoutProblem({
      allowUnmerged: true,
      run: (args) => {
        asked.push(args);
        return '';
      },
    });
    expect(asked).toEqual([['status', '--porcelain', '--ignored', '--untracked-files=normal']]);
  });

  it('sees untracked and ignored files when Git is configured to hide untracked files (#321)', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'webarchi-checkout-'));
    try {
      const run = (args, hidden = true) =>
        execFileSync('git', args, {
          cwd: scratch,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            PATH: process.env.PATH,
            HOME: scratch,
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_COUNT: '3',
            GIT_CONFIG_KEY_0: 'status.showUntrackedFiles',
            GIT_CONFIG_VALUE_0: hidden ? 'no' : 'normal',
            GIT_CONFIG_KEY_1: 'user.name',
            GIT_CONFIG_VALUE_1: 'test',
            GIT_CONFIG_KEY_2: 'user.email',
            GIT_CONFIG_VALUE_2: 'test@example.org',
          },
        }).trimEnd();
      run(['init', '--quiet']);
      writeFileSync(join(scratch, '.gitignore'), '.env.local\n');
      run(['add', '.gitignore']);
      run(['commit', '--quiet', '--no-gpg-sign', '--message', 'start']);
      expect(checkoutProblem({ allowUnmerged: true, run, dockerignore: '' })).toBeNull();
      // An ignored file that no .dockerignore pattern leaves out.
      writeFileSync(join(scratch, '.env.local'), 'X=1\n');
      expect(run(['status', '--porcelain', '--ignored'])).toBe('');
      expect(checkoutProblem({ allowUnmerged: true, run, dockerignore: '' })).toMatch(
        /1 path that Git ignores .*\.env\.local/,
      );
      // An untracked file.
      rmSync(join(scratch, '.env.local'));
      writeFileSync(join(scratch, 'new.txt'), 'x\n');
      expect(run(['status', '--porcelain', '--ignored'])).toBe('');
      expect(checkoutProblem({ allowUnmerged: true, run, dockerignore: '' })).toMatch(
        /1 change that is not committed/,
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it("refuses an ignored file that an image's build would take, flag or not (#321)", () => {
    const ignored = [
      '!! .cache/',
      '!! node_modules/',
      '!! apps/web/node_modules/',
      '!! apps/web/dist/',
      '!! packages/core/tsconfig.tsbuildinfo',
    ];
    for (const allowUnmerged of [false, true]) {
      // What a checkout normally holds beside its files: left out of every build.
      expect(
        checkoutProblem({ allowUnmerged, run: git({ changes: ignored.join('\n') }) }),
      ).toBeNull();
      // Under the root's patterns alone, the web's build would read this file.
      const problem = checkoutProblem({
        allowUnmerged,
        run: git({ changes: [...ignored, '!! apps/web/.env.local'].join('\n') }),
        dockerignore: '**/node_modules\n**/dist\n**/*.tsbuildinfo\n.cache\n.env\n.env.*\n',
      });
      expect(problem).toMatch(/1 path that Git ignores .*apps\/web\/\.env\.local/);
      expect(problem).toContain('Nothing has been changed');
      // A file that only an exclude file of the machine ignores, which .dockerignore cannot know.
      expect(
        checkoutProblem({
          allowUnmerged,
          run: git({ changes: '!! apps/web/src/notes.txt\n!! "apps/web/a b.txt"' }),
        }),
      ).toMatch(/2 paths that Git ignores/);
    }
    // A change that is not committed is still named first.
    expect(
      checkoutProblem({
        allowUnmerged: true,
        run: git({ changes: '?? a.txt\n!! apps/web/.env.local' }),
        dockerignore: '',
      }),
    ).toMatch(/1 change that is not committed/);
  });

  it('refuses to read a .dockerignore with an exception', () => {
    expect(() => dockerignorePatterns('**/dist\n!apps/web/dist\n')).toThrow('exception');
  });

  it('refuses a commit that is not on origin/main, unless a test run asks', () => {
    expect(checkoutProblem({ allowUnmerged: false, run: git({ onMain: false }) })).toContain(
      ALLOW_UNMERGED_FLAG,
    );
    expect(checkoutProblem({ allowUnmerged: true, run: git({ onMain: false }) })).toBeNull();
  });
});

describe('the health check', () => {
  const healthy = () => [
    ...LONG_RUNNING_SERVICES.map((service) => ({
      service,
      state: 'running',
      health: 'healthy',
      exitCode: 0,
    })),
    ...ONE_SHOT_SERVICES.map((service) => ({ service, state: 'exited', exitCode: 0 })),
  ];
  const replace = (service, change) =>
    healthy().map((container) =>
      container.service === service ? { ...container, ...change } : container,
    );

  it('passes a stack whose services all run healthy and whose one-shot services exited 0', () => {
    const result = checkContainers(healthy());
    expect(result.ok).toBe(true);
    expect(result.lines.every((line) => line.startsWith('OK'))).toBe(true);
  });

  it.each([
    ['a restarting app-api', 'app-api', { state: 'restarting' }],
    ['an unhealthy web', 'web', { health: 'unhealthy' }],
    ['a HealthyData still starting', 'healthydata-api', { health: 'starting' }],
    ['a stopped PostgreSQL', 'healthydata-postgres', { state: 'exited', exitCode: 0 }],
    ['a failed installation', 'semantic-install', { exitCode: 1 }],
    ['a schema service that still runs', 'healthydata-schema', { state: 'running' }],
  ])('fails %s', (_what, service, change) => {
    const result = checkContainers(replace(service, change));
    expect(result.ok).toBe(false);
    expect(result.lines.find((line) => line.includes(`${service}:`))).toMatch(/^FAIL/);
  });

  it('fails a stack without a container of a service, and one without any', () => {
    expect(checkContainers(healthy().filter((c) => c.service !== 'web')).ok).toBe(false);
    expect(checkContainers([]).ok).toBe(false);
  });

  const page = { status: 200, headers: { 'content-type': 'text/html' } };
  const health = (body, status = 200) => ({ status, body: JSON.stringify(body) });
  const ok = {
    status: 'ok',
    service: 'webarchi-app-api',
    revision: 'abc1234',
    dependencies: { healthyData: { status: 'up' }, metamodel: { status: 'loaded' } },
  };

  it("passes the web's page and the app-api's ok through it, with the revision an update built", () => {
    const result = checkWebAnswers({ page, health: health(ok), expectedRevision: 'abc1234' });
    expect(result.ok).toBe(true);
    expect(result.lines.join('\n')).toContain('metamodel loaded');
  });

  it('fails when the web does not answer, or answers no page', () => {
    expect(checkWebAnswers({ page: new Error('ECONNREFUSED'), health: health(ok) }).ok).toBe(false);
    expect(
      checkWebAnswers({ page: { status: 200, headers: {} }, health: health(ok) }).lines[0],
    ).toMatch(/^FAIL .* not HTML/);
  });

  it('fails when the app-api does not answer through the web', () => {
    expect(checkWebAnswers({ page, health: health({ message: 'Bad Gateway' }, 502) }).ok).toBe(
      false,
    );
    expect(checkWebAnswers({ page, health: { status: 502, body: '<html>' } }).ok).toBe(false);
    expect(checkWebAnswers({ page, health: new Error('socket hang up') }).ok).toBe(false);
  });

  it('fails a degraded app-api, and one that runs another revision than the update built', () => {
    const degraded = {
      ...ok,
      status: 'degraded',
      dependencies: { ...ok.dependencies, metamodel: { status: 'failed', code: 'X' } },
    };
    expect(checkWebAnswers({ page, health: health(degraded) }).ok).toBe(false);
    const other = checkWebAnswers({ page, health: health(ok), expectedRevision: 'def5678' });
    expect(other.ok).toBe(false);
    expect(other.lines.at(-1)).toContain('but the update built def5678');
  });
});

describe('the backup', () => {
  it('is named by its UTC time, which sorts', () => {
    expect(backupName(new Date('2026-11-15T09:05:03.123Z'))).toBe(
      'webarchi-production-onedb-20261115T090503Z.dump',
    );
  });

  it('goes to .cache/production-backups unless the variable names another folder', () => {
    expect(backupDirectory({ cacheDir: '/c', env: {} })).toBe(join('/c', 'production-backups'));
    expect(backupDirectory({ cacheDir: '/c', env: {} })).toBe(defaultBackupDirectory('/c'));
    expect(backupDirectory({ cacheDir: '/c', env: { [BACKUP_DIR_VARIABLE]: ' /b ' } })).toBe('/b');
  });

  it('counts the tables whose rows pg_restore --verbose read', () => {
    const stderr = [
      'pg_restore: creating TABLE "public.triples"',
      'pg_restore: processing data for table "public.triples"',
      'pg_restore: processing data for table "public.dataTypes"',
      'pg_restore: creating INDEX "public.triples_subject"',
    ].join('\n');
    expect(restoredTables(stderr)).toHaveLength(2);
  });
});

// A stand-in for `docker` on the PATH: `exec … pg_dump` writes a dump of DUMP_BYTES bytes (or
// fails), and `exec -i … pg_restore` reads it from standard input, to its end or, with
// RESTORE_EARLY, only its first bytes, and reports the rows of one table on stderr as
// `pg_restore --verbose` does.
describe.runIf(process.platform === 'linux')('writeBackup with a stand-in for docker', () => {
  let dir;
  let bin;
  let path;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-backup-'));
    bin = mkdtempSync(join(tmpdir(), 'webarchi-backup-bin-'));
    path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
  });
  afterEach(() => {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });
  const docker = ({ dump = 0, bytes = 0, rows = true, early = false } = {}) => {
    writeFileSync(
      join(bin, 'docker'),
      [
        '#!/bin/sh',
        'case "$*" in',
        `  *pg_dump*) printf 'PGDMP-test-dump'; head -c ${bytes} /dev/zero; exit ${dump} ;;`,
        early
          ? "  *pg_restore*) head -c 5 > /dev/null; echo 'pg_restore: error: did not find magic string in file header' >&2; exit 1 ;;"
          : `  *pg_restore*) [ "$(head -c 15)" = PGDMP-test-dump ] || exit 3; [ "$(wc -c)" = ${bytes} ] || exit 4; ${rows ? 'echo \'pg_restore: processing data for table "public.triples"\' >&2' : 'true'} ;;`,
        '  *) exit 9 ;;',
        'esac',
      ].join('\n'),
    );
    chmodSync(join(bin, 'docker'), 0o755);
  };
  const date = new Date('2026-11-15T09:05:03Z');
  const revisions = { healthyDataRevision: 'h1', webarchiRevision: 'w1' };

  it('writes the dump, mode 0600, with its description, once pg_restore reads it back', async () => {
    docker();
    const written = await writeBackup({ container: 'pg', dir: join(dir, 'b'), date, ...revisions });
    expect(written.path).toBe(join(dir, 'b', 'webarchi-production-onedb-20261115T090503Z.dump'));
    expect(readFileSync(written.path, 'utf8')).toBe('PGDMP-test-dump');
    expect(statSync(written.path).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, 'b')).mode & 0o777).toBe(0o700);
    const description = JSON.parse(readFileSync(`${written.path}.json`, 'utf8'));
    expect(description).toMatchObject({
      file: 'webarchi-production-onedb-20261115T090503Z.dump',
      createdAt: '2026-11-15T09:05:03.000Z',
      bytes: 15,
      tables: 1,
      sha256: createHash('sha256').update('PGDMP-test-dump').digest('hex'),
      ...revisions,
    });
    await expect(
      writeBackup({ container: 'pg', dir: join(dir, 'b'), date, ...revisions }),
    ).rejects.toThrow('exists already');
  });

  it('reads a dump of many megabytes back to its end through the pipe', async () => {
    const bytes = 24 * 1024 * 1024;
    docker({ bytes });
    const written = await writeBackup({ container: 'pg', dir, date, ...revisions });
    expect(written.bytes).toBe(15 + bytes);
  });

  it('leaves nothing behind when pg_dump fails', async () => {
    docker({ dump: 1 });
    await expect(writeBackup({ container: 'pg', dir, date, ...revisions })).rejects.toThrow(
      'pg_dump failed with exit code 1',
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it('leaves nothing behind when pg_restore reads no rows', async () => {
    docker({ rows: false });
    await expect(writeBackup({ container: 'pg', dir, date, ...revisions })).rejects.toThrow(
      "pg_restore does not read the dump back (exit code 0, 0 tables' rows read)",
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it("reports pg_restore's error when it stops early on a large dump, and leaves nothing behind", async () => {
    docker({ bytes: 8 * 1024 * 1024, early: true });
    await expect(writeBackup({ container: 'pg', dir, date, ...revisions })).rejects.toThrow(
      /exit code 1.*did not find magic string/,
    );
    expect(existsSync(join(dir, backupName(date)))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('leaves neither file when the description cannot be named, the dump already named', async () => {
    docker();
    // A folder where the description goes: the last rename fails, after the dump's.
    mkdirSync(join(dir, `${backupName(date)}.json`));
    await expect(writeBackup({ container: 'pg', dir, date, ...revisions })).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([`${backupName(date)}.json`]);
  });

  it('refuses a second backup of the same second, leaving the first one alone', async () => {
    docker({ bytes: 8 * 1024 * 1024 });
    const results = await Promise.allSettled([
      writeBackup({ container: 'pg', dir, date, ...revisions }),
      writeBackup({ container: 'pg', dir, date, ...revisions }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')?.reason.message).toMatch(
      /another backup of the same second runs/,
    );
    const name = backupName(date);
    expect(readdirSync(dir).sort()).toEqual([name, `${name}.json`]);
    expect(statSync(join(dir, name)).size).toBe(15 + 8 * 1024 * 1024);
  });

  it('throws, without a crash or a partial file, when docker cannot start', async () => {
    process.env.PATH = bin;
    await expect(writeBackup({ container: 'pg', dir, date, ...revisions })).rejects.toThrow(
      /ENOENT/,
    );
    expect(readdirSync(dir)).toEqual([]);
  });
});
