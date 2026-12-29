// scripts/stack.mjs run as a command, with a temporary folder for the scripts' files
// (WEBARCHI_CACHE_DIR) and a stand-in for `docker` on the PATH: what each action does with the
// generated secrets of a stack (issue #321), which no test of the script's text can hold. The
// stand-in answers `docker volume inspect` from a list, notes every call, the secrets it was
// handed, and the limits of the containers (#319), and fails every `compose up`, so that a start ends
// where its CA would start; with a root
// certificate to serve, the CA alone starts (and `docker ps` names its container), so that a start
// ends after the check of its pin; with the switch `starts` as well, the start of the whole stack
// succeeds too, so that a start ends after it, at the export of the scripts' certificate, which
// the stand-in cannot hand out (issue #370). `docker run` of a volume that is there hands out the
// root that the switch `volume-root.pem` holds, as a CA's volume does while the CA does not run, or
// fails as `cat` does without it (issue #374). The switch `installer` holds the installer's
// container as `<id> <StartedAt> <environment>`: `docker ps --all` names its ID, as Docker lists an
// exited container only with `--all`, and `docker inspect` answers with the rest, or fails with
// the switch `inspect-fails`. Every start of the whole stack notes the profile it was handed in
// `installs`, runs the shell script `nested-down` when that is there (another command of the
// stack, such as a `down` while the update runs, its output in `nested-out`), then replaces
// `installer` with `installer-started` when that is there (the installer started in this start),
// makes `inspect-fails` from `inspect-fails-after`, and is killed with the signal that `interrupt`
// names (`TERM`, `INT`), as an update that is interrupted; `compose down` removes the installer's
// container (issue #401), after the shell script `in-down` when that is there (a removal that hangs,
// waits, or fails, as the script does), and notes in `order` that it removed the stack (issue #369).
// The switch `app-api` has `docker ps` name a container of the app-api, whose environment holds what
// the switch `admin-reset` holds for the break-glass, and which `docker restart` restarts with the
// switch `restarts` only (issue #296). As Compose does for every command, it refuses a `compose` call
// while a variable that the compose file it is given requires (written `${NAME:?...}`) is unset or
// empty; Compose itself is never run here.
//
// No test here may reach a real Docker: the stand-in is first on the PATH and is asked before
// anything runs, and DOCKER_HOST names a socket that does not exist.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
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
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_CONTAINER_LIMITS } from './container-limits.mjs';
import { COPIES_DIR, HEALTHYDATA_COPIES } from './healthydata-copies.mjs';
import { postgresDataVolume } from './healthydata-database.mjs';
import { CACHE_DIR_VARIABLE, REPO_ROOT, cacheDirectory } from './healthydata.mjs';
import { caDataVolume } from './pki.mjs';
import { UNUSED_SECRET_PLACEHOLDER } from './secret-file.mjs';
import { STACK_LOCK_NAME } from './stack-lock.mjs';

const STAND_IN = `#!/bin/sh
# A stand-in for docker (scripts/lib/stack-command.test.mjs).
dir=$(dirname "$0")
if [ "$1" = --version ]; then
  echo "stand-in docker"
  exit 0
fi
printf '%s\\n' "$*" >> "$dir/calls"
if [ "$1 $2" = "volume inspect" ]; then
  if grep -qxF "$3" "$dir/volumes" 2>/dev/null; then
    exit 0
  fi
  echo "Error response from daemon: get $3: no such volume" >&2
  exit 1
fi
if [ "$1" = run ]; then
  for argument in "$@"; do
    case "$argument" in
      *:/ca:ro)
        if ! grep -qxF "\${argument%:/ca:ro}" "$dir/volumes" 2>/dev/null; then
          echo "stand-in docker: run would create the volume \${argument%:/ca:ro}" >&2
          exit 98
        fi
        ;;
    esac
  done
  if [ -f "$dir/volume-root.pem" ]; then
    cat "$dir/volume-root.pem"
    exit 0
  fi
  echo "cat: can't open '/ca/certs/root_ca.crt': No such file or directory" >&2
  exit 1
fi
if [ "$1" = ps ]; then
  for argument in "$@"; do
    if [ "$argument" = label=com.docker.compose.service=ca ] && [ -f "$dir/root.pem" ]; then
      echo stand-in-ca
    fi
    if [ "$argument" = label=com.docker.compose.service=app-api ] && [ -f "$dir/app-api" ]; then
      echo stand-in-app-api
    fi
    if [ "$argument" = label=com.docker.compose.service=semantic-install ] && [ -f "$dir/installer" ] && printf '%s\n' "$@" | grep -qxF -- --all; then
      cut -d' ' -f1 "$dir/installer"
    fi
  done
  exit 0
fi
if [ "$1" = inspect ] && [ -f "$dir/installer" ]; then
  if [ -f "$dir/inspect-fails" ]; then
    echo "Cannot connect to the Docker daemon" >&2
    exit 1
  fi
  cut -d' ' -f2- "$dir/installer"
  exit 0
fi
if [ "$1 $2" = "exec stand-in-app-api" ]; then
  cat "$dir/admin-reset" 2>/dev/null || echo
  exit 0
fi
if [ "$1" = restart ] && [ -f "$dir/restarts" ]; then
  exit 0
fi
if [ "$1" = compose ]; then
  file=
  previous=
  for argument in "$@"; do
    if [ "$previous" = --file ]; then
      file=$argument
    fi
    previous=$argument
  done
  if [ ! -f "$file" ]; then
    echo "stand-in docker: no compose file" >&2
    exit 96
  fi
  for name in $(grep -oE '[$][{][A-Za-z_][A-Za-z0-9_]*:?[?]' "$file" | tr -d '\${:?' | sort -u); do
    eval "value=\\\${$name-}"
    if [ -z "$value" ]; then
      echo "required variable $name is missing a value" >&2
      exit 15
    fi
  done
  {
    echo "WEBARCHI_CA_PROVISIONER_PASSWORD=\${WEBARCHI_CA_PROVISIONER_PASSWORD-<unset>}"
    echo "WEBARCHI_POSTGRES_PASSWORD=\${WEBARCHI_POSTGRES_PASSWORD-<unset>}"
    echo "WEBARCHI_SESSION_KEY=\${WEBARCHI_SESSION_KEY-<unset>}"
    echo "WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD=\${WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD-<unset>}"
  } > "$dir/handed"
  env | grep -E '^WEBARCHI_(LOG_MAX|MAX_PROCESSES|MEMORY|HEAP)' > "$dir/limits"
  last=
  for argument in "$@"; do
    last=$argument
  done
  for argument in "$@"; do
    if [ "$argument" = up ]; then
      if [ "$last" = ca ] && [ -f "$dir/root.pem" ]; then
        exit 0
      fi
      if [ "$last" != ca ]; then
        echo "\${WEBARCHI_INSTALL_PROFILE-<unset>}" >> "$dir/installs"
        if [ -f "$dir/nested-down" ]; then
          sh "$dir/nested-down" > "$dir/nested-out" 2>&1
        fi
        if [ -f "$dir/installer-started" ]; then
          mv "$dir/installer-started" "$dir/installer"
        fi
        if [ -f "$dir/inspect-fails-after" ]; then
          touch "$dir/inspect-fails"
        fi
        if [ -f "$dir/interrupt" ]; then
          kill -s "$(cat "$dir/interrupt")" "$PPID"
          exit 1
        fi
      fi
      if [ "$last" != ca ] && [ -f "$dir/starts" ]; then
        exit 0
      fi
      echo "stand-in docker: no start" >&2
      exit 1
    fi
    if [ "$argument" = down ]; then
      if [ -f "$dir/in-down" ]; then
        sh "$dir/in-down" || exit 1
      fi
      rm -f "$dir/installer"
      echo removed >> "$dir/order"
      exit 0
    fi
    if [ "$argument" = exec ] && [ -f "$dir/root.pem" ]; then
      cat "$dir/root.pem"
      exit 0
    fi
  done
  exit 0
fi
exit 97
`;

/**
 * git as it is, but for a checkout that a test calls clean: production and the demo are built from
 * a clean checkout only, which the one that the tests run in is not while someone works on it.
 */
const GIT = `#!/bin/sh
dir=$(dirname "$0")
if [ "$1" = status ] && [ -f "$dir/clean-checkout" ]; then
  exit 0
fi
PATH=\${PATH#*:} exec git "$@"
`;

// The test root of scripts/lib/pki.test.mjs (EC P-256, valid until 2126), and its fingerprint.
const ROOT_PEM = `-----BEGIN CERTIFICATE-----
MIIB1jCCAX2gAwIBAgIUdCnT/B4mMVdV1/rHoC32iZiaoG0wCgYIKoZIzj0EAwIw
ODEWMBQGA1UECgwNV2ViQXJjaGkgdGVzdDEeMBwGA1UEAwwVV2ViQXJjaGkgdGVz
dCByb290IENBMCAXDTI2MTAxOTA4MzIzMFoYDzIxMjYwOTI1MDgzMjMwWjA4MRYw
FAYDVQQKDA1XZWJBcmNoaSB0ZXN0MR4wHAYDVQQDDBVXZWJBcmNoaSB0ZXN0IHJv
b3QgQ0EwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAARHfAQpOfghIvQRNzEsdFUT
dP1XrGURNyz7S+O03o9UJsMQnn0BDYUYmP9RtELJHp4bz9vZC3xopKeKVJdVbRJ0
o2MwYTAdBgNVHQ4EFgQUP3MSO7+LBGBWkzDRL0r2FnmjlQ0wHwYDVR0jBBgwFoAU
P3MSO7+LBGBWkzDRL0r2FnmjlQ0wDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8E
BAMCAQYwCgYIKoZIzj0EAwIDRwAwRAIgDo1FDMTiBDoDobcpFgmEbmASXZfbloMi
7zDN43Mh+64CIADwkVEaA5e0LVdGff4YMRTbAfqDzxHAlJ4VTZBz8ZhF
-----END CERTIFICATE-----
`;
const ROOT_FINGERPRINT = '4c8d10db758f8a99a1ca4ccfc8967fff3c1009c3cb7eee51205f2d2f57548271';

const GENERATED = ['ca-password', 'postgres-password', 'session-key', 'admin-password'];
const VARIABLES = {
  'ca-password': 'WEBARCHI_CA_PROVISIONER_PASSWORD',
  'postgres-password': 'WEBARCHI_POSTGRES_PASSWORD',
  'session-key': 'WEBARCHI_SESSION_KEY',
  'admin-password': 'WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD',
};

describe('the cache folder of the scripts', () => {
  it('is .cache/ of the checkout, or the absolute folder that WEBARCHI_CACHE_DIR names', () => {
    expect(CACHE_DIR_VARIABLE).toBe('WEBARCHI_CACHE_DIR');
    expect(cacheDirectory({}, '/repo')).toBe(join('/repo', '.cache'));
    expect(cacheDirectory({ WEBARCHI_CACHE_DIR: '' }, '/repo')).toBe(join('/repo', '.cache'));
    const named = join(tmpdir(), 'elsewhere');
    expect(cacheDirectory({ WEBARCHI_CACHE_DIR: named }, '/repo')).toBe(named);
    expect(() => cacheDirectory({ WEBARCHI_CACHE_DIR: 'relative/folder' }, '/repo')).toThrow(
      /must be an absolute path/,
    );
  });
});

describe.runIf(process.platform === 'linux')(
  'scripts/stack.mjs and the generated secrets of a stack (#321)',
  // Each case starts Node, and a start clones the stand-in HealthyData: slow on a loaded machine.
  { timeout: 60_000 },
  () => {
    let bin;
    let healthyData;
    let cache;
    let safe = false;

    const environment = (extra = {}) => ({
      PATH: `${bin}:${process.env.PATH}`,
      HOME: process.env.HOME,
      // The second line behind the stand-in: no daemon answers here.
      DOCKER_HOST: 'unix:///nonexistent/webarchi-stack-command-test.sock',
      WEBARCHI_CACHE_DIR: cache,
      HEALTHYDATA_REPO_URL: healthyData,
      ...extra,
    });

    /** Runs git in a stand-in HealthyData. */
    const gitIn = (folder, ...args) =>
      execFileSync(
        'git',
        [
          '-c',
          'init.defaultBranch=main',
          '-c',
          'user.name=test',
          '-c',
          'user.email=test@example.org',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { cwd: folder, stdio: 'pipe' },
      );

    beforeAll(() => {
      bin = mkdtempSync(join(tmpdir(), 'webarchi-stack-bin-'));
      writeFileSync(join(bin, 'docker'), STAND_IN);
      chmodSync(join(bin, 'docker'), 0o755);
      writeFileSync(join(bin, 'git'), GIT);
      chmodSync(join(bin, 'git'), 0o755);
      // A HealthyData to clone: what the sync and the start read of it, and nothing else.
      healthyData = mkdtempSync(join(tmpdir(), 'webarchi-stack-healthydata-'));
      mkdirSync(join(healthyData, 'sql'));
      writeFileSync(join(healthyData, 'sql', 'OneDB Owner Role.sql'), '-- stand-in\n');
      writeFileSync(join(healthyData, 'sql', 'OneDB API Role.sql'), '-- stand-in\n');
      // The shell scripts that the stacks hold copies of, as the copies are (#320).
      for (const [name, source] of Object.entries(HEALTHYDATA_COPIES)) {
        mkdirSync(dirname(join(healthyData, source)), { recursive: true });
        writeFileSync(join(healthyData, source), readFileSync(join(REPO_ROOT, COPIES_DIR, name)));
      }
      const git = (...args) => gitIn(healthyData, ...args);
      git('init', '--quiet');
      git('add', '.');
      git('commit', '--quiet', '--message', 'stand-in');
      cache = bin;
      safe =
        execFileSync('docker', ['--version'], { env: environment(), encoding: 'utf8' }).trim() ===
        'stand-in docker';
    });
    afterAll(() => {
      rmSync(bin, { recursive: true, force: true });
      rmSync(healthyData, { recursive: true, force: true });
    });
    beforeEach(() => {
      cache = mkdtempSync(join(tmpdir(), 'webarchi-stack-cache-'));
      for (const name of [
        'calls',
        'handed',
        'limits',
        'clean-checkout',
        'volumes',
        'root.pem',
        'volume-root.pem',
        'starts',
        'installer',
        'installer-started',
        'inspect-fails',
        'inspect-fails-after',
        'interrupt',
        'installs',
        'nested-down',
        'nested-out',
        'in-down',
        'order',
        'app-api',
        'admin-reset',
        'restarts',
      ]) {
        rmSync(join(bin, name), { force: true });
      }
    });
    afterEach(() => {
      rmSync(cache, { recursive: true, force: true });
    });

    /** Runs the script; `lock: false` leaves STACK_LOCK_DIR out, as on the host of a hosted stack. */
    const stack = (args, { lock = true, env = {} } = {}) => {
      if (!safe) {
        throw new Error('The stand-in for docker is not the docker on the PATH: nothing was run');
      }
      return spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/stack.mjs'), ...args], {
        encoding: 'utf8',
        env: environment({ ...(lock ? { STACK_LOCK_DIR: 'none' } : {}), ...env }),
        timeout: 60_000,
      });
    };
    const calls = () =>
      existsSync(join(bin, 'calls'))
        ? readFileSync(join(bin, 'calls'), 'utf8').trim().split('\n')
        : [];
    const composeCalls = () => calls().filter((call) => call.startsWith('compose '));
    const handed = () =>
      Object.fromEntries(
        readFileSync(join(bin, 'handed'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
      );
    /**
     * The Docker volumes that the stand-in says are there; with them, the install variant that a
     * preview keeps once it has started (#370). A first start, without volumes, has no kept file.
     */
    const volumes = (stackName, { kept = true } = {}) => {
      writeFileSync(
        join(bin, 'volumes'),
        `${caDataVolume(stackName)}\n${postgresDataVolume(stackName)}\n`,
      );
      if (stackName === 'preview' && kept) {
        writeFileSync(join(cache, 'preview-install-profile'), 'empty\n');
      }
    };
    const file = (stackName, name) => join(cache, `${stackName}-${name}`);
    /** The generated files of a stack, each with a value of its own, but the `lost` ones. */
    const generatedFiles = (stackName, { lost = [] } = {}) => {
      for (const name of [...GENERATED, 'ca-fingerprint']) {
        if (!lost.includes(name)) {
          writeFileSync(
            file(stackName, name),
            name === 'ca-fingerprint' ? `${'ab'.repeat(32)}\n` : `kept-${name}\n`,
            { mode: 0o600 },
          );
        }
      }
    };
    /** What a start of the preview needs of the user: the settings and the credentials. */
    const previewFiles = () => {
      writeFileSync(join(cache, 'preview-settings'), 'WEB_NAME=preview.example.org\n');
      writeFileSync(
        join(cache, 'preview-dns-credentials'),
        'DESEC_TOKEN=stand-in\nACME_EMAIL=admin@example.org\n',
        { mode: 0o600 },
      );
      writeFileSync(join(cache, 'preview-mail-credentials'), 'ADMIN_EMAIL=admin@example.org\n', {
        mode: 0o600,
      });
    };
    const generatedThere = (stackName) =>
      readdirSync(cache).filter((name) =>
        [...GENERATED, 'ca-fingerprint'].some((secret) => name === `${stackName}-${secret}`),
      );

    it('runs with the stand-in for docker and the temporary folder, and says so', () => {
      expect(safe).toBe(true);
      const result = stack(['preview', 'stop']);
      expect(result.status).toBe(0);
      expect(result.stderr).toContain(`${cache} (WEBARCHI_CACHE_DIR)`);
    });

    describe('clear-limits (issue #296)', () => {
      const STACK_NAMES = ['preview', 'test', 'production', 'demo'];

      it('restarts the container of the app-api and nothing else, without the lock or a file of the stack', () => {
        writeFileSync(join(bin, 'app-api'), '');
        for (const stackName of STACK_NAMES) {
          volumes(stackName);
          rmSync(join(bin, 'calls'), { force: true });
          // The stand-in restarts nothing, so that the wait for a real app-api never begins.
          const result = stack([stackName, 'clear-limits'], { lock: false });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(`${stackName}: docker restart failed`);
          const [asked, ...then] = calls().filter((call) => !call.startsWith('ps '));
          expect(asked).toMatch(
            /^exec stand-in-app-api node -e .* WEBARCHI_BOOTSTRAP_ADMIN_RESET$/,
          );
          expect(then).toEqual(['restart stand-in-app-api']);
          expect(calls()[0]).toContain(
            `label=com.docker.compose.project=webarchi-${stackName === 'test' ? 'smoke' : stackName}`,
          );
          expect(generatedThere(stackName)).toEqual([]);
        }
      });

      it('restarts nothing while the break-glass is on in the container', () => {
        writeFileSync(join(bin, 'app-api'), '');
        writeFileSync(join(bin, 'admin-reset'), 'true\n');
        for (const [stackName, update] of [
          ['preview', 'pnpm stack:session pnpm stack:preview:update'],
          ['test', 'pnpm stack:session pnpm stack:test:up'],
          ['production', 'pnpm stack:prod:update'],
          ['demo', 'pnpm stack:demo:update'],
        ]) {
          rmSync(join(bin, 'calls'), { force: true });
          const result = stack([stackName, 'clear-limits'], { lock: false });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(`Run ${update} without the variable`);
          expect(calls().filter((call) => call.startsWith('restart '))).toEqual([]);
        }
      });

      // The preview and the smoke stack are asked at an address that a real one may answer at, so
      // the wait for them is not run here; the smoke suite runs that of the smoke stack.
      it.each(['production', 'demo'])(
        "waits for the app-api of the hosted stack %s through its web, for which it needs the CA's root",
        (stackName) => {
          writeFileSync(join(bin, 'app-api'), '');
          writeFileSync(join(bin, 'restarts'), '');
          const result = stack([stackName, 'clear-limits'], { lock: false });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(
            "whether it serves again could not be checked: the CA's root was not exported",
          );
          expect(calls().at(-1)).toBe('restart stand-in-app-api');
        },
      );

      it('changes nothing of a stack whose app-api does not run', () => {
        for (const stackName of STACK_NAMES) {
          rmSync(join(bin, 'calls'), { force: true });
          const result = stack([stackName, 'clear-limits'], { lock: false });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain('the app-api does not run');
          expect(calls().filter((call) => !call.startsWith('ps '))).toEqual([]);
        }
      });
    });

    describe('the stack lock (issue #369)', () => {
      /** Runs the sync of Trilibre's clone by itself. */
      const sync = (env) =>
        spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/healthydata-sync.mjs')], {
          encoding: 'utf8',
          env: environment(env),
          timeout: 60_000,
        });
      const synced = () => existsSync(join(cache, 'healthydata'));
      it.each([
        ['preview', 'up'],
        ['preview', 'update'],
        ['preview', 'reset', '--confirm'],
        ['preview', 'down'],
        ['preview', 'destroy', '--confirm'],
        ['test', 'up'],
        ['test', 'down'],
        ['production', 'up'],
        ['production', 'update'],
        ['demo', 'up'],
        ['demo', 'update'],
        ['demo', 'reset'],
      ])('%s %s stops outside a session, before anything changes', (...args) => {
        const result = stack(args, { env: { STACK_LOCK_DIR: cache } });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Run it as: pnpm stack:session <command>');
        expect(calls()).toEqual([]);
        expect(synced()).toBe(false);
      });

      it.each([
        ['preview', 'down'],
        ['preview', 'destroy', '--confirm'],
        ['test', 'down'],
      ])('%s %s stops where no folder is set, and names the variable', (...args) => {
        const result = stack(args, { lock: false });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('STACK_LOCK_DIR is not set');
        expect(calls()).toEqual([]);
      });

      it('stop needs no session', () => {
        const result = stack(['preview', 'stop'], { env: { STACK_LOCK_DIR: cache } });
        expect(result.status, result.stderr).toBe(0);
        expect(composeCalls()).toHaveLength(1);
      });

      it('the sync by itself stops outside a session, and runs on a host without the lock', () => {
        const refused = sync({ STACK_LOCK_DIR: cache });
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('Run it as: pnpm stack:session <command>');
        expect(synced()).toBe(false);
        const hosted = sync({});
        expect(hosted.status, hosted.stderr).toBe(0);
        expect(synced()).toBe(true);
      });

      describe('an interrupted session', () => {
        // The shell commands below name no path: `stack` runs scripts/stack.mjs, and the others are
        // in the environment (LOCK, ORDER, and GO, for which a script of the stand-in waits).
        const LOCK = join(REPO_ROOT, 'scripts/stack-lock.sh');
        /** The command line of a session: by the script itself, or as it is used, by pnpm. */
        const session = (commands) => ['bash', LOCK, 'bash', '-c', commands];
        const byPnpm = (commands) => ['pnpm', 'stack:session', 'bash', '-c', commands];
        /** The command says itself that it runs, as a signal can miss one that bash still starts. */
        const RUNNING = 'sh -c "echo ready; exec sleep 60"';
        const TRAP = 'trap "stack test down" EXIT';
        const WAIT_FOR_GO = 'until [ -e "$GO" ]; do sleep 0.05; done';
        /** What happened, in its order: the removals that succeeded, and what a test adds. */
        const order = () =>
          existsSync(join(bin, 'order')) ? readFileSync(join(bin, 'order'), 'utf8') : '';
        /** The removals of the smoke stack that began, whatever became of them. */
        const removals = () =>
          composeCalls().filter((call) => /webarchi-smoke .* down --volumes/.test(call)).length;
        const go = () => writeFileSync(join(cache, 'go'), '');

        beforeEach(() => {
          expect(safe).toBe(true);
          writeFileSync(join(cache, STACK_LOCK_NAME), '');
          // Both starts of `test up` succeed, and it stops after them.
          writeFileSync(join(bin, 'root.pem'), ROOT_PEM);
          writeFileSync(join(bin, 'starts'), '');
          writeFileSync(
            join(bin, 'stack'),
            `#!/bin/sh\nexec '${process.execPath}' '${join(REPO_ROOT, 'scripts/stack.mjs')}' "$@"\n`,
            { mode: 0o755 },
          );
        });
        afterEach(() => {
          // What a failed test leaves running: only its own processes name its folder.
          for (const id of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
            try {
              if (readFileSync(`/proc/${id}/environ`, 'utf8').includes(cache)) {
                process.kill(Number(id), 'SIGKILL');
              }
            } catch {
              // It has ended, or is another user's.
            }
          }
        });

        /** Starts a command in a process group of its own, without waiting for it. */
        const start = ([command, ...args]) => {
          const child = spawn(command, args, {
            cwd: REPO_ROOT,
            env: environment({
              STACK_LOCK_DIR: cache,
              TMPDIR: cache,
              LOCK,
              ORDER: join(bin, 'order'),
              GO: join(cache, 'go'),
            }),
            detached: true,
          });
          let output = '';
          child.stdout.on('data', (text) => (output += text));
          child.stderr.on('data', (text) => (output += text));
          return {
            pid: child.pid,
            output: () => output,
            says: (text) => expect.poll(() => output, { timeout: 20_000 }).toContain(text),
            ended: new Promise((resolve) => child.on('close', resolve)),
          };
        };
        /** Starts the session that is the next to get the lock, and waits until it is in line. */
        const nextInLine = async () => {
          const next = start(session('echo next >> "$ORDER"'));
          await next.says('Waiting for the lock');
          return next;
        };
        /**
         * Sends the signal once to every process group of the session, as a tool or a supervisor
         * does that stops a job by its tree. A script of pnpm gets it twice then, as pnpm passes it
         * on as well.
         */
        const interrupt = ({ pid }, signal) => {
          const processes = execFileSync('ps', ['-e', '-o', 'pid=,ppid=,pgid='], {
            encoding: 'utf8',
          })
            .trim()
            .split('\n')
            .map((line) => line.trim().split(/\s+/).map(Number));
          const tree = new Set([pid]);
          for (let size = 0; size < tree.size;) {
            size = tree.size;
            for (const [id, parent] of processes) {
              if (tree.has(parent)) {
                tree.add(id);
              }
            }
          }
          for (const group of new Set(processes.filter(([id]) => tree.has(id)).map((p) => p[2]))) {
            try {
              process.kill(-group, signal);
            } catch {
              // It ended at the signal to another one.
            }
          }
        };

        /** Waits until what happened is this, and nothing else. */
        const happens = (text) => expect.poll(order, { timeout: 20_000 }).toBe(text);

        const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];

        it.each(signals)('by %s removes the smoke stack that it started, once', async (signal) => {
          const held = start(byPnpm(`stack test up; ${RUNNING}`));
          await held.says('\nready\n');
          expect(removals()).toBe(0);
          const next = await nextInLine();
          interrupt(held, signal);
          expect(await next.ended).toBe(0);
          expect(order()).toBe('removed\nnext\n');
          expect(removals()).toBe(1);
        });

        it.each(signals)(
          'by %s removes it whatever becomes of the teardown in its trap',
          async (signal) => {
            const held = start(byPnpm(`${TRAP}; stack test up; ${RUNNING}`));
            await held.says('\nready\n');
            const next = await nextInLine();
            interrupt(held, signal);
            expect(await next.ended).toBe(0);
            // The trap's own removal may be done, cut off, or never begun.
            expect(order()).toMatch(/^(removed\n){1,2}next\n$/);
          },
        );

        it.each(signals)('by %s during its teardown finishes it', async (signal) => {
          writeFileSync(join(bin, 'in-down'), 'rm "$0"; echo "cut off" >> "$ORDER"; sleep 60');
          const held = start(session(`${TRAP}; stack test up; true`));
          await happens('cut off\n');
          const next = await nextInLine();
          interrupt(held, signal);
          expect(await next.ended).toBe(0);
          expect(order()).toBe('cut off\nremoved\nnext\n');
        });

        it('by the closing of its terminal removes it', async () => {
          const inTerminal =
            'bash "$LOCK" bash -c \'stack test up; echo ready >> "$ORDER"; exec sleep 60\'';
          const terminal = start(['script', '--quiet', '--command', inTerminal, '/dev/null']);
          await happens('ready\n');
          const next = await nextInLine();
          process.kill(terminal.pid, 'SIGKILL');
          expect(await next.ended).toBe(0);
          expect(order()).toBe('ready\nremoved\nnext\n');
        });

        it('waits for a start that is slow to stop, and removes what it still started', async () => {
          writeFileSync(
            join(bin, 'nested-down'),
            `trap "" TERM; echo starting >> "$ORDER"; ${WAIT_FOR_GO}; echo started >> "$ORDER"`,
          );
          const held = start(session(`${TRAP}; stack test up; true`));
          await happens('starting\n');
          const next = await nextInLine();
          interrupt(held, 'SIGTERM');
          // The trap is done, but the start is not.
          await happens('starting\nremoved\n');
          go();
          expect(await next.ended).toBe(0);
          expect(order()).toBe('starting\nremoved\nstarted\nremoved\nnext\n');
        });

        it('tries the removal again when further signals cut it off', async () => {
          writeFileSync(
            join(bin, 'in-down'),
            'echo "cut off" >> "$ORDER"; [ "$(wc -l < "$ORDER")" -lt 2 ] || rm "$0"; sleep 60',
          );
          const held = start(session(`stack test up; ${RUNNING}`));
          await held.says('\nready\n');
          const next = await nextInLine();
          interrupt(held, 'SIGTERM');
          await happens('cut off\n');
          interrupt(held, 'SIGTERM');
          await happens('cut off\ncut off\n');
          interrupt(held, 'SIGTERM');
          expect(await next.ended).toBe(0);
          expect(order()).toBe('cut off\ncut off\nremoved\nnext\n');
        });

        it('says how to remove the stack when it cannot, and then frees the lock', async () => {
          writeFileSync(join(bin, 'in-down'), 'echo failed >> "$ORDER"; exit 1');
          const held = start(session(`stack test up; ${RUNNING}`));
          await held.says('\nready\n');
          const next = await nextInLine();
          interrupt(held, 'SIGTERM');
          expect(await held.ended).toBe(143);
          expect(held.output()).toMatch(
            /could not remove the smoke stack\. Run: pnpm stack:session pnpm stack:test:down\n$/,
          );
          expect(await next.ended).toBe(0);
          expect(order()).toBe('failed\nfailed\nfailed\nnext\n');
        });

        it('that is killed while it removes the stack keeps the lock over that removal', async () => {
          writeFileSync(join(bin, 'in-down'), `echo begun >> "$ORDER"; ${WAIT_FOR_GO}`);
          const held = start(session(`stack test up; ${RUNNING}`));
          await held.says('\nready\n');
          const next = await nextInLine();
          interrupt(held, 'SIGTERM');
          await happens('begun\n');
          // The whole process group, as pnpm does at a third signal.
          process.kill(-held.pid, 'SIGKILL');
          await held.ended;
          // Time for the next one to start, which it must not.
          await sleep(500);
          expect(order()).toBe('begun\n');
          go();
          expect(await next.ended).toBe(0);
          expect(order()).toBe('begun\nremoved\nnext\n');
        });

        it('leaves a smoke stack that another session started', async () => {
          // A session that ends by itself leaves the stack to who started it.
          const earlier = start(session(`stack test up; true`));
          expect(await earlier.ended).toBe(0);
          expect(readdirSync(cache).filter((name) => name.includes('smoke-started'))).toEqual([]);
          previewFiles();
          const held = start(session(`stack preview up; ${RUNNING}`));
          await held.says('\nready\n');
          expect(composeCalls().at(-1)).toContain('webarchi-preview');
          interrupt(held, 'SIGTERM');
          expect(await held.ended).toBe(143);
          expect(removals()).toBe(0);
        });
      });
    });

    describe('stop, down and destroy', () => {
      it.each([
        ['stop', ['stop'], 'stop'],
        ['down', ['down'], 'down --remove-orphans'],
        ['destroy --confirm', ['destroy', '--confirm'], 'down --volumes --remove-orphans'],
      ])(
        '%s goes on with every generated file lost, reads none and asks Docker for no volume',
        (_, args, composed) => {
          volumes('preview');
          const result = stack(['preview', ...args]);
          expect(result.stderr).not.toContain('is missing');
          expect(result.status).toBe(0);
          expect(composeCalls()).toHaveLength(1);
          expect(composeCalls()[0]).toMatch(new RegExp(` ${composed}$`));
          expect(calls().filter((call) => call.startsWith('volume '))).toEqual([]);
          // Of the four secrets, PostgreSQL's variable alone has a value, a placeholder.
          expect(handed()).toEqual({
            WEBARCHI_CA_PROVISIONER_PASSWORD: '<unset>',
            WEBARCHI_POSTGRES_PASSWORD: UNUSED_SECRET_PLACEHOLDER,
            WEBARCHI_SESSION_KEY: '<unset>',
            WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD: '<unset>',
          });
          expect(generatedThere('preview')).toEqual([]);
        },
      );

      it.each([['stop'], ['down'], ['destroy', '--confirm']])(
        '%s writes no secret for a stack that is not there, and hands on none that is',
        (...args) => {
          expect(stack(['preview', ...args]).status).toBe(0);
          expect(generatedThere('preview')).toEqual([]);
          generatedFiles('preview');
          expect(stack(['preview', ...args]).status).toBe(0);
          expect(handed().WEBARCHI_SESSION_KEY).toBe('<unset>');
          expect(handed().WEBARCHI_POSTGRES_PASSWORD).toBe(UNUSED_SECRET_PLACEHOLDER);
        },
      );

      it('stops the production stack and the demo with a lost file too', () => {
        for (const stackName of ['production', 'demo']) {
          volumes(stackName);
          const result = stack([stackName, 'stop'], { lock: false });
          expect(result.status, result.stderr).toBe(0);
          expect(composeCalls().at(-1)).toMatch(/ stop$/);
          expect(generatedThere(stackName)).toEqual([]);
        }
      });

      it.each([
        ['preview', 'stop'],
        ['preview', 'down'],
        ['preview', 'destroy', '--confirm'],
        ['production', 'stop'],
        ['demo', 'stop'],
        ['test', 'down'],
      ])(
        '%s %s reads no secret, setting or state: damaged files do not stop it',
        (stackName, ...args) => {
          volumes(stackName);
          // A pin that is empty, and settings, credentials and a sync state that do not parse; of
          // the preview, a kept variant and a note of an update with --profile that do not either,
          // which its `down` and `destroy` read (issue #401).
          writeFileSync(file(stackName, 'ca-fingerprint'), '');
          writeFileSync(file(stackName, 'install-profile'), 'not a profile\n');
          writeFileSync(file(stackName, 'install-profile-pending'), '{');
          for (const name of ['settings', 'dns-credentials', 'mail-credentials']) {
            writeFileSync(file(stackName, name), 'not a line of this file\n');
          }
          writeFileSync(join(cache, 'healthydata.json'), '{');
          for (const name of GENERATED) {
            writeFileSync(file(stackName, name), '', { mode: 0o644 });
          }
          const result = stack([stackName, ...args], {
            lock: stackName === 'preview' || stackName === 'test',
          });
          expect(result.stderr).not.toContain('fingerprint');
          expect(result.stderr).not.toContain('could not be read');
          expect(result.status, result.stderr).toBe(0);
          expect(composeCalls()).toHaveLength(1);
        },
      );

      it('the stand-in refuses, as Compose does, a call without a variable that the file requires', () => {
        const composeFile = join(REPO_ROOT, 'infra', 'docker', 'docker-compose.preview.yml');
        const given = {
          WEBARCHI_POSTGRES_PASSWORD: 'x',
          HEALTHYDATA_REVISION: 'x',
          WEBARCHI_PREVIEW_WEB_NAME: 'x',
          WEBARCHI_ACME_EMAIL: 'x',
        };
        const run = (env) =>
          spawnSync('docker', ['compose', '--file', composeFile, 'stop'], {
            encoding: 'utf8',
            env: environment(env),
          });
        expect(run(given).status).toBe(0);
        for (const name of Object.keys(given)) {
          for (const value of ['', undefined]) {
            const result = run({ ...given, [name]: value });
            expect(result.status, name).toBe(15);
            expect(result.stderr).toContain(`required variable ${name} is missing a value`);
          }
        }
      });

      it('destroy still asks for --confirm first', () => {
        volumes('preview');
        const result = stack(['preview', 'destroy']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('--confirm');
        expect(calls()).toEqual([]);
      });
    });

    describe('an action that starts, changes or reads the stack', () => {
      it.each([
        ['certificate', ['certificate']],
        ['reset --confirm', ['reset', '--confirm']],
        ['up', ['up']],
        ['update', ['update']],
      ])('%s stops for a lost file while the volume is there, before any change', (_, args) => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview', { lost: ['session-key'] });
        const result = stack(['preview', ...args]);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`${file('preview', 'session-key')} is missing`);
        expect(result.stderr).toContain('The stack has not been changed.');
        expect(composeCalls()).toEqual([]);
        expect(existsSync(file('preview', 'session-key'))).toBe(false);
      });

      it.each(['preview-settings', 'preview-dns-credentials', 'preview-mail-credentials'])(
        'reset --confirm stops for a missing %s, which the start after it needs, before any change',
        (name) => {
          volumes('preview');
          previewFiles();
          generatedFiles('preview');
          rmSync(join(cache, name));
          const result = stack(['preview', 'reset', '--confirm']);
          expect(result.status).toBe(1);
          expect(result.stderr).toContain('Nothing has been changed.');
          expect(calls()).toEqual([]);
        },
      );

      it('names every lost file in one refusal', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview', { lost: ['session-key', 'ca-password'] });
        const result = stack(['preview', 'update']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`${file('preview', 'session-key')} is missing`);
        expect(result.stderr).toContain(`${file('preview', 'ca-password')} is missing`);
      });

      it.each([['update'], ['reset', '--confirm']])(
        '%s stops for a limit of a container that is none, before any change (#319)',
        (...args) => {
          volumes('preview');
          previewFiles();
          generatedFiles('preview');
          const settings = join(cache, 'preview-settings');
          writeFileSync(settings, 'WEB_NAME=preview.example.org\nMEMORY_APP_API=0\n');
          const result = stack(['preview', ...args]);
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(
            'The MEMORY_APP_API of the preview cannot be 0: it takes a whole number with m or g, from 1g to 128g',
          );
          expect(composeCalls()).toEqual([]);
        },
      );

      describe('and the limits of the containers (#319)', () => {
        /** What a caller's environment may hold from elsewhere, which reaches no container. */
        const env = {
          WEBARCHI_LOG_MAX_SIZE: '30m',
          WEBARCHI_MEMORY_APP_API: '1g',
          WEBARCHI_HEAP_APP_API: '512',
          WEBARCHI_MEMORY_OTHER: '1g',
        };
        /** The limits that Compose was handed with its last call. */
        const limits = () =>
          Object.fromEntries(
            readFileSync(join(bin, 'limits'), 'utf8')
              .trim()
              .split('\n')
              .map((line) => line.split('=')),
          );

        it.each([
          ['preview', ['update']],
          ['production', ['update', '--allow-unmerged']],
          ['demo', ['update', '--allow-unmerged']],
        ])('hands those that the settings of the %s give to Compose', (stackName, args) => {
          writeFileSync(join(bin, 'clean-checkout'), '');
          volumes(stackName);
          generatedFiles(stackName);
          if (stackName === 'preview') {
            previewFiles();
          } else {
            writeFileSync(
              join(cache, `${stackName}-mail-credentials`),
              'ADMIN_EMAIL=admin@example.org\n',
              { mode: 0o600 },
            );
          }
          writeFileSync(
            join(cache, `${stackName}-settings`),
            'WEB_NAME=webarchi.example.org\nMEMORY_APP_API=6g\nLOG_MAX_FILES=10\n',
          );
          const result = stack([stackName, ...args], { lock: stackName === 'preview', env });
          expect(result.stderr).toMatch(/docker compose up .* ca failed/);
          expect(limits()).toEqual({
            ...DEFAULT_CONTAINER_LIMITS,
            WEBARCHI_MEMORY_APP_API: '6g',
            WEBARCHI_HEAP_APP_API: '3584',
            WEBARCHI_LOG_MAX_FILES: '10',
          });
        });

        it('hands the defaults on for the smoke stack, and for an action that starts nothing', () => {
          previewFiles();
          for (const args of [
            ['test', 'up'],
            ['preview', 'stop'],
          ]) {
            rmSync(join(bin, 'limits'), { force: true });
            stack(args, { env });
            expect(limits(), args.join(' ')).toEqual(DEFAULT_CONTAINER_LIMITS);
          }
        });
      });

      it.each([['up'], ['update']])(
        '%s stops for a lost install variant while OneDB is there, before any change (#370)',
        (action) => {
          volumes('preview');
          previewFiles();
          generatedFiles('preview');
          rmSync(file('preview', 'install-profile'));
          const result = stack(['preview', action]);
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(`${file('preview', 'install-profile')} is missing`);
          expect(result.stderr).toContain('--profile demo');
          expect(result.stderr).toContain('No container has been changed.');
          expect(composeCalls()).toEqual([]);
          expect(existsSync(file('preview', 'install-profile'))).toBe(false);
          // Naming the variant is the way out: the start goes on, to the CA's start here.
          const named = stack(['preview', action, '--profile', 'demo']);
          expect(named.stderr).not.toContain('install-profile');
          expect(named.stdout).toContain('preview: install profile demo (flag)');
          expect(composeCalls().length).toBeGreaterThan(0);
        },
      );

      it('certificate writes no secret for a stack that is not there', () => {
        previewFiles();
        // The stand-in has no certificate to hand out, so the action fails after it asked.
        const result = stack(['preview', 'certificate']);
        expect(result.stderr).not.toContain('is missing');
        expect(composeCalls().length).toBeGreaterThan(0);
        expect(generatedThere('preview')).toEqual([]);
        expect(handed().WEBARCHI_SESSION_KEY).toBe(UNUSED_SECRET_PLACEHOLDER);
      });
    });

    describe('a start', () => {
      it('generates every secret at a first start and hands exactly those to the stack', () => {
        previewFiles();
        const result = stack(['preview', 'up']);
        // No kept variant and no OneDB volume: the default, after Docker was asked (#370).
        expect(result.stdout).toContain('preview: install profile empty (default)');
        expect(calls()).toContain(`volume inspect ${postgresDataVolume('preview')}`);
        // The stand-in fails the start of the CA, the first change of a start.
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/docker compose up .* ca failed/);
        expect(composeCalls()).toHaveLength(1);
        const given = handed();
        for (const name of GENERATED) {
          const path = file('preview', name);
          expect(existsSync(path), name).toBe(true);
          expect(statSync(path).mode & 0o777, name).toBe(0o600);
          const value = readFileSync(path, 'utf8').trim();
          expect(value.length, name).toBeGreaterThanOrEqual(24);
          expect(value, name).not.toBe(UNUSED_SECRET_PLACEHOLDER);
          expect(given[VARIABLES[name]], name).toBe(value);
        }
        expect(new Set(Object.values(given)).size).toBe(4);
      });

      it('hands the kept files to a stack that is there, each to its own variable', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview');
        expect(stack(['preview', 'update']).status).toBe(1);
        expect(handed()).toEqual(
          Object.fromEntries(GENERATED.map((name) => [VARIABLES[name], `kept-${name}`])),
        );
      });

      it('refuses the placeholder of the other actions as a secret', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview');
        writeFileSync(file('preview', 'session-key'), `${UNUSED_SECRET_PLACEHOLDER}\n`);
        const result = stack(['preview', 'update']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('WEBARCHI_SESSION_KEY of preview would be the placeholder');
        expect(composeCalls()).toEqual([]);
      });

      it.each(GENERATED.filter((name) => name !== 'ca-password'))(
        'writes a lost %s anew with --new-secret, that file alone',
        (name) => {
          volumes('preview');
          previewFiles();
          generatedFiles('preview', { lost: [name] });
          const result = stack(['preview', 'update', '--new-secret', name]);
          expect(result.stderr).not.toContain('is missing');
          expect(result.stderr).toMatch(/docker compose up .* ca failed/);
          const value = readFileSync(file('preview', name), 'utf8').trim();
          expect(value).not.toBe(`kept-${name}`);
          expect(value.length).toBeGreaterThanOrEqual(24);
          expect(statSync(file('preview', name)).mode & 0o777).toBe(0o600);
          expect(handed()).toEqual(
            Object.fromEntries(
              GENERATED.map((other) => [
                VARIABLES[other],
                other === name ? value : `kept-${other}`,
              ]),
            ),
          );
        },
      );

      it('writes nothing with --new-secret when another lost file stops the update, and both with both names', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview', { lost: ['session-key', 'admin-password'] });
        const first = stack(['preview', 'update', '--new-secret', 'session-key']);
        expect(first.status).toBe(1);
        expect(first.stderr).toContain(`${file('preview', 'admin-password')} is missing`);
        expect(first.stderr).not.toContain(`${file('preview', 'session-key')} is`);
        expect(existsSync(file('preview', 'session-key'))).toBe(false);
        expect(composeCalls()).toEqual([]);
        // The natural next command, with both names, goes on.
        const second = stack([
          'preview',
          'update',
          '--new-secret',
          'session-key',
          '--new-secret=admin-password',
        ]);
        expect(second.stderr).toMatch(/docker compose up .* ca failed/);
        expect(existsSync(file('preview', 'session-key'))).toBe(true);
        expect(existsSync(file('preview', 'admin-password'))).toBe(true);
      });

      it('writes nothing with --new-secret when a later refusal of the start stops it', () => {
        volumes('preview');
        previewFiles();
        rmSync(join(cache, 'preview-mail-credentials'));
        generatedFiles('preview', { lost: ['session-key'] });
        const result = stack(['preview', 'update', '--new-secret', 'session-key']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('preview-mail-credentials is missing');
        expect(existsSync(file('preview', 'session-key'))).toBe(false);
        expect(composeCalls()).toEqual([]);
      });

      it('writes no secret of a first start that a missing setting stops', () => {
        const result = stack(['preview', 'up']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('preview-settings');
        expect(result.stderr).not.toContain('install-profile');
        expect(generatedThere('preview')).toEqual([]);
        expect(composeCalls()).toEqual([]);
      });

      it('keeps the default of a plain first start, also when the start fails, so the next update needs no flag (#370)', () => {
        previewFiles();
        const first = stack(['preview', 'up']);
        expect(first.stdout).toContain('preview: install profile empty (default)');
        // The stand-in fails the start of the CA, after the default was kept.
        expect(first.stderr).toMatch(/docker compose up .* ca failed/);
        expect(readFileSync(file('preview', 'install-profile'), 'utf8')).toBe('empty\n');
        // The failed start may have made OneDB's volume: the next update takes the kept default.
        volumes('preview', { kept: false });
        const next = stack(['preview', 'update']);
        expect(next.stderr).not.toContain('install-profile');
        expect(next.stdout).toContain('preview: install profile empty (kept)');
        expect(next.stderr).toMatch(/docker compose up .* ca failed/);
      });

      it('keeps a profile asked for once the stack started, and not after a failed start (#370)', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview');
        writeFileSync(file('preview', 'ca-fingerprint'), `${ROOT_FINGERPRINT}\n`);
        // The stand-in fails the start of the CA: the kept variant stays as it was.
        const failed = stack(['preview', 'update', '--profile', 'demo']);
        expect(failed.stderr).toMatch(/docker compose up .* ca failed/);
        expect(readFileSync(file('preview', 'install-profile'), 'utf8')).toBe('empty\n');
        // The CA and then the whole stack start; the action fails after that, at the export of
        // the scripts' certificate, which the stand-in cannot hand out.
        writeFileSync(join(bin, 'root.pem'), ROOT_PEM);
        writeFileSync(join(bin, 'starts'), '');
        const started = stack(['preview', 'update', '--profile', 'demo']);
        expect(started.status).toBe(1);
        expect(composeCalls().some((call) => / up .* --remove-orphans$/.test(call))).toBe(true);
        expect(readFileSync(file('preview', 'install-profile'), 'utf8')).toBe('demo\n');
      });

      describe('an update with --profile that fails or is interrupted once the stack starts (#401)', () => {
        const BEFORE = ['stand-in-installer-1', '2026-12-01T08:00:00.000000000Z'];
        /** The installer's container: `[id, StartedAt]` and the profile it ran with. */
        const container = ([id, startedAt], profile) =>
          `${id} "${startedAt}" ["NODE_VERSION=22","WEBARCHI_INSTALL_PROFILE=${profile}"]\n`;
        /** The container before the update, and, unless `null`, the one its start leaves. */
        const installer = (before, after) => {
          if (before !== null) {
            writeFileSync(join(bin, 'installer'), before);
          }
          if (after !== null) {
            writeFileSync(join(bin, 'installer-started'), after);
          }
        };
        const ran = (profile) =>
          container(['stand-in-installer-2', '2026-12-05T10:00:01.123456789Z'], profile);
        const installs = () => readFileSync(join(bin, 'installs'), 'utf8').trim().split('\n');
        const pending = () => file('preview', 'install-profile-pending');
        const kept = () => readFileSync(file('preview', 'install-profile'), 'utf8');
        /** A preview that keeps `empty` and has its data; its CA starts. */
        const preview = () => {
          volumes('preview');
          previewFiles();
          generatedFiles('preview');
          writeFileSync(file('preview', 'ca-fingerprint'), `${ROOT_FINGERPRINT}\n`);
          writeFileSync(join(bin, 'root.pem'), ROOT_PEM);
        };
        /** An update with --profile demo whose start of the whole stack fails. */
        const failedUpdate = () => {
          preview();
          const failed = stack(['preview', 'update', '--profile', 'demo']);
          expect(failed.status).toBe(1);
          expect(failed.stderr).toMatch(/docker compose up .* --remove-orphans failed/);
          return failed;
        };
        /**
         * Another command of the preview, run by the stand-in while the update starts the whole
         * stack (no stack lock keeps them apart here), after the shell lines `before`.
         */
        const meanwhile = (command, before = '') =>
          writeFileSync(
            join(bin, 'nested-down'),
            before +
              `PATH='${bin}:${process.env.PATH}' WEBARCHI_CACHE_DIR='${cache}' STACK_LOCK_DIR=none ` +
              `DOCKER_HOST='${environment().DOCKER_HOST}' HEALTHYDATA_REPO_URL='${healthyData}' ` +
              `'${process.execPath}' '${join(REPO_ROOT, 'scripts/stack.mjs')}' ${command}\n`,
          );
        const meanwhileSaid = () => readFileSync(join(bin, 'nested-out'), 'utf8');
        /** The shell line that starts the installer before the other command runs. */
        const installerStartsFirst = () => `mv '${bin}/installer-started' '${bin}/installer'\n`;
        const before = /** @type {const} */ ([
          ['a container before', () => container(BEFORE, 'empty')],
          ['no container before', () => null],
        ]);

        it('keeps the profile once the installer started with it, so a plain update does not remove the demo model', () => {
          installer(container(BEFORE, 'empty'), ran('demo'));
          const failed = failedUpdate();
          expect(failed.stderr).toContain(
            'the installer started with the profile demo in this update',
          );
          expect(kept()).toBe('demo\n');
          expect(existsSync(pending())).toBe(false);
          const next = stack(['preview', 'update']);
          expect(next.stdout).toContain('preview: install profile demo (kept)');
          // The installer is handed demo again, which keeps a demo model that is there.
          expect(installs()).toEqual(['demo', 'demo']);
        });

        it('tells the start by the container, not by a clock: an earlier StartedAt that changed counts', () => {
          // The same container, started again, with a StartedAt before the one noted (a clock
          // stepped back between the two).
          installer(
            container(['stand-in-installer-1', '2026-12-05T10:00:00.000000000Z'], 'demo'),
            container(['stand-in-installer-1', '2026-12-05T09:00:00.000000000Z'], 'demo'),
          );
          failedUpdate();
          expect(kept()).toBe('demo\n');
        });

        it.each([
          ['did not start again', () => installer(container(BEFORE, 'demo'), null)],
          ['started with another profile', () => installer(null, ran('empty'))],
          [
            'was made anew and never started',
            () =>
              installer(null, container(['stand-in-installer-2', '0001-01-01T00:00:00Z'], 'demo')),
          ],
          ['is not there', () => {}],
        ])('keeps the earlier profile and says so when the installer %s', (_, arrange) => {
          arrange();
          const failed = failedUpdate();
          expect(failed.stderr).toContain(
            'this update stopped before the installer started with the profile demo, so the ' +
              'preview keeps its earlier profile empty, which a plain update installs; give ' +
              '-- --profile demo again to switch it',
          );
          expect(kept()).toBe('empty\n');
          expect(existsSync(pending())).toBe(false);
        });

        it('says what is kept when the start stops before the installer, also at the CA', () => {
          preview();
          writeFileSync(file('preview', 'install-profile'), 'demo\n');
          rmSync(join(bin, 'root.pem'));
          const atCa = stack(['preview', 'update', '--profile', 'demo']);
          expect(atCa.stderr).toMatch(/docker compose up .* ca failed/);
          expect(atCa.stderr).toContain(
            'so the preview keeps demo, the profile asked for, so a plain update installs it',
          );
          expect(existsSync(pending())).toBe(false);
        });

        it.each([['SIGTERM'], ['SIGINT']])(
          'settles at the next update an update that %s ended after its installer started',
          (signal) => {
            installer(null, ran('demo'));
            writeFileSync(join(bin, 'interrupt'), signal.slice('SIG'.length));
            preview();
            const interrupted = stack(['preview', 'update', '--profile', 'demo']);
            expect(interrupted.signal).toBe(signal);
            // Nothing ran after the signal: the note is all there is.
            expect(kept()).toBe('empty\n');
            expect(JSON.parse(readFileSync(pending(), 'utf8'))).toEqual({
              profile: 'demo',
              installer: null,
            });
            rmSync(join(bin, 'interrupt'));
            const next = stack(['preview', 'update']);
            expect(next.stderr).toContain(
              'the installer started with the profile demo in an earlier update that did not finish',
            );
            expect(next.stdout).toContain('preview: install profile demo (kept)');
            expect(installs()).toEqual(['demo', 'demo']);
            expect(existsSync(pending())).toBe(false);
          },
        );

        it('settles before down removes the installer, so the next update still keeps the profile', () => {
          installer(null, ran('demo'));
          writeFileSync(join(bin, 'interrupt'), 'TERM');
          preview();
          expect(stack(['preview', 'update', '--profile', 'demo']).signal).toBe('SIGTERM');
          rmSync(join(bin, 'interrupt'));
          const down = stack(['preview', 'down']);
          expect(down.status).toBe(0);
          expect(down.stderr).toContain('the installer started with the profile demo');
          expect(existsSync(join(bin, 'installer'))).toBe(false);
          expect(kept()).toBe('demo\n');
          expect(stack(['preview', 'update']).stdout).toContain(
            'preview: install profile demo (kept)',
          );
        });

        it('keeps the note when Docker cannot say, and a plain update stops until it can', () => {
          installer(null, ran('demo'));
          writeFileSync(join(bin, 'inspect-fails-after'), '');
          const failed = failedUpdate();
          expect(failed.stderr).toContain(
            'whether the installer started with the profile demo in this update is not known',
          );
          expect(failed.stderr).toContain('a plain update stops before it changes anything');
          expect(kept()).toBe('empty\n');
          expect(existsSync(pending())).toBe(true);
          // Docker still cannot say: a plain update stops before it changes anything.
          rmSync(join(bin, 'inspect-fails-after'));
          rmSync(join(bin, 'calls'));
          const stopped = stack(['preview', 'update']);
          expect(stopped.status).toBe(1);
          expect(stopped.stderr).toContain('Name the profile: pnpm stack:session');
          expect(composeCalls()).toEqual([]);
          expect(existsSync(pending())).toBe(true);
          // Docker can say again: the plain update keeps what the installer installed.
          rmSync(join(bin, 'inspect-fails'));
          const next = stack(['preview', 'update']);
          expect(next.stdout).toContain('preview: install profile demo (kept)');
          expect(existsSync(pending())).toBe(false);
        });

        it('stops a plain update at a note it cannot read, and lets --profile choose', () => {
          preview();
          writeFileSync(pending(), '{');
          const stopped = stack(['preview', 'update']);
          expect(stopped.status).toBe(1);
          expect(stopped.stderr).toContain('cannot be read');
          expect(composeCalls()).toEqual([]);
          const chosen = stack(['preview', 'update', '--profile', 'empty']);
          expect(chosen.stdout).toContain('preview: install profile empty (flag)');
          expect(installs()).toEqual(['empty']);
        });

        it('forgets the note with the volumes', () => {
          preview();
          writeFileSync(pending(), '{');
          expect(stack(['preview', 'destroy', '--confirm']).status).toBe(0);
          expect(existsSync(pending())).toBe(false);
        });

        it('forgets the note once a start succeeded, so the next update finds no earlier one', () => {
          installer(container(BEFORE, 'empty'), ran('demo'));
          preview();
          writeFileSync(join(bin, 'starts'), '');
          const started = stack(['preview', 'update', '--profile', 'demo']);
          // The action fails after the start, at the export of the scripts' certificate.
          expect(composeCalls().some((call) => / up .* --remove-orphans$/.test(call))).toBe(true);
          expect(started.stderr).not.toContain('not known');
          expect(kept()).toBe('demo\n');
          expect(existsSync(pending())).toBe(false);
          const next = stack(['preview', 'update']);
          expect(next.stderr).not.toContain('an earlier update that did not finish');
          expect(next.stdout).toContain('preview: install profile demo (kept)');
        });

        it.each([
          ['was interrupted', 'TERM'],
          ['failed', null],
        ])(
          'lets a reset install the profile that the installer started with, also when the update %s',
          (_, signal) => {
            installer(null, ran('demo'));
            if (signal === null) {
              failedUpdate();
            } else {
              writeFileSync(join(bin, 'interrupt'), signal);
              preview();
              expect(stack(['preview', 'update', '--profile', 'demo']).signal).toBe(`SIG${signal}`);
              rmSync(join(bin, 'interrupt'));
            }
            const reset = stack(['preview', 'reset', '--confirm']);
            expect(
              composeCalls().some((call) => / down --volumes --remove-orphans$/.test(call)),
            ).toBe(true);
            // The start after the removal chooses the profile, before the stand-in stops it.
            expect(reset.stdout).toContain('preview: install profile demo (kept)');
            expect(kept()).toBe('demo\n');
            expect(existsSync(pending())).toBe(false);
          },
        );

        it('lets destroy keep the profile that the installer of an interrupted update started with', () => {
          installer(null, ran('demo'));
          writeFileSync(join(bin, 'interrupt'), 'TERM');
          preview();
          expect(stack(['preview', 'update', '--profile', 'demo']).signal).toBe('SIGTERM');
          rmSync(join(bin, 'interrupt'));
          const destroy = stack(['preview', 'destroy', '--confirm']);
          expect(destroy.status).toBe(0);
          expect(destroy.stderr).toContain('the installer started with the profile demo');
          expect(kept()).toBe('demo\n');
          expect(existsSync(pending())).toBe(false);
        });

        it('lets a reset go on past a note it cannot settle, which it forgets with the volumes', () => {
          // The noted container is there when the update is interrupted; Docker then cannot say.
          installer(container(BEFORE, 'empty'), ran('demo'));
          writeFileSync(join(bin, 'interrupt'), 'TERM');
          preview();
          expect(stack(['preview', 'update', '--profile', 'demo']).signal).toBe('SIGTERM');
          rmSync(join(bin, 'interrupt'));
          writeFileSync(join(bin, 'inspect-fails'), '');
          rmSync(join(bin, 'calls'));
          const reset = stack(['preview', 'reset', '--confirm']);
          expect(reset.stderr).toContain(
            'whether the installer started with the profile demo in an update that did not settle its note',
          );
          // Without the forgetting, the reset would stop here, with the volumes removed already.
          expect(reset.stderr).not.toContain('Name the profile');
          expect(composeCalls()[0]).toMatch(/ down --volumes --remove-orphans$/);
          expect(reset.stdout).toContain('preview: install profile empty (kept)');
          expect(existsSync(pending())).toBe(false);
        });

        it.each(before)(
          'lets down settle at once while the update starts, which then keeps what its installer started (%s)',
          (_, arrange) => {
            installer(arrange(), ran('demo'));
            preview();
            meanwhile('preview down');
            const failed = stack(['preview', 'update', '--profile', 'demo']);
            expect(failed.status).toBe(1);
            // The installer had not started yet: down settled the note so, wrote it again
            // without the container, and removed the container.
            expect(meanwhileSaid()).toContain(
              'an update that did not settle its note had not started the installer with the ' +
                'profile demo, so the preview keeps its earlier profile empty',
            );
            expect(meanwhileSaid()).toContain(
              'The note stays, without the container that this removes: an update that still ' +
                'runs, or the next update when that one is interrupted, keeps demo once an ' +
                'installer starts with it from here',
            );
            expect(calls()).toContain(
              `compose --project-name webarchi-preview --file ${join(REPO_ROOT, 'infra', 'docker', 'docker-compose.preview.yml')} down --remove-orphans`,
            );
            // The update settles its note, which counts the installer that started since.
            expect(failed.stderr).toContain(
              'the installer started with the profile demo in this update, so the preview keeps ' +
                'demo: a plain update installs it again',
            );
            expect(kept()).toBe('demo\n');
            expect(existsSync(pending())).toBe(false);
            expect(stack(['preview', 'update']).stdout).toContain(
              'preview: install profile demo (kept)',
            );
            expect(installs()).toEqual(['demo', 'demo']);
          },
        );

        it.each(before)(
          'keeps the profile when down settles after the installer started and removes it (%s)',
          (_, arrange) => {
            installer(arrange(), ran('demo'));
            preview();
            meanwhile('preview down', installerStartsFirst());
            const failed = stack(['preview', 'update', '--profile', 'demo']);
            expect(failed.status).toBe(1);
            expect(meanwhileSaid()).toContain(
              'the installer started with the profile demo in an update that did not settle its ' +
                'note, so the preview keeps demo',
            );
            // The container is gone: the update cannot tell, and says what the preview keeps.
            expect(existsSync(join(bin, 'installer'))).toBe(false);
            expect(failed.stderr).toContain(
              "and the installer's container is gone, so it may have installed demo already. The " +
                'preview keeps demo, the profile asked for, so a plain update installs it',
            );
            expect(kept()).toBe('demo\n');
            expect(existsSync(pending())).toBe(false);
            const next = stack(['preview', 'update']);
            expect(next.stdout).toContain('preview: install profile demo (kept)');
            expect(stack(['preview', 'update']).stdout).toContain(
              'preview: install profile demo (kept)',
            );
            expect(installs()).toEqual(['demo', 'demo', 'demo']);
          },
        );

        it('names the flag to give when down removed the installer before it was made again', () => {
          // The start fails before it makes the installer's container again.
          installer(container(BEFORE, 'empty'), null);
          preview();
          meanwhile('preview down');
          const failed = stack(['preview', 'update', '--profile', 'demo']);
          // The note that down wrote again without the container tells that none started since.
          expect(failed.stderr).not.toContain('not known');
          expect(failed.stderr).toContain(
            'this update stopped before the installer started with the profile demo, so the ' +
              'preview keeps its earlier profile empty, which a plain update installs; give ' +
              '-- --profile demo again to switch it.',
          );
          expect(kept()).toBe('empty\n');
          expect(existsSync(pending())).toBe(false);
        });

        it.each(before)(
          'keeps the profile when down settles before the installer starts and the update is then interrupted (%s)',
          (_, arrange) => {
            installer(arrange(), ran('demo'));
            writeFileSync(join(bin, 'interrupt'), 'TERM');
            preview();
            meanwhile('preview down');
            const interrupted = stack(['preview', 'update', '--profile', 'demo']);
            expect(interrupted.signal).toBe('SIGTERM');
            rmSync(join(bin, 'interrupt'));
            rmSync(join(bin, 'nested-down'));
            expect(meanwhileSaid()).toContain(
              'had not started the installer with the profile demo, so the preview keeps its ' +
                'earlier profile empty',
            );
            // The note stays, without the container that down removed; the installer started
            // after it with demo, and the interrupted update settled nothing.
            expect(kept()).toBe('empty\n');
            expect(JSON.parse(readFileSync(pending(), 'utf8'))).toEqual({
              profile: 'demo',
              installer: null,
            });
            const next = stack(['preview', 'update']);
            expect(next.stderr).toContain(
              'the installer started with the profile demo in an earlier update that did not finish',
            );
            expect(next.stdout).toContain('preview: install profile demo (kept)');
            expect(installs()).toEqual(['demo', 'demo']);
            expect(existsSync(pending())).toBe(false);
          },
        );

        it.each(before)(
          'keeps the profile when a second down removes the installer that started after the first (%s)',
          (_, arrange) => {
            installer(arrange(), ran('demo'));
            preview();
            meanwhile('preview down');
            // The installer starts with demo, and a second down removes it.
            const one = readFileSync(join(bin, 'nested-down'), 'utf8');
            writeFileSync(join(bin, 'nested-down'), `${one}${installerStartsFirst()}${one}`);
            const failed = stack(['preview', 'update', '--profile', 'demo']);
            expect(failed.status).toBe(1);
            rmSync(join(bin, 'nested-down'));
            // The second down settled the note that the first wrote again: the installer started.
            expect(meanwhileSaid()).toContain(
              'the installer started with the profile demo in an update that did not settle its ' +
                'note, so the preview keeps demo',
            );
            expect(existsSync(join(bin, 'installer'))).toBe(false);
            expect(kept()).toBe('demo\n');
            expect(existsSync(pending())).toBe(false);
            const next = stack(['preview', 'update']);
            expect(next.stdout).toContain('preview: install profile demo (kept)');
            expect(installs()).toEqual(['demo', 'demo']);
          },
        );

        it('lets destroy settle at once while the update starts, which then keeps what its installer started', () => {
          installer(container(BEFORE, 'empty'), ran('demo'));
          preview();
          meanwhile('preview destroy --confirm');
          const failed = stack(['preview', 'update', '--profile', 'demo']);
          expect(meanwhileSaid()).toContain('had not started the installer with the profile demo');
          // The note goes with the data; the update settles from what it noted.
          expect(meanwhileSaid()).not.toContain('The note stays');
          expect(meanwhileSaid()).toContain(
            'An update that still runs settles what its installer starts from here itself',
          );
          expect(calls().some((call) => / down --volumes --remove-orphans$/.test(call))).toBe(true);
          expect(failed.stderr).toContain(
            "ran meanwhile settled this update's note), so the preview keeps demo",
          );
          expect(kept()).toBe('demo\n');
          expect(existsSync(pending())).toBe(false);
        });

        it.each(before)(
          'settles the note of an interrupted update by down or reset, also one that names a running process (%s)',
          (_, arrange) => {
            for (const action of [['down'], ['reset', '--confirm']]) {
              installer(arrange(), ran('demo'));
              writeFileSync(join(bin, 'interrupt'), 'TERM');
              preview();
              expect(stack(['preview', 'update', '--profile', 'demo']).signal).toBe('SIGTERM');
              rmSync(join(bin, 'interrupt'));
              // A note of round two of this pull request named the update's process, which may
              // be another one by now: it is ignored.
              const note = JSON.parse(readFileSync(pending(), 'utf8'));
              writeFileSync(pending(), `${JSON.stringify({ ...note, pid: process.pid })}\n`);
              const removal = stack(['preview', ...action]);
              expect(removal.stderr).toContain(
                'the installer started with the profile demo in an update that did not settle its note',
              );
              expect(kept()).toBe('demo\n');
              expect(existsSync(pending())).toBe(false);
              expect(stack(['preview', 'update']).stdout).toContain(
                'preview: install profile demo (kept)',
              );
              rmSync(join(bin, 'installs'));
            }
          },
        );

        it('names the profile of the update that settles an earlier one, not the flag to give', () => {
          installer(container(BEFORE, 'empty'), null);
          writeFileSync(join(bin, 'interrupt'), 'TERM');
          preview();
          expect(stack(['preview', 'update', '--profile', 'demo']).signal).toBe('SIGTERM');
          rmSync(join(bin, 'interrupt'));
          const second = stack(['preview', 'update', '--profile', 'demo']);
          expect(second.stderr).toContain(
            'an earlier update that did not finish stopped before the installer started with the ' +
              'profile demo, so the preview keeps its earlier profile empty; this update goes on ' +
              'with -- --profile demo, which it notes in turn.',
          );
          const settled = second.stderr.split('\n').find((line) => line.includes('earlier update'));
          expect(settled).not.toContain('again to switch it');
          expect(second.stdout).toContain('preview: install profile demo (flag)');
        });
      });

      it('refuses --new-secret over a file that is there', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview');
        const result = stack(['preview', 'update', '--new-secret', 'session-key']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('replaces a lost file only');
        expect(readFileSync(file('preview', 'session-key'), 'utf8')).toBe('kept-session-key\n');
        expect(composeCalls()).toEqual([]);
      });
    });

    describe("the pin of the CA's root", () => {
      const startsCa = () => writeFileSync(join(bin, 'root.pem'), ROOT_PEM);
      const untilTheCa = (call) => / (up .* ca|exec .*)$/.test(call);

      it('is written at a first start, when the CA had no volume before it', () => {
        previewFiles();
        startsCa();
        const result = stack(['preview', 'up']);
        // The stand-in starts the CA alone; the start of the rest fails.
        expect(result.status).toBe(1);
        expect(readFileSync(file('preview', 'ca-fingerprint'), 'utf8').trim()).toBe(
          ROOT_FINGERPRINT,
        );
        expect(composeCalls().filter((call) => !untilTheCa(call))).toHaveLength(1);
      });

      it('is never written anew over a CA whose volume was there: the start stops once the CA alone runs', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview', { lost: ['ca-fingerprint'] });
        startsCa();
        const result = stack(['preview', 'update']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          ".cache/preview-ca-fingerprint is missing, while the CA's volume was there before this start",
        );
        expect(result.stderr).toContain(ROOT_FINGERPRINT);
        expect(existsSync(file('preview', 'ca-fingerprint'))).toBe(false);
        // The volume was asked for before the CA started, which would have created it.
        const asked = calls();
        expect(asked.indexOf(`volume inspect ${caDataVolume('preview')}`)).toBeGreaterThan(-1);
        expect(asked.indexOf(`volume inspect ${caDataVolume('preview')}`)).toBeLessThan(
          asked.findIndex((call) => / up .* ca$/.test(call)),
        );
        expect(composeCalls().every(untilTheCa)).toBe(true);
      });

      it('stops a start whose CA serves another root than the pinned one', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview');
        startsCa();
        const result = stack(['preview', 'update']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          `but .cache/preview-ca-fingerprint pins ${'ab'.repeat(32)}`,
        );
        expect(composeCalls().every(untilTheCa)).toBe(true);
      });

      it('is checked once the CA runs, after the secrets of the start were written', () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview', { lost: ['ca-fingerprint', 'session-key'] });
        startsCa();
        const result = stack(['preview', 'update', '--new-secret', 'session-key']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('.cache/preview-ca-fingerprint is missing');
        // The CA never starts on a secret that is not on file: the write comes before its start.
        expect(readFileSync(file('preview', 'session-key'), 'utf8').trim()).toBe(
          handed().WEBARCHI_SESSION_KEY,
        );
        expect(existsSync(file('preview', 'ca-fingerprint'))).toBe(false);
      });

      it.each([['stop'], ['down'], ['certificate']])(
        'is not asked for by %s, which goes on without it',
        (action) => {
          volumes('preview');
          previewFiles();
          generatedFiles('preview', { lost: ['ca-fingerprint'] });
          const result = stack(['preview', action]);
          expect(result.stderr).not.toContain('ca-fingerprint');
          expect(composeCalls().length).toBeGreaterThan(0);
        },
      );

      it("is not asked for by the preview's reset, which removes the CA with its pin", () => {
        volumes('preview');
        previewFiles();
        generatedFiles('preview', { lost: ['ca-fingerprint'] });
        const result = stack(['preview', 'reset', '--confirm']);
        expect(result.stderr).not.toContain('ca-fingerprint is missing');
        expect(composeCalls()[0]).toMatch(/ down --volumes --remove-orphans$/);
      });
    });

    describe('--new-secret', () => {
      it.each([
        ['preview', 'stop'],
        ['preview', 'down'],
        ['preview', 'destroy', '--confirm'],
        ['preview', 'reset', '--confirm'],
        ['preview', 'certificate'],
        ['test', 'up'],
        ['test', 'down'],
        ['production', 'stop'],
        ['demo', 'stop'],
        ['demo', 'reset'],
      ])('is refused for %s %s, before Docker is asked anything', (...args) => {
        volumes(args[0]);
        const result = stack([...args, '--new-secret', 'session-key'], {
          lock: !['production', 'demo'].includes(args[0]),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('--new-secret applies to up and update');
        expect(calls()).toEqual([]);
        expect(generatedThere(args[0])).toEqual([]);
      });
    });

    describe('the shell scripts copied from HealthyData (#320)', () => {
      let changed;
      /** A HealthyData whose `main`, or whose branch alone, changed one of the copied scripts. */
      const changedHealthyData = ({ branch } = {}) => {
        changed = mkdtempSync(join(tmpdir(), 'webarchi-stack-healthydata-changed-'));
        gitIn(changed, 'clone', '--quiet', healthyData, '.');
        if (branch !== undefined) {
          gitIn(changed, 'switch', '--quiet', '--create', branch);
        }
        writeFileSync(
          join(changed, HEALTHYDATA_COPIES['ca-entrypoint.sh']),
          `${readFileSync(join(REPO_ROOT, COPIES_DIR, 'ca-entrypoint.sh'), 'utf8')}echo changed\n`,
        );
        gitIn(changed, 'commit', '--quiet', '--all', '--message', 'a changed script');
        return { HEALTHYDATA_REPO_URL: changed };
      };
      afterEach(() => {
        rmSync(changed, { recursive: true, force: true });
      });

      // The production stack and the demo start through the same check (`prepareStart`).
      it.each([
        ['preview', 'up'],
        ['preview', 'update'],
        ['test', 'up'],
      ])(
        '%s %s is refused when HealthyData changed one, with the difference, before anything changes',
        (stackName, action) => {
          previewFiles();
          const result = stack([stackName, action], { env: changedHealthyData() });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(
            '1 of the shell scripts copied from HealthyData differs from HealthyData origin/main',
          );
          expect(result.stderr).toContain(
            '- infra/docker/pki/ca-entrypoint.sh is not scripts/pki/ca-entrypoint.sh of',
          );
          expect(result.stderr).toContain('-echo changed');
          expect(result.stderr).toContain('No container has been changed.');
          expect(composeCalls()).toEqual([]);
          expect(generatedThere(stackName)).toEqual([]);
        },
      );

      it('only warns on a readiness run of the smoke stack against another branch, and goes on', () => {
        const result = stack(['test', 'up'], {
          env: {
            ...changedHealthyData({ branch: 'feat/other' }),
            WEBARCHI_HEALTHYDATA_REF: 'feat/other',
          },
        });
        expect(result.stderr).toContain(
          'test: warning: 1 of the shell scripts copied from HealthyData differs from HealthyData origin/feat/other',
        );
        expect(result.stderr).not.toContain('No container has been changed.');
        // The start went on to its first change, which the stand-in fails.
        expect(result.stderr).toMatch(/docker compose up .* ca failed/);
      });

      it('goes on when the branch has the scripts of main', () => {
        const result = stack(['test', 'up']);
        expect(result.stderr).not.toContain('copied from HealthyData');
        expect(result.stderr).toMatch(/docker compose up .* ca failed/);
      });
    });

    describe("the demo's reset", () => {
      it.each([...GENERATED, 'ca-fingerprint'])(
        'refuses a lost %s before it builds or removes anything',
        (name) => {
          volumes('demo');
          generatedFiles('demo', { lost: [name] });
          const result = stack(['demo', 'reset'], { lock: false });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(`${file('demo', name)} is missing`);
          expect(result.stderr).toContain('The stack has not been changed.');
          // Docker was asked for the volume of the lost file, and nothing else.
          expect(calls().filter((call) => !call.startsWith('volume inspect '))).toEqual([]);
          expect(existsSync(file('demo', name))).toBe(false);
        },
      );

      it('goes on to the settings when no generated file is lost', () => {
        volumes('demo');
        generatedFiles('demo');
        const result = stack(['demo', 'reset'], { lock: false });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('The public name of the demo stack is missing');
        expect(calls()).toEqual([]);
      });

      /** What a start of the demo needs of its operator: the settings and the mail. */
      const demoFiles = () => {
        writeFileSync(join(cache, 'demo-settings'), 'WEB_NAME=demo.example.org\n');
        writeFileSync(join(cache, 'demo-mail-credentials'), 'ADMIN_EMAIL=admin@example.org\n', {
          mode: 0o600,
        });
      };
      const readsTheRoot = (call) => / exec -T ca cat /.test(call);

      it('refuses a pin of another root than the running CA serves, before it builds or removes anything', () => {
        volumes('demo');
        generatedFiles('demo');
        demoFiles();
        writeFileSync(join(bin, 'root.pem'), ROOT_PEM);
        const result = stack(['demo', 'reset'], { lock: false });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          `the CA's root has the fingerprint ${ROOT_FINGERPRINT}, but ` +
            `.cache/demo-ca-fingerprint pins ${'ab'.repeat(32)}`,
        );
        expect(result.stderr).toContain('The stack has not been changed.');
        // Docker was asked whether the CA runs and for its root, and nothing else.
        expect(composeCalls()).toHaveLength(1);
        expect(composeCalls().every(readsTheRoot)).toBe(true);
        expect(calls().filter((call) => !/^(ps|compose) /.test(call))).toEqual([]);
        expect(readFileSync(file('demo', 'ca-fingerprint'), 'utf8').trim()).toBe('ab'.repeat(32));
      });

      /** @param {string} call */
      const readsTheVolume = (call) =>
        call.startsWith('run ') &&
        call.includes('--network none') &&
        call.includes(`--volume ${caDataVolume('demo')}:/ca:ro`);

      it("refuses a pin of another root than the CA's volume holds while the CA does not run, before it builds or removes anything (#374)", () => {
        volumes('demo');
        generatedFiles('demo');
        demoFiles();
        writeFileSync(join(bin, 'volume-root.pem'), ROOT_PEM);
        const result = stack(['demo', 'reset'], { lock: false });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          `the CA's root has the fingerprint ${ROOT_FINGERPRINT}, but ` +
            `.cache/demo-ca-fingerprint pins ${'ab'.repeat(32)} (read from its volume ` +
            `${caDataVolume('demo')}, as the CA does not run)`,
        );
        expect(result.stderr).toContain('The stack has not been changed.');
        // Docker was asked whether the CA runs, whether its volume is there, and for the root in
        // it, by a container without network that mounts the volume read-only; nothing else.
        expect(composeCalls()).toEqual([]);
        expect(calls().filter(readsTheVolume)).toHaveLength(1);
        expect(
          calls().filter(
            (call) =>
              !call.startsWith('ps ') &&
              call !== `volume inspect ${caDataVolume('demo')}` &&
              !readsTheVolume(call),
          ),
        ).toEqual([]);
        expect(readFileSync(file('demo', 'ca-fingerprint'), 'utf8').trim()).toBe('ab'.repeat(32));
      });

      it('refuses a pin while the CA does not run and its volume holds no root that can be read (#374)', () => {
        volumes('demo');
        generatedFiles('demo');
        demoFiles();
        const result = stack(['demo', 'reset'], { lock: false });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          `the CA's root could not be read (read from its volume ${caDataVolume('demo')}, as ` +
            'the CA does not run)',
        );
        expect(result.stderr).toContain('No such file or directory');
        expect(result.stderr).toContain(
          `.cache/demo-ca-fingerprint, which pins ${'ab'.repeat(32)}`,
        );
        expect(result.stderr).toContain('The stack has not been changed.');
        expect(composeCalls()).toEqual([]);
      });

      it("refuses a pin over a demo without its CA's volume, whose start would make a new CA (#374)", () => {
        writeFileSync(join(bin, 'volumes'), `${postgresDataVolume('demo')}\n`);
        generatedFiles('demo');
        demoFiles();
        const result = stack(['demo', 'reset'], { lock: false });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          `.cache/demo-ca-fingerprint pins ${'ab'.repeat(32)}, but the stack has no Docker ` +
            `volume ${caDataVolume('demo')} for its CA`,
        );
        expect(result.stderr).toContain('The stack has not been changed.');
        // No container was run: one that mounts the volume would create it.
        expect(calls().filter((call) => call.startsWith('run '))).toEqual([]);
        expect(composeCalls()).toEqual([]);
      });

      it('goes on with the pin of the root that the CA serves, running or not', () => {
        volumes('demo');
        generatedFiles('demo');
        demoFiles();
        writeFileSync(file('demo', 'ca-fingerprint'), `${ROOT_FINGERPRINT}\n`);
        // The step after the check of the pin is the check of the checkout. An empty index, in
        // the scripts' temporary folder, makes every file of the checkout a change, so that the
        // reset stops there in any checkout, clean or not, and nothing further runs.
        const index = { GIT_INDEX_FILE: join(cache, 'empty-index') };
        /** The reset passed the check of the pin and stopped at the checkout's. */
        const passedThePin = (result) => {
          expect(result.status).toBe(1);
          expect(result.stderr).not.toContain('The stack has not been changed.');
          expect(result.stderr).toMatch(/demo: The checkout has \d+ changes? that/);
          expect(result.stderr).toContain('Nothing has been changed.');
        };
        // No CA runs: the root is read from its volume, and the reset goes on to the checkout.
        writeFileSync(join(bin, 'volume-root.pem'), ROOT_PEM);
        let result = stack(['demo', 'reset'], { lock: false, env: index });
        passedThePin(result);
        expect(result.stderr).not.toContain('pins');
        expect(result.stderr).not.toContain("the CA's root could not be read");
        expect(calls().filter(readsTheVolume)).toHaveLength(1);
        expect(composeCalls().filter(readsTheRoot)).toEqual([]);
        // The CA runs and serves the pinned root: it is asked, and its volume is not read.
        rmSync(join(bin, 'calls'));
        writeFileSync(join(bin, 'root.pem'), ROOT_PEM);
        result = stack(['demo', 'reset'], { lock: false, env: index });
        passedThePin(result);
        expect(result.stderr).not.toContain('pins');
        expect(composeCalls().filter(readsTheRoot)).toHaveLength(1);
        expect(calls().filter(readsTheVolume)).toEqual([]);
      });
    });
  },
);
