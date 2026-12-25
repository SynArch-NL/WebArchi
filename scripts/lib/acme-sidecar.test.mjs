// The ACME sidecar of the preview's web (infra/docker/pki/acme-issue-and-renew.sh), run against a
// stub `lego` that behaves as lego does: `run` writes the certificate files and calls the run hook
// with lego's variables; `renew` is not due and does nothing. The sidecar must install the files
// for nginx, mark itself healthy, and stop cleanly. RELOAD_PROCESS stays unset: no process on this
// machine is signalled.

import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { composeService, composeValue } from './compose-text.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const SCRIPT = join(REPO_ROOT, 'infra/docker/pki/acme-issue-and-renew.sh');

const STUB_LEGO = `#!/bin/sh
# A stub of lego: records its arguments, and on \`run\` writes a certificate and calls the hook.
set -eu
echo "$@" >> "$STUB_LOG"
path=""; domain=""; hook=""; command=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --path) path="$2"; shift ;;
    --domains) domain="$2"; shift ;;
    --run-hook|--renew-hook) hook="$2"; shift ;;
    run|renew) command="$1" ;;
  esac
  shift
done
echo "propagation=\${DESEC_PROPAGATION_TIMEOUT:-unset}" >> "$STUB_LOG"
# The first STUB_FAIL_RUNS runs fail, as a validation refused from another vantage point does.
if [ "$command" = run ] && [ -n "\${STUB_FAIL_RUNS:-}" ]; then
  done_runs=$(cat "$STUB_LOG.runs" 2>/dev/null || echo 0)
  echo $((done_runs + 1)) > "$STUB_LOG.runs"
  [ "$done_runs" -ge "$STUB_FAIL_RUNS" ] || exit 1
fi
if [ "$command" = run ]; then
  mkdir -p "$path/certificates"
  printf 'LEAF\\nINTERMEDIATE\\n' > "$path/certificates/$domain.crt"
  printf 'KEY\\n' > "$path/certificates/$domain.key"
  LEGO_CERT_DOMAIN="$domain" LEGO_CERT_PATH="$path/certificates/$domain.crt" \\
    LEGO_CERT_KEY_PATH="$path/certificates/$domain.key" sh -c "$hook"
fi
exit 0
`;

/** How long `waitFor` waits for the sidecar to reach a state. */
const WAIT_MS = 10_000;
/**
 * The timeout of a test of the sidecar: a test waits for it at most twice, and has as long again
 * for its stop. Below that, a slow start on a loaded machine fails the test
 * before its own wait gives up (#512).
 */
const SIDECAR_TEST_MS = 3 * WAIT_MS;

function waitFor(predicate, timeoutMs = WAIT_MS) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (predicate()) {
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        reject(new Error('timed out'));
      } else {
        setTimeout(tick, 50);
      }
    };
    tick();
  });
}

describe('the ACME sidecar', { timeout: SIDECAR_TEST_MS }, () => {
  let dir;
  let env;
  /** The process groups of the sidecars that the test started. */
  let groups;
  beforeEach(() => {
    groups = [];
    dir = mkdtempSync(join(tmpdir(), 'webarchi-acme-'));
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'certs'));
    mkdirSync(join(dir, 'state'));
    writeFileSync(join(dir, 'bin', 'lego'), STUB_LEGO);
    chmodSync(join(dir, 'bin', 'lego'), 0o755);
    writeFileSync(join(dir, 'token'), 'a-desec-token\n');
    env = {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      ACME_DOMAIN: 'preview.example.org',
      ACME_EMAIL: 'me@example.org',
      ACME_SERVER: 'staging',
      DESEC_TOKEN_FILE: join(dir, 'token'),
      CERT_DIR: join(dir, 'certs'),
      ACME_STATE_DIR: join(dir, 'state'),
      STUB_LOG: join(dir, 'lego.log'),
    };
  });
  /** lego's folder for the staging CA, as the script derives it from the server's URL. */
  const legoPath = () =>
    join(dir, 'state', 'lego', 'acme-staging-v02.api.letsencrypt.org_directory');
  /**
   * Runs the sidecar until the predicate holds, then stops it and checks it ended cleanly. Answers
   * its process group's id.
   */
  async function withSidecar(until, check, script = SCRIPT) {
    // In a process group of its own, which its children stay in, so that what it leaves behind can
    // be told from the processes of another sidecar on this machine. Only the sidecar itself gets
    // the signal below: its children have to end by its own doing.
    const sidecar = spawn('sh', [script], {
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    groups.push(sidecar.pid);
    let stderr = '';
    sidecar.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const exit = new Promise((resolve) => sidecar.on('exit', resolve));
    try {
      await waitFor(until);
      await check(() => stderr);
    } finally {
      sidecar.kill('SIGTERM');
      expect(await exit).toBe(0);
    }
    return sidecar.pid;
  }
  /**
   * The sleepers left in a sidecar's process group, empty when its sleeper went with it. Only the
   * group counts: the preview's sidecar, a container on the same machine, sleeps as well, and in
   * rootless Docker under this same user.
   */
  function sleepersOf(group, seconds) {
    return spawnSync('pgrep', ['-g', String(group), '-f', `^sleep ${String(seconds)}$`], {
      encoding: 'utf8',
    }).stdout.trim();
  }
  afterEach(() => {
    // A sidecar that did not stop, which its test reports by its timeout, and what it started.
    for (const group of groups) {
      try {
        process.kill(-group, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') {
          throw error;
        }
      }
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('obtains a certificate, installs it for nginx, is healthy, and stops on SIGTERM', async () => {
    const health = () => spawnSync('sh', [SCRIPT, 'health'], { env }).status;
    expect(health()).not.toBe(0);

    const group = await withSidecar(
      () => existsSync(join(dir, 'state', 'acme.installed')),
      async (stderr) => {
        expect(readFileSync(join(dir, 'certs', 'tls.crt'), 'utf8')).toBe('LEAF\nINTERMEDIATE\n');
        expect(readFileSync(join(dir, 'certs', 'tls.key'), 'utf8')).toBe('KEY\n');
        expect(statSync(join(dir, 'certs', 'tls.key')).mode & 0o777).toBe(0o600);
        expect(statSync(join(dir, 'certs', 'tls.crt')).mode & 0o777).toBe(0o644);
        expect(health()).toBe(0);
        // lego's state is the sidecar's, per ACME server, never in the web's certificate folder.
        expect(existsSync(join(legoPath(), 'certificates', 'preview.example.org.crt'))).toBe(true);
        expect(existsSync(join(dir, 'certs', 'lego'))).toBe(false);

        const log = readFileSync(join(dir, 'lego.log'), 'utf8');
        expect(log).toContain('--server https://acme-staging-v02.api.letsencrypt.org/directory');
        expect(log).toContain(`--path ${legoPath()}`);
        expect(log).toContain('--dns desec');
        expect(log).toContain('--domains preview.example.org');
        expect(log).toContain('--email me@example.org');
        expect(log).toMatch(/ run --run-hook /);
        expect(stderr()).toContain('installed the certificate');
        expect(stderr()).not.toContain('a-desec-token');
      },
    );
    expect(sleepersOf(group, 86400)).toBe('');
  });

  it('renews when a certificate of the same ACME server exists and installs the current one again', async () => {
    mkdirSync(join(legoPath(), 'certificates'), { recursive: true });
    writeFileSync(join(legoPath(), 'certificates', 'preview.example.org.crt'), 'OLD\n');
    writeFileSync(join(legoPath(), 'certificates', 'preview.example.org.key'), 'OLDKEY\n');

    await withSidecar(
      () => existsSync(join(dir, 'state', 'acme.installed')),
      async () => {
        expect(readFileSync(join(dir, 'certs', 'tls.crt'), 'utf8')).toBe('OLD\n');
        const log = readFileSync(join(dir, 'lego.log'), 'utf8');
        expect(log).toMatch(/ renew --days 30 --renew-hook /);
        expect(log).not.toMatch(/ run /);
      },
    );
  });

  it('starts afresh for another ACME server: a staging rehearsal leaves production nothing to renew', async () => {
    // A certificate of the staging CA from a rehearsal.
    mkdirSync(join(legoPath(), 'certificates'), { recursive: true });
    writeFileSync(join(legoPath(), 'certificates', 'preview.example.org.crt'), 'STAGING\n');
    writeFileSync(join(legoPath(), 'certificates', 'preview.example.org.key'), 'STAGINGKEY\n');
    env = { ...env, ACME_SERVER: '' };

    await withSidecar(
      () => existsSync(join(dir, 'state', 'acme.installed')),
      async () => {
        const log = readFileSync(join(dir, 'lego.log'), 'utf8');
        expect(log).toContain('--server https://acme-v02.api.letsencrypt.org/directory');
        expect(log).toContain(
          `--path ${join(dir, 'state', 'lego', 'acme-v02.api.letsencrypt.org_directory')}`,
        );
        expect(log).toMatch(/ run --run-hook /);
        expect(log).not.toMatch(/ renew /);
        expect(readFileSync(join(dir, 'certs', 'tls.crt'), 'utf8')).toBe('LEAF\nINTERMEDIATE\n');
      },
    );
  });

  it('refuses to start without the token, the domain, or the e-mail', () => {
    const without = (name) => {
      const partial = { ...env };
      delete partial[name];
      return spawnSync('sh', [SCRIPT], { env: partial, encoding: 'utf8' });
    };
    expect(without('ACME_DOMAIN').status).not.toBe(0);
    expect(without('ACME_EMAIL').status).not.toBe(0);
    const noToken = spawnSync('sh', [SCRIPT], {
      env: { ...env, DESEC_TOKEN_FILE: join(dir, 'missing') },
      encoding: 'utf8',
    });
    expect(noToken.status).not.toBe(0);
    expect(noToken.stderr).toContain('no DNS token');
  });

  it("hands the propagation wait to lego as its provider's variable", async () => {
    env.ACME_PROPAGATION_TIMEOUT = '600';
    await withSidecar(
      () => existsSync(join(dir, 'state', 'acme.installed')),
      async () => {
        expect(readFileSync(join(dir, 'lego.log'), 'utf8')).toContain('propagation=600');
      },
    );
  });

  it('retries a failed first certificate after the delay, in the same process', async () => {
    env.STUB_FAIL_RUNS = '1';
    env.ACME_RETRY_DELAY = '1';
    await withSidecar(
      () => existsSync(join(dir, 'state', 'acme.installed')),
      async (stderr) => {
        expect(readFileSync(join(dir, 'lego.log.runs'), 'utf8').trim()).toBe('2');
        expect(stderr()).toContain(
          'could not obtain a certificate for preview.example.org; the next attempt is in 1 s',
        );
        expect(readFileSync(join(dir, 'certs', 'tls.crt'), 'utf8')).toBe('LEAF\nINTERMEDIATE\n');
      },
    );
  });

  it('stops cleanly on SIGTERM while it waits for the next attempt', async () => {
    env.STUB_FAIL_RUNS = '99';
    env.ACME_RETRY_DELAY = '600';
    await withSidecar(
      () => existsSync(join(dir, 'lego.log.runs')),
      async (stderr) => {
        await waitFor(() => stderr().includes('the next attempt is in 600 s'));
      },
    );
  });

  // A signal that comes in between the fork of the sleeper and the note of its process ID (#62): a
  // copy of the script sends it to itself right there, which the shell handles before its next
  // command. A sidecar that misses it waits for the sleeper, and the test ends by its timeout.
  it.each([
    ['for the next attempt', { STUB_FAIL_RUNS: '99', ACME_RETRY_DELAY: '600' }, 600],
    ['until the next renewal', {}, 86400],
  ])(
    'stops at once on a signal that comes while it starts to wait %s',
    async (_wait, settings, seconds) => {
      env = { ...env, ...settings };
      const script = join(dir, 'signalled.sh');
      let places = 0;
      writeFileSync(
        script,
        readFileSync(SCRIPT, 'utf8').replaceAll(/^ *sleep .*&$/gm, (line) => {
          places += 1;
          return `${line}\nkill -TERM $$`;
        }),
      );
      expect(places).toBeGreaterThan(0);

      const group = await withSidecar(
        () => existsSync(join(dir, 'lego.log')),
        async (stderr) => {
          await waitFor(() => stderr().includes('stopping'));
        },
        script,
      );
      expect(sleepersOf(group, seconds)).toBe('');
    },
  );

  // A sleeper that has only just been forked still has the shell's own handler and loses a SIGTERM
  // (#62). This one ignores it for good, so that only a signal that cannot be lost ends it.
  it('stops at once when its sleeper does not hear a SIGTERM', async () => {
    const sleep = spawnSync('sh', ['-c', 'command -v sleep'], { encoding: 'utf8' }).stdout.trim();
    const deaf = join(dir, 'deaf');
    writeFileSync(
      join(dir, 'bin', 'sleep'),
      `#!/bin/sh\ntrap '' TERM\n: > '${deaf}'\nexec '${sleep}' "$@"\n`,
    );
    chmodSync(join(dir, 'bin', 'sleep'), 0o755);

    const group = await withSidecar(
      () => existsSync(deaf),
      async () => {},
    );
    expect(sleepersOf(group, 86400)).toBe('');
  });
});

describe("the preview's ACME sidecar in Compose", () => {
  const compose = readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.preview.yml'), 'utf8');
  const service = composeService(compose, 'web-acme') ?? '';
  const seconds = (value) => {
    const match = /^'?(\d+)(s?)'?$/.exec(value ?? '');
    if (match === null) {
      throw new Error(`not a number of seconds: ${String(value)}`);
    }
    return Number(match[1]);
  };

  it("waits for the propagation within its health window, with a minute's margin for lego's other steps", () => {
    const propagation = seconds(composeValue(service, 'ACME_PROPAGATION_TIMEOUT'));
    const window =
      seconds(composeValue(service, 'start_period')) +
      seconds(composeValue(service, 'retries')) * seconds(composeValue(service, 'interval'));
    expect(propagation).toBeGreaterThan(120);
    expect(window).toBeGreaterThanOrEqual(propagation + 60);
  });
});
