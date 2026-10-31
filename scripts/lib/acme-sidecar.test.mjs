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
if [ "$command" = run ]; then
  mkdir -p "$path/certificates"
  printf 'LEAF\\nINTERMEDIATE\\n' > "$path/certificates/$domain.crt"
  printf 'KEY\\n' > "$path/certificates/$domain.key"
  LEGO_CERT_DOMAIN="$domain" LEGO_CERT_PATH="$path/certificates/$domain.crt" \\
    LEGO_CERT_KEY_PATH="$path/certificates/$domain.key" sh -c "$hook"
fi
exit 0
`;

function waitFor(predicate, timeoutMs = 10_000) {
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

describe('the ACME sidecar', () => {
  let dir;
  let env;
  beforeEach(() => {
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
  /** Runs the sidecar until the predicate holds, then stops it and checks it ended cleanly. */
  async function withSidecar(until, check) {
    const sidecar = spawn('sh', [SCRIPT], { env, stdio: ['ignore', 'pipe', 'pipe'] });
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
  }
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('obtains a certificate, installs it for nginx, is healthy, and stops on SIGTERM', async () => {
    const health = () => spawnSync('sh', [SCRIPT, 'health'], { env }).status;
    expect(health()).not.toBe(0);

    await withSidecar(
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
    // Nothing of the sidecar is left behind: its sleeper went with it.
    expect(spawnSync('pgrep', ['-f', `^sleep 86400$`], { encoding: 'utf8' }).stdout.trim()).toBe(
      '',
    );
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
});
