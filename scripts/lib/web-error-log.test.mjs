// nginx's error log without the queries of its requests (#352; infra/docker/web-error-log.sh). The
// lines are those that the web image's nginx (1.30) wrote for each case, observed with its own
// BusyBox awk behind the filter, here with their queries put back: a request body buffered to a
// temporary file, over HTTP/1.1 and HTTP/2; a body above `client_max_body_size`; an upstream that
// refuses the connection, and one that does not answer in time; an answer buffered to a temporary
// file. That the running web passes its error log through the filter is the smoke suite's step
// "the web's error log and both request logs hold an import without its query".

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../infra/docker/web-error-log.sh', import.meta.url));
const read = (/** @type {string} */ path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The lines that the filter writes of the given lines. */
const filtered = (/** @type {readonly string[]} */ lines) => {
  const result = spawnSync('sh', [SCRIPT], {
    input: lines.map((line) => `${line}\n`).join(''),
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.split('\n').slice(0, -1);
};

const AT = '2026/12/08 05:28:14';
const CLIENT = 'client: 10.231.17.1, server: _';
const UPSTREAM = 'http://10.231.17.3:3200';

describe("nginx's error log without the queries of its requests (infra/docker/web-error-log.sh)", () => {
  it('cuts the query from the request line and the upstream address of every case nginx logs', () => {
    const cases = [
      [
        `${AT} [warn] 29#29: *1 a client request body is buffered to a temporary file /var/cache/nginx/client_temp/0000000001, ${CLIENT}, request: "POST /api/models/import?fileName=Text-of-the-file.archimate HTTP/1.1", host: "localhost:5274"`,
        `${AT} [warn] 29#29: *1 a client request body is buffered to a temporary file /var/cache/nginx/client_temp/0000000001, ${CLIENT}, request: "POST /api/models/import HTTP/1.1", host: "localhost:5274"`,
      ],
      [
        `${AT} [warn] 29#29: *1 a client request body is buffered to a temporary file /var/cache/nginx/client_temp/0000000002, ${CLIENT}, request: "POST /api/templates/import?fileName=Text-of-the-template.zip HTTP/2.0", host: "localhost:5274"`,
        `${AT} [warn] 29#29: *1 a client request body is buffered to a temporary file /var/cache/nginx/client_temp/0000000002, ${CLIENT}, request: "POST /api/templates/import HTTP/2.0", host: "localhost:5274"`,
      ],
      [
        `${AT} [error] 31#31: *7 client intended to send too large body: 40000000 bytes, ${CLIENT}, request: "POST /api/models/import?fileName=Text-of-the-large-file.archimate HTTP/1.1", host: "localhost:5274"`,
        `${AT} [error] 31#31: *7 client intended to send too large body: 40000000 bytes, ${CLIENT}, request: "POST /api/models/import HTTP/1.1", host: "localhost:5274"`,
      ],
      [
        `${AT} [error] 32#32: *8 connect() failed (111: Connection refused) while connecting to upstream, ${CLIENT}, request: "GET /api/session/oidc/callback?code=Text-of-the-code&state=Text-of-the-state HTTP/2.0", upstream: "${UPSTREAM}/api/session/oidc/callback?code=Text-of-the-code&state=Text-of-the-state", host: "localhost:5274"`,
        `${AT} [error] 32#32: *8 connect() failed (111: Connection refused) while connecting to upstream, ${CLIENT}, request: "GET /api/session/oidc/callback HTTP/2.0", upstream: "${UPSTREAM}/api/session/oidc/callback", host: "localhost:5274"`,
      ],
      [
        `${AT} [error] 30#30: *4 upstream timed out (110: Operation timed out) while reading response header from upstream, ${CLIENT}, request: "GET /api/users?query=Text-of-the-search HTTP/1.1", upstream: "${UPSTREAM}/api/users?query=Text-of-the-search", host: "localhost:5274"`,
        `${AT} [error] 30#30: *4 upstream timed out (110: Operation timed out) while reading response header from upstream, ${CLIENT}, request: "GET /api/users HTTP/1.1", upstream: "${UPSTREAM}/api/users", host: "localhost:5274"`,
      ],
      [
        `${AT} [warn] 31#31: *6 an upstream response is buffered to a temporary file /var/cache/nginx/proxy_temp/2/00/0000000002 while reading upstream, ${CLIENT}, request: "GET /api/models/m1/export?format=exchange&language=Text-of-the-language HTTP/1.1", upstream: "${UPSTREAM}/api/models/m1/export?format=exchange&language=Text-of-the-language", host: "localhost:5274"`,
        `${AT} [warn] 31#31: *6 an upstream response is buffered to a temporary file /var/cache/nginx/proxy_temp/2/00/0000000002 while reading upstream, ${CLIENT}, request: "GET /api/models/m1/export HTTP/1.1", upstream: "${UPSTREAM}/api/models/m1/export", host: "localhost:5274"`,
      ],
    ];
    expect(filtered(cases.map(([line]) => line ?? ''))).toEqual(cases.map(([, cut]) => cut));
  });

  it('cuts a query of any form, also one that nginx cut at its longest line', () => {
    const request = (/** @type {string} */ target) =>
      `${AT} [warn] 29#29: *1 a client request body is buffered to a temporary file /var/cache/nginx/client_temp/0000000001, ${CLIENT}, request: "POST ${target}`;
    expect(
      filtered([
        `${request('/api/models/import? HTTP/1.1')}", host: "localhost:5274"`,
        `${request('/api/models/import?fileName=a?b&c=%22d%22 HTTP/1.1')}", host: "localhost:5274"`,
        // A line longer than nginx's limit (2,048 bytes) ends where nginx cut it, without the
        // quotation mark that would close the request line.
        request(`/api/models/import?fileName=${'x'.repeat(2_048)}`),
      ]),
    ).toEqual([
      `${request('/api/models/import HTTP/1.1')}", host: "localhost:5274"`,
      `${request('/api/models/import HTTP/1.1')}", host: "localhost:5274"`,
      request('/api/models/import'),
    ]);
  });

  it('leaves every other line and field as nginx wrote it, the referrer included', () => {
    const lines = [
      `${AT} [notice] 7#7: start worker processes`,
      `${AT} [emerg] 7#7: "proxy_busy_buffers_size" must be less than the size of all "proxy_buffers" minus one buffer in /etc/nginx/nginx.conf:32`,
      `${AT} [error] 32#32: *8 connect() failed (111: Connection refused) while connecting to upstream, ${CLIENT}, request: "GET /api/health HTTP/1.1", upstream: "${UPSTREAM}/api/health", host: "localhost:5274"`,
      'wait-for-files: waiting for /certs/tls.crt',
      '',
    ];
    expect(filtered(lines)).toEqual(lines);
    // The page that the request came from, which nginx's access log keeps as well.
    expect(
      filtered([
        `${AT} [error] 32#32: *8 connect() failed (111: Connection refused) while connecting to upstream, ${CLIENT}, request: "GET /api/models?x=Text-of-the-query HTTP/1.1", upstream: "${UPSTREAM}/api/models?x=Text-of-the-query", host: "localhost:5274", referrer: "https://localhost:5274/?from=a-link"`,
      ]),
    ).toEqual([
      `${AT} [error] 32#32: *8 connect() failed (111: Connection refused) while connecting to upstream, ${CLIENT}, request: "GET /api/models HTTP/1.1", upstream: "${UPSTREAM}/api/models", host: "localhost:5274", referrer: "https://localhost:5274/?from=a-link"`,
    ]);
  });

  it('writes every line as soon as it has read it, while nginx keeps the pipe open', async () => {
    const child = spawn('sh', [SCRIPT], { stdio: ['pipe', 'pipe', 'inherit'] });
    /** @type {NodeJS.Timeout | undefined} */
    let timer;
    try {
      let out = '';
      child.stdout.setEncoding('utf8');
      const first = new Promise((resolve) => {
        child.stdout.on('data', (/** @type {string} */ chunk) => {
          out += chunk;
          if (out.includes('\n')) {
            resolve(out);
          }
        });
      });
      const late = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('the filter wrote nothing while its input stayed open'));
        }, 8_000);
      });
      child.stdin.write(`${AT} [warn] 29#29: *1 x, ${CLIENT}, request: "GET /a?b HTTP/1.1"\n`);
      // The pipe stays open: a filter that waited for its end, or for a full buffer, would write
      // nothing here.
      expect(await Promise.race([first, late])).toBe(
        `${AT} [warn] 29#29: *1 x, ${CLIENT}, request: "GET /a HTTP/1.1"\n`,
      );
    } finally {
      clearTimeout(timer);
      child.stdin.end();
      child.kill();
    }
  }, 15_000);

  it("is what the web's entrypoint puts between nginx's standard error and the container's", () => {
    expect(read('apps/web/Dockerfile')).toContain(
      'COPY infra/docker/web-error-log.sh /pki/web-error-log.sh',
    );
    const entrypoint = read('infra/docker/web-entrypoint.sh');
    expect(entrypoint).toContain('mkfifo -m 600 "$ERROR_LOG_PIPE"');
    expect(entrypoint).toContain('/bin/sh /pki/web-error-log.sh < "$ERROR_LOG_PIPE" >&2 &');
    // nginx, and the image's entrypoint before it, write their standard error into the pipe.
    expect(entrypoint).toMatch(/\nexec .*\/docker-entrypoint\.sh "\$@" 2>"\$ERROR_LOG_PIPE"\n$/);
  });
});
