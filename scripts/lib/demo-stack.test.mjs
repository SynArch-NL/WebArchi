// The demo stack (issue #286): its compose file, which is production's with other names, ports,
// subnets, profile and cookie, and nothing else, so that a change to production's comes to the
// demo's too; its place beside the other stacks on one host; and its actions in scripts/stack.mjs,
// as far as they refuse before anything changes: with stand-ins for `docker` and `git` that fail
// and note their calls, so that an action that would go on stops there instead of reaching the
// machine's Docker, and the test sees it. The reset's order is in demo-reset.test.mjs.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { postgresDataVolume } from './healthydata-database.mjs';
import { REPO_ROOT, STACKS } from './healthydata.mjs';
import { HOSTED_STACKS, hostedStack, isHostedStack } from './hosted-stacks.mjs';
import { checkWebAnswers, hostedWeb } from './production.mjs';

/** A compose file as Compose reads it, with the merge keys (`<<: *cert-sidecar`) applied. */
const readCompose = (file) =>
  parse(readFileSync(join(REPO_ROOT, 'infra/docker', file), 'utf8'), { merge: true });

const production = readCompose('docker-compose.production.yml');
const demo = readCompose('docker-compose.demo.yml');

/**
 * Every value in which the demo's compose file may differ from production's, as the replacement
 * that turns production's into the demo's: the project and the stack's domain, the CA's name, the
 * session cookie, the variable of the public name and the script its absence names, the published
 * port, and the subnets, production's 10.231.20 to 10.231.23 to the demo's 10.231.24 to 10.231.27,
 * one for one. The profile is the one value besides (below).
 */
const DIFFERENCES = [
  [/webarchi-production/g, 'webarchi-demo'],
  [/WebArchi production CA/g, 'WebArchi demo CA'],
  [/webarchi_session_production/g, 'webarchi_session_demo'],
  [/WEBARCHI_PRODUCTION_WEB_NAME/g, 'WEBARCHI_DEMO_WEB_NAME'],
  [/pnpm stack:prod:/g, 'pnpm stack:demo:'],
  [/^127\.0\.0\.1:5275:443$/g, '127.0.0.1:5276:443'],
  [/\b10\.231\.2([0-3])\./g, (_match, digit) => `10.231.2${Number(digit) + 4}.`],
];

/** Production's compose file as the demo's must be: every string value replaced as listed. */
function asDemo(value) {
  if (typeof value === 'string') {
    return DIFFERENCES.reduce(
      (text, [pattern, replacement]) => text.replace(pattern, replacement),
      value,
    );
  }
  if (Array.isArray(value)) {
    return value.map(asDemo);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, asDemo(item)]));
  }
  return value;
}

const subnets = (compose) =>
  Object.fromEntries(
    Object.entries(compose.networks).map(([name, network]) => [
      name,
      network.ipam.config[0].subnet,
    ]),
  );

describe("the demo stack's compose file (issue #286)", () => {
  it("is production's with the listed differences and the profile demo, and nothing else", () => {
    const expected = asDemo(production);
    expect(production.services['semantic-install'].environment.WEBARCHI_INSTALL_PROFILE).toBe(
      'empty',
    );
    expected.services['semantic-install'].environment.WEBARCHI_INSTALL_PROFILE = 'demo';
    expect(demo).toEqual(expected);
  });

  it('is the project webarchi-demo that scripts/stack.mjs addresses, beside production', () => {
    expect(demo.name).toBe('webarchi-demo');
    expect(STACKS.demo.project).toBe(demo.name);
    expect(STACKS.demo.composeFile).toBe(join(REPO_ROOT, 'infra/docker/docker-compose.demo.yml'));
    expect(STACKS.demo.project).not.toBe(STACKS.production.project);
    expect(Object.keys(HOSTED_STACKS)).toEqual(['production', 'demo']);
    expect(isHostedStack('demo')).toBe(true);
    expect(isHostedStack('preview')).toBe(false);
    expect(() => hostedStack('test')).toThrow('no stack behind the reverse proxy');
  });

  it('publishes the web alone, on the loopback interface at 5276, where the health check reaches it', () => {
    const published = Object.entries(demo.services).filter(([, service]) => service.ports);
    expect(published.map(([name]) => name)).toEqual(['web']);
    expect(demo.services.web.ports).toEqual(['127.0.0.1:5276:443']);
    expect(hostedWeb('demo')).toEqual({ url: 'https://127.0.0.1:5276', servername: 'localhost' });
    expect(demo.services['web-cert'].environment.CERT_SANS.split(',')).toContain('localhost');
    expect(production.services.web.ports).not.toEqual(demo.services.web.ports);
  });

  it('keeps OneDB in the volume that the reset removes, named after the project', () => {
    expect(Object.keys(demo.volumes)).toContain('healthydata_postgres_data');
    expect(demo.volumes.healthydata_postgres_data?.name).toBeUndefined();
    expect(postgresDataVolume('demo')).toBe('webarchi-demo_healthydata_postgres_data');
    expect(demo.services['healthydata-postgres'].volumes).toContain(
      'healthydata_postgres_data:/var/lib/postgresql/data',
    );
  });

  it('installs the profile demo, fixed and not from the environment, and has a cookie of its own', () => {
    expect(demo.services['semantic-install'].environment.WEBARCHI_INSTALL_PROFILE).toBe('demo');
    expect(demo.services['app-api'].environment.WEBARCHI_SESSION_COOKIE_NAME).toBe(
      'webarchi_session_demo',
    );
  });

  it("has subnets of its own, overlapping neither production's nor the development stacks'", () => {
    const own = Object.values(subnets(demo));
    expect(own.sort()).toEqual([
      '10.231.24.0/24',
      '10.231.25.0/24',
      '10.231.26.0/24',
      '10.231.27.0/24',
    ]);
    for (const file of [
      'docker-compose.production.yml',
      'docker-compose.preview.yml',
      'docker-compose.test.yml',
    ]) {
      const others = Object.values(subnets(readCompose(file)));
      for (const subnet of own) {
        expect(others, file).not.toContain(subnet);
      }
    }
    // PostgreSQL's pg_hba.conf takes the roles from its own net-db alone.
    const postgres = demo.services['healthydata-postgres'].environment;
    expect(postgres.API_HOST_CIDR).toBe(subnets(demo)['net-db']);
    expect(postgres.ADMIN_HOST_CIDR).toBe(subnets(demo)['net-db']);
  });

  it("trusts its own net-web's gateway for X-Forwarded-For, and the app-api nginx's address", () => {
    const net = subnets(demo)['net-web'];
    expect(demo.services.web.environment.WEBARCHI_WEB_TRUSTED_PROXY).toBe(
      net.replace(/\.0\/24$/, '.1'),
    );
    const address = demo.services.web.networks['net-web'].ipv4_address;
    expect(address).toBe(net.replace(/\.0\/24$/, '.10'));
    expect(demo.services['app-api'].environment.WEBARCHI_APP_API_TRUST_PROXY).toBe(address);
  });

  it('sends HSTS for its own public name, as production does for its own', () => {
    expect(demo.services.web.environment.WEBARCHI_WEB_HSTS_HOST).toBe(
      `\${${HOSTED_STACKS.demo.webNameVariable}:?start via pnpm stack:demo:update}`,
    );
    expect(production.services.web.environment.WEBARCHI_WEB_HSTS_HOST).toBe(
      `\${${HOSTED_STACKS.production.webNameVariable}:?start via pnpm stack:prod:update}`,
    );
  });
});

describe('the health check of the demo', () => {
  it("names the demo's web in its lines", () => {
    const result = checkWebAnswers({
      page: new Error('ECONNREFUSED'),
      health: new Error('ECONNREFUSED'),
      url: hostedWeb('demo').url,
    });
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      'FAIL the web does not answer https://127.0.0.1:5276/: ECONNREFUSED',
    );
  });
});

describe('the actions of the demo stack (scripts/stack.mjs)', () => {
  // The only commands on the PATH: `docker` and `git` that fail, and note every call in a file of
  // their own, also when the caller ignores their output. Every case below must stop before
  // either, so the file must not exist after it.
  let bin;
  let called;
  beforeAll(() => {
    bin = mkdtempSync(join(tmpdir(), 'webarchi-demo-bin-'));
    called = join(bin, 'called');
    for (const command of ['docker', 'git']) {
      writeFileSync(
        join(bin, command),
        `#!/bin/sh\necho "stand-in ${command} $*" >> "${called}"\nexit 97\n`,
      );
      chmodSync(join(bin, command), 0o755);
    }
  });
  afterAll(() => {
    rmSync(bin, { recursive: true, force: true });
  });
  const run = (args, env = {}) => {
    rmSync(called, { force: true });
    const result = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/stack.mjs'), 'demo', ...args],
      { encoding: 'utf8', env: { PATH: bin, HOME: process.env.HOME, ...env } },
    );
    expect(existsSync(called) ? readFileSync(called, 'utf8') : '').toBe('');
    return result;
  };

  it('has the package scripts that the environment calls, and production none of its own', () => {
    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    const demoScripts = Object.keys(scripts).filter((name) => name.startsWith('stack:demo:'));
    expect(demoScripts.sort()).toEqual([
      'stack:demo:clear-limits',
      'stack:demo:reset',
      'stack:demo:status',
      'stack:demo:stop',
      'stack:demo:up',
      'stack:demo:update',
    ]);
    for (const name of demoScripts) {
      expect(scripts[name]).toBe(`node scripts/stack.mjs demo ${name.slice('stack:demo:'.length)}`);
    }
    for (const action of ['reset', 'down', 'destroy']) {
      expect(scripts[`stack:prod:${action}`]).toBeUndefined();
    }
  });

  it.each(['down', 'destroy', 'backup', 'certificate'])('has no %s', (action) => {
    const result = run([action]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('demo <stop|status>');
  });

  it.each(['up', 'update', 'reset'])(
    'refuses the profile empty on %s before anything changes, without the stack lock',
    (action) => {
      const result = run([action, '--profile', 'empty']);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('always installs the profile demo');
      expect(result.stderr).not.toContain('stack-lock');
    },
  );

  it.each(['update', 'reset'])(
    'takes the stack lock on %s on a machine that has one, as a test run syncs the shared clone',
    (action) => {
      const result = run([action], { STACK_LOCK_DIR: '/nonexistent' });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('pnpm stack:session');
    },
  );

  it.each(['update', 'reset'])('refuses another HealthyData branch than main on %s', (action) => {
    const result = run([action], { WEBARCHI_HEALTHYDATA_REF: 'feat/other' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('the demo stack always follows main');
  });
});
