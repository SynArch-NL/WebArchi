// The web as seen from its container: the calls that come through its loopback, the trusted proxy, and
// so under an address that a step chooses, and what its logs, and those of the app-api, hold of a
// call. The rate of the session routes per client, the client's address behind a proxy, and the lines
// of an import without its query.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { serviceContainer } from '../../../scripts/lib/healthydata.mjs';
import { assert } from '../../../scripts/lib/smoke-runner.mjs';
import { MODEL_FILES } from './models.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * The steps of how the web tells its clients apart: their rate, and their address.
 * @param {SmokeContext} context
 */
export async function webClientSteps({ step, webUrl, readBudgetMs, clients: { anonymous } }) {
  // The rate of the session routes (#303, ADR-0016), counted by the client: 10 a second and 100 at
  // once in the smoke stack, as wherever nothing else is set. The calls come from inside the web
  // container through its loopback, the trusted proxy, under addresses of this step's own
  // (203.0.113.20 to .23, and two IPv6 networks), so that the suites' calls from the host, and the
  // steps that name another client, keep their count.
  await step(
    'web refuses the calls of the session routes beyond its rate, per client',
    async () => {
      const web = serviceContainer('test', 'web');
      assert(web !== null, 'the smoke stack runs no web');
      /**
       * The answers to one call of each client in the list, one after another on one connection.
       * @param {string} method
       * @param {string} path
       * @param {readonly string[]} clients
       */
      const call = (method, path, clients) => {
        const output = execFileSync(
          'docker',
          ['exec', '--interactive', web, 'curl', '--config', '-'],
          {
            input: clients
              .map((client, index) =>
                [
                  `url = "https://127.0.0.1${path}?call=${index + 1}"`,
                  `request = "${method}"`,
                  `header = "X-Forwarded-For: ${client}"`,
                  String.raw`write-out = "\n%{http_code} %header{retry-after}\n"`,
                  'insecure',
                  'silent',
                ].join('\n'),
              )
              .join('\nnext\n'),
            encoding: 'utf8',
            timeout: 60_000,
          },
        );
        const lines = output.trimEnd().split('\n');
        assert(
          lines.length === 2 * clients.length,
          `${lines.length} lines of ${clients.length} calls`,
        );
        return clients.map((_, index) => {
          const [status = '', retryAfter = ''] = (lines[2 * index + 1] ?? '').split(' ');
          return { status, retryAfter, body: lines[2 * index] ?? '' };
        });
      };
      /**
       * @param {number} count
       * @param {string} client
       */
      const times = (count, client) => Array.from({ length: count }, () => client);
      const since = new Date(Date.now() - 2_000).toISOString();
      const answers = call('GET', '/api/session/methods', times(300, '203.0.113.20'));
      const refused = answers.filter(({ status }) => status === '429');
      assert(
        answers.slice(0, 100).every(({ status }) => status === '200'),
        'a call within the 100 at once was refused',
      );
      assert(refused.length > 0, `none of ${answers.length} calls was refused`);
      assert(
        answers.length === refused.length + answers.filter(({ status }) => status === '200').length,
        'a call was answered with neither 200 nor 429',
      );
      // The app-api's error shape, with the reason code that the sign-in screen knows.
      const { body = '', retryAfter } = refused[0] ?? {};
      const { timestamp, ...error } = JSON.parse(body);
      assert(
        JSON.stringify(error) ===
          JSON.stringify({
            statusCode: 429,
            code: 'TooManyAttempts',
            message: 'Too many attempts; try again later',
            method: 'GET',
            path: '/api/session/methods',
          }),
        `a refused call answered ${body}`,
      );
      assert(!Number.isNaN(Date.parse(timestamp)), `a refused call answered the time ${timestamp}`);
      assert(retryAfter === '1', `a refused call answered Retry-After: ${retryAfter}`);
      const [other] = call('GET', '/api/session/methods', ['203.0.113.21']);
      assert(other?.status === '200', `another client's call answered HTTP ${other?.status}`);
      // The client is the one of the app-api's own limits (#296): the first 48 bits of an IPv6 address,
      // whichever of its networks (/64) and addresses a call comes from.
      const network = call(
        'GET',
        '/api/session/methods',
        Array.from({ length: 300 }, (_, index) => `2001:db8:20:${(index + 1).toString(16)}::1`),
      ).filter(({ status }) => status === '429');
      assert(network.length > 0, 'none of 300 calls from one IPv6 network was refused');
      // And an IPv4 address, also in the form of an IPv6 one: a hundred calls of each are within the
      // rate, and both together are not.
      const forms = call('GET', '/api/session/methods', [
        ...times(100, '203.0.113.23'),
        ...times(100, '::ffff:203.0.113.23'),
      ]).filter(({ status }) => status === '429');
      assert(forms.length > 0, 'an IPv4 address in the form of an IPv6 one has a count of its own');
      const [neighbour] = call('GET', '/api/session/methods', ['2001:db8:21::1']);
      assert(
        neighbour?.status === '200',
        `another network's call answered HTTP ${neighbour?.status}`,
      );
      // Neither the read of a session nor its end is counted: a limit would take the screens of a user
      // who is signed in, or keep a session alive.
      for (const method of ['GET', 'DELETE']) {
        const passed = call(method, '/api/session', times(300, '203.0.113.22'));
        assert(
          passed.every(({ status }) => status === '401'),
          `a ${method} of the session was refused by the rate`,
        );
      }
      // Where an operator finds a refusal: nginx's error log names the client and the path, without the
      // query, and the access log the path with 429 and no time of the app-api.
      const deadline = Date.now() + 10_000;
      for (;;) {
        const logs = spawnSync('docker', ['logs', '--since', since, web], {
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
        });
        assert(logs.status === 0, `docker logs of the web failed: ${logs.stderr}`);
        const warned = logs.stderr
          .split('\n')
          .find((line) => line.includes('limiting requests') && line.includes('203.0.113.20'));
        const logged = logs.stdout
          .split('\n')
          .find((line) => line.startsWith('203.0.113.20 ') && line.includes('" 429 '));
        if (warned !== undefined && logged !== undefined) {
          assert(
            /\[warn\] .* by zone "webarchi_session", client: 203\.0\.113\.20, .*request: "GET \/api\/session\/methods HTTP\/2\.0"/.test(
              warned,
            ),
            `nginx's error log names a refusal as ${warned}`,
          );
          assert(
            logged.includes('"GET /api/session/methods HTTP/2.0"') &&
              logged.includes('upstream_time=- '),
            `nginx's access log names a refusal as ${logged}`,
          );
          break;
        }
        assert(Date.now() < deadline, "the web's logs name no refused call");
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      return `${refused.length} of ${answers.length} calls of one client refused, ${network.length} of 300 from one IPv6 network, and ${forms.length} of 200 from one IPv4 address in two forms; other clients, and 300 reads and ends of a session each, pass`;
    },
  );

  // The client's address behind a proxy (the brief of 2026-11-02 for Caddy on the host; infra/docker/
  // README.md, "The web"): nginx takes X-Forwarded-For only on a connection from a trusted proxy, and
  // then the rightmost address that is none of them. The smoke stack trusts the web container's own
  // loopback; the host's connections come from net-web's gateway, as a LAN client's would on the
  // preview. What the app-api saw is in its request log (Fastify's `req.remoteAddress`, the address
  // that its trusted proxy, nginx, handed on). Both logs hold a request by its path without its
  // query (#299; nginx's access log since #113), so the probe names itself in the path, of a route
  // that does not exist and that the app-api answers 404 to anyone; the query beside it is the one
  // that neither log may hold.
  await step(
    'web takes the client address from the X-Forwarded-For of a trusted proxy only',
    async () => {
      const web = serviceContainer('test', 'web');
      const appApi = serviceContainer('test', 'app-api');
      assert(web !== null && appApi !== null, 'the smoke stack runs no web or no app-api');
      const since = new Date(Date.now() - 2_000).toISOString();
      const probe = `xff-${Date.now().toString(36)}`;
      /** @param {string} suffix */
      const pathOf = (suffix) => `/api/no-such-route/${probe}-${suffix}`;
      const query = `text=${probe}-query`;
      const outside = await anonymous.fetch(`${webUrl}${pathOf('outside')}?${query}`, {
        headers: { 'x-forwarded-for': '203.0.113.9' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(
        outside.status === 404 && /** @type {any} */ (await outside.json()).code === 'NotFound',
        `the request from the host answered HTTP ${outside.status}, not the app-api's 404`,
      );
      /**
       * A request from inside the web container, through its loopback, the trusted proxy.
       * @param {string} forwarded
       * @param {string} suffix
       */
      const throughLoopback = (forwarded, suffix) =>
        execFileSync(
          'docker',
          [
            'exec',
            web,
            'curl',
            '--silent',
            '--insecure',
            '--output',
            '/dev/null',
            '--write-out',
            '%{http_code}',
            '--header',
            `X-Forwarded-For: ${forwarded}`,
            `https://127.0.0.1${pathOf(suffix)}?${query}`,
          ],
          { encoding: 'utf8', timeout: 30_000 },
        ).trim();
      // An address put in front of the client's counts for nothing.
      const inside = throughLoopback('198.51.100.7, 203.0.113.10', 'inside');
      assert(inside === '404', `the request through the web's loopback answered HTTP ${inside}`);
      // A trusted hop at the right end is passed over (real_ip_recursive): without it, 127.0.0.1.
      const hops = throughLoopback('203.0.113.11, 127.0.0.1', 'hops');
      assert(hops === '404', `the request with a trusted hop answered HTTP ${hops}`);
      /**
       * What a container logged since the probe began, on its standard output.
       * @param {string} container
       */
      const logOf = (container) =>
        execFileSync('docker', ['logs', '--since', since, container], {
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      /**
       * The address the app-api logged for the probe's request, once its log has it.
       * @param {string} suffix
       */
      const seen = async (suffix) => {
        const deadline = Date.now() + 10_000;
        for (;;) {
          for (const line of logOf(appApi).split('\n')) {
            if (line.includes(`${probe}-${suffix}`)) {
              try {
                const logged = JSON.parse(line).req;
                // The path alone: the line of the request holds nothing of its query.
                if (logged?.url === pathOf(suffix) && typeof logged.remoteAddress === 'string') {
                  return logged.remoteAddress;
                }
              } catch {
                // Not a JSON line of the request.
              }
            }
          }
          if (Date.now() > deadline) {
            throw new Error(`the app-api's log has no request of ${probe}-${suffix}`);
          }
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      };
      const fromHost = await seen('outside');
      const fromProxy = await seen('inside');
      const pastHop = await seen('hops');
      assert(
        !['203.0.113.9', '203.0.113.10', '203.0.113.11', '198.51.100.7'].includes(fromHost),
        `a forged X-Forwarded-For from the host counted: ${fromHost}`,
      );
      assert(
        fromProxy === '203.0.113.10',
        `through the trusted loopback the app-api saw ${fromProxy}, not 203.0.113.10`,
      );
      assert(
        pastHop === '203.0.113.11',
        `past a trusted hop the app-api saw ${pastHop}, not 203.0.113.11`,
      );
      // The probes are in both logs by their paths, and their query is in neither (#299): not in a
      // line of the app-api, and not in nginx's access log, which has a request once it has ended.
      /** @param {string} suffix */
      const inWebLog = (suffix) => logOf(web).includes(` ${pathOf(suffix)} `);
      for (const suffix of ['outside', 'inside', 'hops']) {
        const deadline = Date.now() + 10_000;
        while (!inWebLog(suffix)) {
          assert(Date.now() < deadline, `the web's log has no request of ${probe}-${suffix}`);
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
      assert(!logOf(web).includes(`${probe}-query`), "the web's log holds the query of a request");
      assert(
        !logOf(appApi).includes(`${probe}-query`),
        "the app-api's log holds the query of a request",
      );
      return `from the host ${fromHost}, the forged 203.0.113.9 ignored; through the trusted loopback 203.0.113.10, the 198.51.100.7 before it ignored; past the trusted hop 203.0.113.11; both logs hold the three requests by their paths, without the query`;
    },
  );
}

/**
 * The step of what the logs hold of an import.
 * @param {SmokeContext} context
 */
export async function webImportLogStep({
  step,
  webUrl,
  writeBudgetMs,
  clients: { admin },
  models,
}) {
  // What the logs of a stack hold of an import (#352). nginx buffers a request body above its buffer
  // (two memory pages, 8 kB on x86-64) to a temporary file and says so in its error log, the web
  // container's standard error, with the request line; it refuses a body above
  // `client_max_body_size` with a line of the same form. Both name the query, here the name of the
  // imported file, and the web's entrypoint passes the error log through a filter that cuts it
  // (infra/docker/web-error-log.sh). The refusal comes from inside the web container, a body of one
  // byte that claims 40 MB; the import is a real one, of Archisurance under a name that holds the
  // probe. The refusal comes first: nginx writes its line before it answers, and the pipe keeps the
  // order of the lines, so that this line, which no other step makes nginx write, marks where the
  // step's lines begin, and the line of a body buffered to a temporary file after it is the import's
  // own, not the one of the step before, which imports 2 MiB. The access log and the app-api's log
  // name a request by its path already (#113, #299): the probe is in none of the three.
  await step(
    "the web's error log and both request logs hold an import without its query",
    async () => {
      const web = serviceContainer('test', 'web');
      const appApi = serviceContainer('test', 'app-api');
      assert(web !== null && appApi !== null, 'the smoke stack runs no web or no app-api');
      const since = new Date(Date.now() - 2_000).toISOString();
      const probe = `query-${Date.now().toString(36)}`;
      const refused = execFileSync(
        'docker',
        [
          'exec',
          web,
          'curl',
          '--silent',
          '--insecure',
          '--http1.1',
          '--output',
          '/dev/null',
          '--write-out',
          '%{http_code}',
          '--request',
          'POST',
          '--header',
          'Content-Length: 40000000',
          '--data-binary',
          'x',
          `https://127.0.0.1/api/models/import?fileName=${probe}-refused.archimate`,
        ],
        { encoding: 'utf8', timeout: 30_000 },
      ).trim();
      assert(refused === '413', `a body above the web's limit answered HTTP ${refused}`);
      const bytes = readFileSync(MODEL_FILES.archisurance.path);
      assert(bytes.length > 16 * 1024, `the file has ${bytes.length} bytes, not above 16 kB`);
      const response = await admin.fetch(
        `${webUrl}/api/models/import?fileName=${encodeURIComponent(`${probe}-import.archimate`)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
          body: bytes,
          signal: AbortSignal.timeout(writeBudgetMs),
        },
      );
      const json = /** @type {any} */ (await response.json());
      if (response.status === 201) {
        models.keep(json.id);
      }
      assert(
        response.status === 201,
        `the import through the web answered HTTP ${response.status} ${json.code ?? ''}`,
      );

      /**
       * What a container wrote since the probe began, on its standard output and error.
       * @param {string} container
       */
      const logsOf = (container) => {
        const result = spawnSync('docker', ['logs', '--since', since, container], {
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
        });
        assert(result.status === 0, `docker logs of ${container} failed: ${result.stderr}`);
        return { out: result.stdout, err: result.stderr };
      };
      // nginx's lines of both requests are there, by their paths, the import's after the refusal's:
      // the filter cuts the query and keeps the line.
      const deadline = Date.now() + 10_000;
      for (;;) {
        const lines = logsOf(web)
          .err.split('\n')
          .filter((line) => line.includes('request: "POST /api/models/import HTTP/1.1"'));
        const refusal = lines.findLastIndex((line) =>
          line.includes('client intended to send too large body: 40000000 bytes'),
        );
        if (
          refusal >= 0 &&
          lines
            .slice(refusal + 1)
            .some((line) => line.includes('a client request body is buffered to a temporary file'))
        ) {
          break;
        }
        assert(
          Date.now() < deadline,
          `the web's error log has no line of the refusal by its path, or none of the import after it: ${lines.join(' | ')}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const webLogs = logsOf(web);
      const appApiLogs = logsOf(appApi);
      // The other two logs have the import, so that the probe's absence from them says something.
      assert(
        webLogs.out.includes('"POST /api/models/import HTTP/1.1" 201 '),
        "the web's access log has no line of the import",
      );
      assert(
        appApiLogs.out.includes('"url":"/api/models/import"'),
        "the app-api's log has no line of the import",
      );
      assert(!webLogs.err.includes(probe), "the web's error log holds the query of a request");
      assert(!webLogs.out.includes(probe), "the web's access log holds the query of a request");
      assert(
        !appApiLogs.out.includes(probe) && !appApiLogs.err.includes(probe),
        "the app-api's log holds the query of a request",
      );
      return `${bytes.length} bytes imported and 40 MB refused; the error log names both by their paths, and none of the three logs holds the query`;
    },
  );
}
