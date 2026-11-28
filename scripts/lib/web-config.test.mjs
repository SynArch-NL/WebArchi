// The web's nginx settings from its environment (infra/docker/web-config.sh): the one HSTS host,
// and the trusted proxies whose X-Forwarded-For nginx's real_ip module takes (the brief of
// 2026-11-02 for Caddy on the host), with the values of both stacks' compose files. What nginx then
// does with them is the smoke suite's step "web takes the client address from the X-Forwarded-For
// of a trusted proxy only".

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { composeBlock, composeService, composeValue, unquote } from './compose-text.mjs';

const SCRIPT = fileURLToPath(new URL('../../infra/docker/web-config.sh', import.meta.url));
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe("the web's nginx settings (infra/docker/web-config.sh)", () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-web-config-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const run = (env) =>
    spawnSync('sh', [SCRIPT, dir], {
      env: { PATH: process.env.PATH, ...env },
      encoding: 'utf8',
    });
  /** The directives of a written file, without its comment. */
  const directives = (name) =>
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
      '10.0.0.0/',
      '8',
      '10.0.0.1; include /x',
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
      '10.0.0.1 0',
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

  it('compresses no answer that renders text of the request beside a model (BREACH, #252)', () => {
    const conf = read('apps/web/nginx.conf');
    const api = /location \/api\/ \{([\s\S]*?)\n {2}\}/.exec(conf)?.[1] ?? '';
    // nginx's `~` matches as written, `~*` in any case; both patterns are plain enough for JS.
    const rule = (variable) => {
      const found = new RegExp(
        `if \\(\\$${variable} (~\\*?) "([^"]+)"\\) \\{\\s*gzip off;\\s*\\}`,
      ).exec(api);
      expect(found, variable).not.toBeNull();
      return new RegExp(found?.[2] ?? '$^', found?.[1] === '~*' ? 'i' : '');
    };
    const uri = rule('uri');
    expect(uri.test('/api/models/m1/views/v1/label-preview')).toBe(true);
    expect(uri.test('/api/models/m1/tree/f1/label-preview')).toBe(true);
    expect(uri.test('/api/models/m1/views/v1')).toBe(false);
    expect(uri.test('/api/models/m1/tree')).toBe(false);
    const args = rule('args');
    for (const query of [
      'format=exchange&dc.title=x',
      'dc.title=x',
      'format=exchange&DC.title=x',
      'dc%2Etitle=x',
      'dc%2etitle=x',
    ]) {
      expect(args.test(query), query).toBe(true);
    }
    for (const query of ['format=exchange', 'xdc.title=x', 'format=exchange&lang=dc', '']) {
      expect(args.test(query), query).toBe(false);
    }
  });

  it("is what both stacks' webs run at start, with the smoke stack's loopback and the preview's own setting", () => {
    expect(read('apps/web/Dockerfile')).toContain(
      'COPY infra/docker/web-config.sh /pki/web-config.sh',
    );
    expect(read('infra/docker/web-entrypoint.sh')).toContain(
      '/bin/sh /pki/web-config.sh /etc/nginx',
    );
    expect(read('apps/web/nginx.conf')).toContain('include /etc/nginx/real-ip.conf;');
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

  it("trusts the production stack's gateway, where the reverse proxy on its host comes from (issue #137)", () => {
    const production = read('infra/docker/docker-compose.production.yml');
    const web = composeService(production, 'web') ?? '';
    const subnet = unquote(composeValue(composeBlock(production, '  net-web:') ?? '', '- subnet'));
    expect(subnet).toMatch(/^10\.231\.\d+\.0\/24$/);
    expect(composeValue(web, 'WEBARCHI_WEB_TRUSTED_PROXY')).toBe(subnet?.replace(/\.0\/24$/, '.1'));
    // nginx's own address is the one the app-api trusts, in the same subnet.
    const address = composeValue(web, 'ipv4_address');
    expect(address).toBe(subnet?.replace(/\.0\/24$/, '.10'));
    expect(
      composeValue(composeService(production, 'app-api') ?? '', 'WEBARCHI_APP_API_TRUST_PROXY'),
    ).toBe(address);
    // A year of HSTS for the public name alone, as the plan sets for production; the gate the
    // trust rests on is the loopback interface, the one place the web publishes.
    expect(composeValue(web, 'WEBARCHI_WEB_HSTS_HOST')).toBe(
      '${WEBARCHI_PRODUCTION_WEB_NAME:?start via pnpm stack:prod:update}',
    );
    expect(composeValue(web, 'WEBARCHI_WEB_HSTS_MAX_AGE')).toBe('31536000');
    expect(composeBlock(web, '    ports:')?.trim()).toBe("- '127.0.0.1:5275:443'");
  });
});
