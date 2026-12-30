// The web's nginx settings from its environment (infra/docker/web-config.sh): the one HSTS host,
// the trusted proxies whose X-Forwarded-For nginx's real_ip module takes (the brief of
// 2026-11-02 for Caddy on the host), the sites that may show the web in a frame, and the rate of the
// session routes (#303), with the values of the stacks' compose files; and what apps/web/nginx.conf
// says of the headers of every answer, of that rate, and of the client that it counts, which is the
// one of the app-api's own limits (#296). Which values the last two settings take is
// tested in web-edge-settings.test.mjs. What nginx then does with all of it is the smoke suite's:
// its steps on the trusted proxy, on the security headers, and on the calls of the session routes.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { clientOf } from '../../apps/app-api/src/access/client-address.ts';
import { composeBlock, composeService, composeValue, unquote } from './compose-text.mjs';
import { nginxDirectives } from './nginx-text.mjs';

const SCRIPT = fileURLToPath(new URL('../../infra/docker/web-config.sh', import.meta.url));
const read = (/** @type {string} */ path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe("the web's nginx settings (infra/docker/web-config.sh)", () => {
  /** @type {string} */
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-web-config-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const run = (/** @type {Record<string, string>} */ env) =>
    spawnSync('sh', [SCRIPT, dir], {
      env: { PATH: process.env.PATH, ...env },
      encoding: 'utf8',
    });
  /** The directives of a written file, without its comment. */
  const directives = (/** @type {string} */ name) =>
    readFileSync(join(dir, name), 'utf8')
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'));

  it('trusts no proxy without WEBARCHI_WEB_TRUSTED_PROXY: every X-Forwarded-For is ignored', () => {
    const result = run({});
    expect(result.status, result.stderr).toBe(0);
    expect(directives('real-ip.conf')).toEqual([]);
    expect(directives('hsts-hosts.conf')).toEqual([]);
  });

  it("takes the client's address from X-Forwarded-For of the trusted proxies only, the rightmost untrusted", () => {
    expect(run({ WEBARCHI_WEB_TRUSTED_PROXY: '192.0.2.1' }).status).toBe(0);
    expect(directives('real-ip.conf')).toEqual([
      'set_real_ip_from 192.0.2.1;',
      'real_ip_header X-Forwarded-For;',
      'real_ip_recursive on;',
    ]);
    expect(
      run({ WEBARCHI_WEB_TRUSTED_PROXY: ' 127.0.0.1, 10.0.0.0/8,fd00:1234::/32 ' }).status,
    ).toBe(0);
    expect(directives('real-ip.conf')).toEqual([
      'set_real_ip_from 127.0.0.1;',
      'set_real_ip_from 10.0.0.0/8;',
      'set_real_ip_from fd00:1234::/32;',
      'real_ip_header X-Forwarded-For;',
      'real_ip_recursive on;',
    ]);
  });

  it('refuses anything but addresses and CIDR ranges, and writes nothing then', () => {
    for (const value of [
      'caddy',
      '10.0.0.0/8x',
      '192.0.2.0/',
      '8',
      '192.0.2.1; include /x',
      '/8',
      // Catch-all ranges, which would make every client a proxy.
      '0.0.0.0/0',
      '10.0.0.0/7',
      '::/0',
      'fd00::/15',
      // Glob characters, which never expand to names.
      '*',
      '10.0.0.?',
      // A space inside an entry, a comma forgotten, is never joined into another address.
      '192.0.2.1 0',
      '10.231.18.1 10.231.18.2',
    ]) {
      const result = run({ WEBARCHI_WEB_TRUSTED_PROXY: value });
      expect(result.status, value).toBe(2);
      expect(result.stderr, value).toContain('WEBARCHI_WEB_TRUSTED_PROXY');
      expect(existsSync(join(dir, 'real-ip.conf')), value).toBe(false);
    }
  });

  it('writes the one HSTS host with its age, and refuses a host that is no DNS name', () => {
    expect(run({ WEBARCHI_WEB_HSTS_HOST: 'preview.example.org' }).status).toBe(0);
    expect(directives('hsts-hosts.conf')).toEqual(['preview.example.org "max-age=86400";']);
    expect(run({ WEBARCHI_WEB_HSTS_HOST: 'a b' }).status).toBe(2);
    expect(run({ WEBARCHI_WEB_HSTS_MAX_AGE: 'a day' }).status).toBe(2);
  });

  it('names the sites that may show the web in a frame, and none without the setting (#303)', () => {
    expect(run({}).status).toBe(0);
    expect(directives('frame-ancestors.conf')).toEqual([`default "'none'";`]);
    expect(run({ WEBARCHI_WEB_FRAME_ANCESTORS: ' , ' }).status).toBe(0);
    expect(directives('frame-ancestors.conf')).toEqual([`default "'none'";`]);
    expect(
      run({
        WEBARCHI_WEB_FRAME_ANCESTORS: 'https://portal.example.org, https://a.example.org:8443',
      }).status,
    ).toBe(0);
    expect(directives('frame-ancestors.conf')).toEqual([
      'default "https://portal.example.org https://a.example.org:8443";',
    ]);
  });

  it('writes the rate of the session routes, and ten seconds of it as what may come at once (#303)', () => {
    expect(run({}).status).toBe(0);
    expect(directives('session-zone.conf')).toEqual([
      'limit_req_zone $session_client zone=webarchi_session:10m rate=10r/s;',
    ]);
    expect(directives('session-limit.conf')).toEqual([
      'limit_req zone=webarchi_session burst=100 nodelay;',
    ]);
    expect(run({ WEBARCHI_WEB_SESSION_RATE: '250' }).status).toBe(0);
    expect(directives('session-zone.conf')).toEqual([
      'limit_req_zone $session_client zone=webarchi_session:10m rate=250r/s;',
    ]);
    expect(directives('session-limit.conf')).toEqual([
      'limit_req zone=webarchi_session burst=2500 nodelay;',
    ]);
  });

  it('writes nothing at all when one of its settings is refused, so that the web does not start', () => {
    for (const env of [
      { WEBARCHI_WEB_FRAME_ANCESTORS: '*' },
      { WEBARCHI_WEB_SESSION_RATE: '0' },
      { WEBARCHI_WEB_TRUSTED_PROXY: 'caddy' },
    ]) {
      expect(run(env).status, JSON.stringify(env)).toBe(2);
      expect(readdirSync(dir), JSON.stringify(env)).toEqual([]);
    }
  });

  it("logs a request's path without its query, its time, the app-api's time, and its Server-Timing (#113)", () => {
    const conf = read('apps/web/nginx.conf');
    const format = /log_format webarchi ([^;]+);/.exec(conf)?.[1] ?? '';
    for (const field of [
      '"$request_method $uri $server_protocol"',
      '"$http_x_forwarded_for"',
      'request_time=$request_time',
      'upstream_time=$upstream_response_time',
      'server_timing="$upstream_http_server_timing"',
    ]) {
      expect(format).toContain(field);
    }
    // The query may hold a sign-in's code or a search's text.
    expect(format).not.toContain('$request ');
    expect(format).not.toContain('$args');
    expect(conf).toContain('access_log /var/log/nginx/access.log webarchi;');
    // The health check's server, called every 5 s, logs nothing.
    expect(/listen 127\.0\.0\.1:80;[^}]*access_log off;/.exec(conf)).not.toBeNull();
  });

  it("is what both stacks' webs run at start, with the smoke stack's loopback and the preview's own setting", () => {
    expect(read('apps/web/Dockerfile')).toContain(
      'COPY infra/docker/web-config.sh /pki/web-config.sh',
    );
    expect(read('infra/docker/web-entrypoint.sh')).toContain(
      'SETTINGS=/run/webarchi\nmkdir -p "$SETTINGS"\n/bin/sh /pki/web-config.sh "$SETTINGS"\n',
    );
    expect(read('apps/web/nginx.conf')).toContain('include /run/webarchi/real-ip.conf;');
    const smoke = read('infra/docker/docker-compose.test.yml');
    expect(composeValue(composeService(smoke, 'web') ?? '', 'WEBARCHI_WEB_TRUSTED_PROXY')).toBe(
      '127.0.0.1',
    );
    // The preview takes its proxies from the installation's own settings, outside Git; for a proxy
    // on the host, net-web's gateway, the first address of the subnet.
    const preview = read('infra/docker/docker-compose.preview.yml');
    expect(composeValue(composeService(preview, 'web') ?? '', 'WEBARCHI_WEB_TRUSTED_PROXY')).toBe(
      '${WEBARCHI_WEB_TRUSTED_PROXY:-}',
    );
    const subnet = unquote(composeValue(composeBlock(preview, '  net-web:') ?? '', '- subnet'));
    expect(subnet).toMatch(/^10\.231\.\d+\.0\/24$/);
    // The gateway that the Docker README tells a proxy on the host to trust is that subnet's first.
    const documented = /`(10\.231\.\d+\.\d+)` with this compose file/.exec(
      read('infra/docker/README.md'),
    )?.[1];
    expect(documented).toBe(subnet?.replace(/\.0\/24$/, '.1'));
  });

  it.each([
    ['production', 'docker-compose.production.yml', 'PRODUCTION', 'prod', 5275],
    ['demo', 'docker-compose.demo.yml', 'DEMO', 'demo', 5276],
  ])(
    "trusts the %s stack's gateway, where the reverse proxy on its host comes from (issues #137, #286)",
    (_name, file, variable, script, port) => {
      const production = read(`infra/docker/${file}`);
      const web = composeService(production, 'web') ?? '';
      const subnet = unquote(
        composeValue(composeBlock(production, '  net-web:') ?? '', '- subnet'),
      );
      expect(subnet).toMatch(/^10\.231\.\d+\.0\/24$/);
      expect(composeValue(web, 'WEBARCHI_WEB_TRUSTED_PROXY')).toBe(
        subnet?.replace(/\.0\/24$/, '.1'),
      );
      // nginx's own address is the one the app-api trusts, in the same subnet.
      const address = composeValue(web, 'ipv4_address');
      expect(address).toBe(subnet?.replace(/\.0\/24$/, '.10'));
      expect(
        composeValue(composeService(production, 'app-api') ?? '', 'WEBARCHI_APP_API_TRUST_PROXY'),
      ).toBe(address);
      // A year of HSTS for the public name alone, as the plan sets for production; the gate the
      // trust rests on is the loopback interface, the one place the web publishes.
      expect(composeValue(web, 'WEBARCHI_WEB_HSTS_HOST')).toBe(
        `\${WEBARCHI_${variable}_WEB_NAME:?start via pnpm stack:${script}:update}`,
      );
      expect(composeValue(web, 'WEBARCHI_WEB_HSTS_MAX_AGE')).toBe('31536000');
      expect(composeBlock(web, '    ports:')?.trim()).toBe(`- '127.0.0.1:${port}:443'`);
    },
  );
});

describe("the headers of the web's answers (apps/web/nginx.conf, #303)", () => {
  const conf = nginxDirectives(read('apps/web/nginx.conf'));
  const named = (/** @type {string} */ name) => conf.filter((directive) => directive.name === name);
  /** The values of a map by their keys, of the variable that it makes. */
  const mapped = (/** @type {string} */ variable) =>
    Object.fromEntries(
      conf
        .filter(
          ({ within }) => within.at(-1)?.name === 'map' && within.at(-1)?.args[1] === variable,
        )
        .map(({ name, args }) => [name, args[0] ?? '']),
    );
  /** What the map of a variable is made from. */
  const source = (/** @type {string} */ variable) =>
    named('map').find(({ args }) => args[1] === variable)?.args[0];
  /**
   * The directives of a policy, each with its sources. None stands twice: a browser would take the
   * first and pass over the second.
   */
  const policy = (/** @type {string} */ text) => {
    const directives = text.split(';').map((directive) => {
      const [name = '', ...sources] = directive.trim().split(/\s+/);
      return /** @type {const} */ ([name, sources]);
    });
    const names = directives.map(([name]) => name);
    expect(names).toEqual([...new Set(names)]);
    return Object.fromEntries(directives);
  };

  it('are set for the whole server and in no location, which would inherit none of them', () => {
    const headers = named('add_header');
    for (const { args, within } of headers) {
      expect(
        within.map(({ name }) => name),
        args.join(' '),
      ).toEqual(['server']);
    }
    expect(headers.map(({ args }) => args)).toEqual([
      ['Strict-Transport-Security', '$hsts', 'always'],
      ['Content-Security-Policy', '$content_security_policy', 'always'],
      ['X-Content-Type-Options', 'nosniff', 'always'],
      ['Referrer-Policy', 'same-origin', 'always'],
      // An error is not kept, and an answer of the app-api says it itself.
      ['Cache-Control', '$cache_control'],
      ['Retry-After', '$session_retry_after', 'always'],
    ]);
    // The same server serves everything; the other one is the container's health check on its own
    // loopback.
    const servers = named('server');
    expect(servers).toHaveLength(2);
    expect(new Set(headers.map(({ within }) => within[0]))).toEqual(new Set([servers[0]]));
  });

  it('say how long to keep a file and to come back over TLS, and neither with the redirect from plain HTTP', () => {
    // `$https` is `on`, or empty for a request that came without TLS.
    expect(source('$hsts')).toBe('$https');
    expect(mapped('$hsts')).toEqual({ default: '', on: '$hsts_of_host' });
    expect(source('$hsts_of_host')).toBe('$host');
    expect(mapped('$hsts_of_host')).toEqual({
      default: '',
      include: '/run/webarchi/hsts-hosts.conf',
    });
    expect(source('$cache_control')).toBe('$https $uri');
    // In this order, as the first pattern that fits counts.
    expect(Object.entries(mapped('$cache_control'))).toEqual([
      ['default', ''],
      ['~^on /api/', ''],
      ['~^on /assets/', 'public, max-age=31536000, immutable'],
      ['~^on ', 'no-cache'],
    ]);
  });

  it("hold a page to the web's own files, and leave who may frame it to the installation", () => {
    const { '': page = '', default: own = '' } = mapped('$content_security_policy');
    const { 'style-src': styles = [], ...rest } = policy(page);
    expect(rest).toEqual({
      'default-src': ["'none'"],
      'script-src': ["'self'"],
      'img-src': ["'self'", 'data:', 'blob:'],
      'connect-src': ["'self'"],
      'object-src': ["'none'"],
      'worker-src': ["'none'"],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
      'frame-ancestors': ['$frame_ancestors'],
    });
    // Beside its files, two styles by their hashes (apps/web/test/contentSecurityPolicy.test.tsx).
    expect(styles[0]).toBe("'self'");
    expect(styles.slice(1).map((source) => source.slice(0, 8))).toEqual(["'sha256-", "'sha256-"]);
    expect(page).not.toContain('unsafe-');
    // An answer with a policy of its own keeps it, and gets only the rule on frames beside it.
    expect(policy(own)).toEqual({ 'frame-ancestors': ['$frame_ancestors'] });
    expect(source('$content_security_policy')).toBe('$upstream_http_content_security_policy');
    expect(
      named('include').map(({ args, within }) => [args[0], within.at(-1)?.args[1]]),
    ).toContainEqual(['/run/webarchi/frame-ancestors.conf', '$frame_ancestors']);
    // Their own nosniff goes, as nginx sends one with every answer.
    expect(named('proxy_hide_header').map(({ args }) => args)).toEqual([
      ['X-Content-Type-Options'],
    ]);
  });

  it('leave the licences to themselves: text of their own location, without the application', () => {
    const licences = conf.filter(
      ({ within }) =>
        within.at(-1)?.name === 'location' && within.at(-1)?.args.join(' ') === '/licences/',
    );
    expect(licences.map(({ name, args }) => [name, ...args])).toEqual([
      // No type by a file's name, so that LICENSE and a `.md` are text as the rest is (#666).
      ['types'],
      ['default_type', 'text/plain'],
      ['charset', 'utf-8'],
      ['gzip_types', 'text/plain'],
      ['try_files', '$uri', '=404'],
    ]);
  });

  it('limit the calls of the session routes alone, and never the read or the end of a session', () => {
    const limited = named('include').filter(({ args }) => args[0]?.endsWith('session-limit.conf'));
    expect(limited.map(({ within }) => within.map(({ args }) => args.join(' ')))).toEqual([
      ['', '/api/', '/api/session'],
    ]);
    expect(source('$session_client')).toBe('$request_method $uri');
    expect(mapped('$session_client')).toEqual({
      default: '$client_network',
      'GET /api/session': '',
      'DELETE /api/session': '',
      'POST /api/session/end-all': '',
    });
    // The zone stands outside the servers, as nginx has it.
    expect(
      named('include').find(({ args }) => args[0]?.endsWith('session-zone.conf'))?.within,
    ).toEqual([]);
  });

  /** What nginx counts an address by, which it has as bytes: the first pattern that fits. */
  const counted = (/** @type {readonly number[]} */ ...bytes) => {
    const { default: otherwise, ...patterns } = mapped('$client_network');
    expect(otherwise).toBe('$binary_remote_addr');
    const address = String.fromCharCode(...bytes);
    for (const [pattern, value] of Object.entries(patterns)) {
      const found = new RegExp(pattern.replace(/^~/, '')).exec(address);
      if (found !== null) {
        return [...(found.groups?.[value.slice(1)] ?? '')].map((byte) => byte.charCodeAt(0));
      }
    }
    return bytes;
  };

  it('count a client of the session routes by its IPv4 address or the first 48 bits of its IPv6 one', () => {
    expect(source('$client_network')).toBe('$binary_remote_addr');
    expect(counted(203, 0, 113, 10)).toEqual([203, 0, 113, 10]);
    // 2001:db8:a0a::/48, whose bytes 0x0a are line feeds to a pattern, and one byte beside it.
    const network = [0x20, 0x01, 0x0d, 0xb8, 0x0a, 0x0a];
    expect(counted(...network, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1)).toEqual(network);
    expect(counted(...network, 0, 0x0a, 0x0a, 0xff, 0x80, 0x0a, 0, 0x0d, 0xff, 0x0a)).toEqual(
      network,
    );
    const next = [...network.slice(0, 5), 0x0b];
    expect(counted(...next, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1)).toEqual(next);
    // ::ffff:203.0.113.10 is that IPv4 address, and ::1 no such one.
    const zeros = [0, 0, 0, 0, 0, 0];
    expect(counted(...zeros, 0, 0, 0, 0, 0xff, 0xff, 203, 0, 113, 10)).toEqual([203, 0, 113, 10]);
    expect(counted(...zeros, 0, 0, 0, 0, 0xff, 0xff, 10, 10, 10, 10)).toEqual([10, 10, 10, 10]);
    expect(counted(...zeros, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1)).toEqual(zeros);
  });

  it("count the same client as the app-api's own limits, however an address is written (#296)", () => {
    // Each list is one client: the addresses as the app-api gets them, and the bytes that nginx has
    // of them. Written out by hand, so that neither side's reading of an address is the measure.
    /** @type {readonly (readonly (readonly [written: string, bytes: string])[])[]} */
    const clients = [
      [
        ['203.0.113.10', 'cb00710a'],
        ['::ffff:203.0.113.10', '00000000000000000000ffffcb00710a'],
        ['::FFFF:CB00:710A', '00000000000000000000ffffcb00710a'],
        ['0:0:0:0:0:ffff:cb00:710a', '00000000000000000000ffffcb00710a'],
      ],
      [
        ['203.0.113.11', 'cb00710b'],
        ['::ffff:203.0.113.11', '00000000000000000000ffffcb00710b'],
      ],
      [
        ['2001:db8:a0a::1', '20010db80a0a00000000000000000001'],
        ['2001:DB8:A0A:0:0:0:0:1', '20010db80a0a00000000000000000001'],
        ['2001:0db8:0a0a:0a0a:0a0a:0a0a:0a0a:0a0a', '20010db80a0a0a0a0a0a0a0a0a0a0a0a'],
        ['2001:db8:a0a:ffff:ffff:ffff:ffff:ffff', '20010db80a0affffffffffffffffffff'],
        ['2001:db8:a0a:1:2:3:192.0.2.1', '20010db80a0a000100020003c0000201'],
      ],
      [['2001:db8:a0b::1', '20010db80a0b00000000000000000001']],
      [['2001:db8:a09:ffff:ffff:ffff:ffff:ffff', '20010db80a09ffffffffffffffffffff']],
      // The network of ::1, which begins as an IPv4 address in the form of an IPv6 one does.
      [
        ['::1', '00000000000000000000000000000001'],
        ['::203.0.113.10', '000000000000000000000000cb00710a'],
        ['::fffe:203.0.113.10', '00000000000000000000fffecb00710a'],
        ['::1:ffff:cb00:710a', '00000000000000000001ffffcb00710a'],
      ],
      [['64:ff9b::203.0.113.10', '0064ff9b0000000000000000cb00710a']],
    ];
    const addresses = clients.flat();
    const written = clients.map((client) => client.map(([address]) => address));
    /** The addresses that have the same key, in the order of the first of them. */
    const grouped = (/** @type {(address: string, bytes: string) => string} */ keyOf) => {
      /** @type {Map<string, string[]>} */
      const groups = new Map();
      for (const [address, bytes] of addresses) {
        const key = keyOf(address, bytes);
        groups.set(key, [...(groups.get(key) ?? []), address]);
      }
      return [...groups.values()];
    };
    expect(grouped((address) => clientOf(address))).toEqual(written);
    expect(grouped((_, bytes) => counted(...Buffer.from(bytes, 'hex')).join('.'))).toEqual(written);
  });

  it("answer a refused call of the session routes in the app-api's error shape", () => {
    const inSession = conf.filter(({ within }) => within.at(-1)?.args[0] === '/api/session');
    expect(inSession.map(({ name, args }) => [name, ...args])).toEqual([
      ['include', '/run/webarchi/session-limit.conf'],
      ['limit_req_status', '429'],
      ['limit_req_log_level', 'warn'],
      ['error_page', '429', '@too_many_attempts'],
      ['proxy_pass', '$app_api'],
    ]);
    const [answer] = named('return').filter(
      ({ within }) => within.at(-1)?.args[0] === '@too_many_attempts',
    );
    expect(answer?.args[0]).toBe('429');
    // The error shape of the app-api (apps/app-api/src/errors.ts); its values are nginx's own
    // variables, of which only the path is the client's, and only plain characters of it.
    expect(JSON.parse(answer?.args[1] ?? '')).toEqual({
      statusCode: 429,
      code: 'TooManyAttempts',
      message: 'Too many attempts; try again later',
      method: '$request_method',
      path: '$refused_path',
      timestamp: '$time_iso8601',
    });
    const { default: otherwise, ...plain } = mapped('$refused_path');
    expect(otherwise).toBe('/api/session');
    const [pattern = ''] = Object.keys(plain);
    const path = new RegExp(pattern.replace(/^~/, ''));
    expect('/api/session/oidc/start').toMatch(path);
    expect('/api/session/end-all').toMatch(path);
    expect('/api/session/","code":"x').not.toMatch(path);
    expect('/api/session/\\').not.toMatch(path);
    expect(mapped('$session_retry_after')).toEqual({ default: '', REJECTED: '1' });
  });
});
