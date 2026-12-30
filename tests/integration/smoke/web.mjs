// What the web serves (nginx, infra/docker/): the application with its scripts, styles, and icons, the
// licences of what it passes on, the app-api behind /api, and the images and the imports of a model
// through it; how it compresses and revalidates them; its certificate; and its security headers.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '../../../packages/archimate-io/src/index.ts';
import { DEMO_MODEL_ID } from '../../../packages/semantic-install/src/index.ts';
import { checkServerCertificate } from '../../../scripts/lib/healthydata-access.mjs';
import { assert, skip } from '../../../scripts/lib/smoke-runner.mjs';
import { MODEL_FILES } from './models.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * The steps of what the web serves and with which headers.
 * @param {SmokeContext} context
 */
export async function webSteps({
  step,
  webUrl,
  readBudgetMs,
  caFile,
  clients: { anonymous, admin },
  shared,
}) {
  /**
   * Who asks for a path of the web: a file goes without a session, as a browser asks for it, and what
   * is under /api, which the web hands on to the app-api, goes as the admin.
   * @param {string} path
   */
  const callerOf = (path) => (path.startsWith('/api/') ? admin : anonymous);

  await step('web serves the application shell', async () => {
    const { body } = await anonymous.getText(`${webUrl}/`, 'text/html');
    assert(body.includes('<div id="root">'), 'index.html lacks the #root element');
  });

  // The workbench loads as a chunk of its own when a model opens: the main script names it.
  await step('web serves the script of the workbench', async () => {
    const { body } = await anonymous.getText(`${webUrl}/`, 'text/html');
    const main = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/.exec(body)?.[1];
    assert(main !== undefined, 'index.html loads no script');
    const script = await anonymous.fetch(`${webUrl}${main}`, {
      signal: AbortSignal.timeout(10_000),
    });
    assert(script.ok, `the main script answered ${script.status}`);
    const workbench = /assets\/Workbench-[\w-]+\.js/.exec(await script.text())?.[0];
    assert(workbench !== undefined, 'the main script names no workbench chunk');
    const chunk = await anonymous.fetch(`${webUrl}/${workbench}`, {
      signal: AbortSignal.timeout(10_000),
    });
    assert(chunk.ok, `the workbench chunk answered ${chunk.status}`);
    return `/${workbench}, ${(await chunk.arrayBuffer()).byteLength} bytes`;
  });

  // Compression (performance plan F6, #72): the scripts, the styles, the app-api's JSON, the Open
  // Exchange export (#242), and the .archimate export of a model without images (#264) travel
  // gzipped when the client accepts it, and as they are when it does not, with the same content.
  // The archives are not gzipped; the event stream of a model is never gzipped, or nginx would hold
  // its events back.
  await step(
    'web serves scripts, styles, JSON, XML, and the .archimate export gzipped when the client accepts it',
    async () => {
      const { body } = await anonymous.getText(`${webUrl}/`, 'text/html');
      const script = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/.exec(
        body,
      )?.[1];
      const style = /<link rel="stylesheet" crossorigin href="(\/assets\/index-[^"]+\.css)"/.exec(
        body,
      )?.[1];
      assert(script !== undefined, 'index.html loads no script');
      assert(style !== undefined, 'index.html loads no style');
      const served = [];
      /** @type {[string, string][]} */
      const zipped = [
        [script, '*/*'],
        [style, 'text/css'],
        // The relationship rules and viewpoints of the installed metamodel: well above 1 kB.
        ['/api/metamodel', 'application/json'],
        // Without a language: one of the query would mark the file as it is (#252).
        [`/api/models/${DEMO_MODEL_ID}/export?format=exchange`, 'application/xml'],
        // The .archimate file of a model without images: plain XML as a stream of bytes, which the
        // web gzips on the export's route alone (#264).
        [`/api/models/${DEMO_MODEL_ID}/export`, 'application/octet-stream'],
      ];
      for (const [path, accept] of zipped) {
        // Each read within its own budget, its body read before the next one starts.
        const read = async (/** @type {string} */ encoding) => {
          const response = await callerOf(path).fetch(`${webUrl}${path}`, {
            headers: { accept, 'accept-encoding': encoding },
            signal: AbortSignal.timeout(readBudgetMs),
          });
          return { response, body: await response.arrayBuffer() };
        };
        const gzipped = await read('gzip');
        assert(gzipped.response.ok, `${path} answered HTTP ${gzipped.response.status}`);
        assert(
          gzipped.response.headers.get('content-encoding') === 'gzip',
          `${path} is not gzipped`,
        );
        assert(
          (gzipped.response.headers.get('vary') ?? '').toLowerCase().includes('accept-encoding'),
          `${path} does not vary by Accept-Encoding`,
        );
        const plain = await read('identity');
        assert(plain.response.ok, `${path} answered HTTP ${plain.response.status} without gzip`);
        assert(
          plain.response.headers.get('content-encoding') === null,
          `${path} is encoded for a client that accepts no gzip`,
        );
        // fetch decodes the gzipped answer: it holds the same bytes as the plain one. The export
        // writes nothing of the time, and nothing changes the demo model between the two reads.
        assert(
          Buffer.compare(Buffer.from(gzipped.body), Buffer.from(plain.body)) === 0,
          `${path} differs between its gzipped and its plain answer`,
        );
        served.push(`${path} ${plain.body.byteLength} bytes`);
      }
      // The archives stay as they are (#264): the .archimate file of a model with images, a stream
      // of bytes as the one without, names the coding identity; the CSV zip, of a type nginx does not
      // compress, names none.
      const withImages = shared.need('kitchenSink');
      for (const [path, coding] of [
        [`/api/models/${withImages.id}/export`, 'identity'],
        [`/api/models/${DEMO_MODEL_ID}/export?format=csv`, null],
      ]) {
        const response = await admin.fetch(`${webUrl}${path}`, {
          headers: { 'accept-encoding': 'gzip' },
          signal: AbortSignal.timeout(readBudgetMs),
        });
        const encoding = response.headers.get('content-encoding');
        await response.arrayBuffer();
        assert(response.ok, `${path} answered HTTP ${response.status}`);
        assert(encoding === coding, `${path} is encoded as ${encoding}`);
      }
      // A request through a proxy, which nginx knows by its Via header, as behind the reverse proxy of
      // the preview or production, is answered gzipped too (gzip_proxied).
      const proxied = await admin.fetch(`${webUrl}/api/metamodel`, {
        headers: { accept: 'application/json', 'accept-encoding': 'gzip', via: '1.1 proxy' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(proxied.ok, `/api/metamodel through a proxy answered HTTP ${proxied.status}`);
      const proxiedEncoding = proxied.headers.get('content-encoding');
      await proxied.arrayBuffer();
      assert(proxiedEncoding === 'gzip', '/api/metamodel through a proxy is not gzipped');
      const stream = await admin.fetch(`${webUrl}/api/models/${DEMO_MODEL_ID}/events`, {
        headers: { accept: 'text/event-stream', 'accept-encoding': 'gzip' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(stream.ok, `the event stream answered HTTP ${stream.status}`);
      const encoding = stream.headers.get('content-encoding');
      await stream.body?.cancel();
      assert(encoding === null, `the event stream is encoded as ${encoding}`);
      return served.join(', ');
    },
  );

  // BREACH (#252, the user's choice of 2026-11-28): the answers that render text of the request
  // beside a model's content name the coding `identity`, which nginx's gzip leaves as it is, and the
  // client gets them so: the label previews, and the Open Exchange export with the query's metadata
  // or language, also when the query encodes their names. The view itself is still compressed, and
  // so is the export without metadata (#242).
  await step('web sends the answers that render text of the request uncompressed', async () => {
    // Text of the request, rendered back with the object's name: well above 1 kB.
    const expression = encodeURIComponent(`${'request text '.repeat(100)}\${name}`);
    const read = async (/** @type {string} */ path) => {
      const response = await admin.fetch(`${webUrl}${path}`, {
        headers: { 'accept-encoding': 'gzip' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const body = await response.arrayBuffer();
      assert(response.ok, `${path.split('?')[0]} answered HTTP ${response.status}`);
      return { encoding: response.headers.get('content-encoding'), bytes: body.byteLength };
    };
    const model = `/api/models/${DEMO_MODEL_ID}`;
    const view = await read(`${model}/views/4056`);
    assert(view.encoding === 'gzip', `the view itself is not compressed (${view.encoding})`);
    // Without metadata or a language, the Open Exchange export is compressed (#242).
    const plainExport = await read(`${model}/export?format=exchange`);
    assert(
      plainExport.encoding === 'gzip',
      `the export without metadata is not compressed (${plainExport.encoding})`,
    );
    const marked = [
      `${model}/views/4056/label-preview?component=4103&expression=${expression}`,
      // The folder of the business actors, which holds them itself.
      `${model}/tree/fa63373b/label-preview?expression=${expression}`,
      `${model}/export?format=exchange&dc.title=Archisurance`,
      `${model}/export?format=exchange&d%63.title=Archisurance`,
      `${model}/export?format=exchange&language=en`,
    ];
    const sizes = [];
    for (const path of marked) {
      const answer = await read(path);
      const route = path.split('?')[0];
      assert(answer.encoding === 'identity', `${route} came as ${answer.encoding}`);
      assert(answer.bytes > 1024, `${route} is ${answer.bytes} bytes, below gzip's 1 kB`);
      sizes.push(answer.bytes);
    }
    return `the view compressed; ${sizes.join(', ')} bytes as they are`;
  });

  // Conditional reads (performance plan F9, #77): a read through the web answers its ETag, which
  // nginx makes weak as it compresses the answer, and the same read with that ETag answers 304.
  await step('web answers 304 to the ETag of an unchanged read', async () => {
    const path = `/api/models/${DEMO_MODEL_ID}/tree`;
    const read = (/** @type {Record<string, string>} */ headers) =>
      admin.fetch(`${webUrl}${path}`, {
        headers: { accept: 'application/json', 'accept-encoding': 'gzip', ...headers },
        signal: AbortSignal.timeout(readBudgetMs),
      });
    const first = await read({});
    assert(first.ok, `${path} answered HTTP ${first.status}`);
    await first.arrayBuffer();
    const etag = first.headers.get('etag') ?? '';
    assert(etag.startsWith('W/"'), `${path} answered the ETag ${etag || 'none'}, not a weak one`);
    assert(
      first.headers.get('cache-control') === 'private, no-cache',
      `${path} answered Cache-Control ${first.headers.get('cache-control')}`,
    );
    const again = await read({ 'if-none-match': etag });
    await again.arrayBuffer();
    assert(again.status === 304, `${path} answered HTTP ${again.status} to its own ETag`);
    return `${path}: ${etag}, then 304`;
  });

  // The icons that the model tree shows, copied from Archi (scripts/generate-icons.mjs), with the
  // @2x image for dense screens.
  await step("web serves Archi's icons of the model tree", async () => {
    const sizes = [];
    for (const path of ['/icons/archimate/business-actor.png', '/icons/folder-default@2x.png']) {
      const response = await anonymous.fetch(`${webUrl}${path}`, {
        signal: AbortSignal.timeout(10_000),
      });
      assert(response.ok, `${path} answered ${response.status}`);
      const type = response.headers.get('content-type');
      assert(type === 'image/png', `${path} is served as ${type}`);
      sizes.push(`${path} ${(await response.arrayBuffer()).byteLength} bytes`);
    }
    return sizes.join(', ');
  });

  // The licences of what the web gives a browser (#666, ADR-0023): the file that the build wrote of the
  // packages in the bundle, and this repository's own two, as text that a browser shows. What the
  // first holds is the unit tests' (apps/web/test/licences.test.ts).
  await step('web serves the licences of what it passes on', async () => {
    const read = async (/** @type {string} */ name) => {
      const path = `/licences/${name}`;
      const response = await anonymous.fetch(`${webUrl}${path}`, {
        headers: { 'accept-encoding': 'gzip' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const body = await response.text();
      return { path, response, body };
    };
    const packages = await read('packages.txt');
    const files = [packages, await read('LICENSE'), await read('THIRD_PARTY_NOTICES.md')];
    for (const { path, response } of files) {
      assert(response.ok, `${path} answered HTTP ${response.status}`);
      const type = response.headers.get('content-type');
      assert(type === 'text/plain; charset=utf-8', `${path} is served as ${type}`);
      const encoding = response.headers.get('content-encoding');
      assert(encoding === 'gzip', `${path} is encoded as ${encoding}`);
      const kept = response.headers.get('cache-control');
      assert(kept === 'no-cache', `${path} says Cache-Control: ${kept}`);
    }
    const named = [...packages.body.matchAll(/^(\S+) \S+\nLicence: \S/gm)].map(([, name]) => name);
    for (const name of ['react-dom', 'dockview-core', '@headless-tree/core']) {
      assert(named.includes(name), `${packages.path} does not name ${name}`);
    }
    for (const { path, body } of files.slice(1)) {
      const own = readFileSync(
        new URL(`../../../${path.slice('/licences/'.length)}`, import.meta.url),
        'utf8',
      );
      assert(body === own, `${path} is not the file of this repository`);
    }
    // The application does not answer for a file that is not there.
    const missing = await read('no-such-file.txt');
    assert(missing.response.status === 404, `${missing.path} answered ${missing.response.status}`);
    return `${named.length} packages, ${files.map(({ path, body }) => `${path} ${body.length}`).join(', ')} characters`;
  });

  await step('web proxies /api to the app-api', async () => {
    const { json } = await admin.getJson(`${webUrl}/api/health`);
    assert(json.service === 'webarchi-app-api', 'proxied response is not from the app-api');
  });

  // The web over TLS (ADR-0016): the certificate of its sidecar web-cert, from the stack's CA, for
  // the stack's name of the web and localhost, which the scripts on this machine use.
  await step("web serves TLS with its sidecar's certificate from the stack's CA", async () => {
    if (!webUrl.startsWith('https:')) {
      return skip(`${webUrl} is not https`);
    }
    const certificate = await checkServerCertificate({ url: webUrl, caFile });
    assert(
      certificate.subject.includes('CN=web.webarchi-smoke.test'),
      `the web's certificate is for ${certificate.subject}`,
    );
    return `${certificate.subject}, ${certificate.hoursLeft} hours left`;
  });

  // A plain-HTTP request on the TLS port (nginx's 497) lands on the HTTPS page of the same host.
  await step('web redirects a plain-HTTP request on its TLS port to https', async () => {
    if (!webUrl.startsWith('https:')) {
      return skip(`${webUrl} is not https`);
    }
    const plain = new URL(webUrl);
    plain.protocol = 'http:';
    const response = await anonymous.fetch(`${plain.origin}/#/models/x`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(readBudgetMs),
    });
    assert(response.status === 301, `the plain request answered ${response.status}`);
    const location = response.headers.get('location');
    assert(location === `${new URL(webUrl).origin}/`, `the redirect goes to ${location}`);
    const kept = response.headers.get('cache-control');
    assert(kept === null, `the redirect says Cache-Control: ${kept}`);
    return location;
  });

  // HSTS is for a DNS name only (the preview's); from localhost a browser would upgrade every other
  // local port for a day.
  await step('web sends no Strict-Transport-Security from localhost', async () => {
    const response = await anonymous.fetch(`${webUrl}/`, {
      signal: AbortSignal.timeout(readBudgetMs),
    });
    assert(response.ok, `the web answered ${response.status}`);
    const header = response.headers.get('strict-transport-security');
    assert(header === null, `the web sends Strict-Transport-Security: ${header}`);
    const proxied = await admin.fetch(`${webUrl}/api/health`, {
      signal: AbortSignal.timeout(readBudgetMs),
    });
    assert(
      proxied.headers.get('strict-transport-security') === null,
      'the proxied /api answer sends Strict-Transport-Security',
    );
  });

  // The security headers (#303, ADR-0016) come with everything that nginx sends: a page, a file, the
  // app-api's answers, its refusals, nginx's own error pages, and a 304, whose headers a browser puts
  // in the place of the stored ones. The smoke stack names one site that may show the web in a frame,
  // WEBARCHI_WEB_FRAME_ANCESTORS of its compose file. The GUI suite runs under the policy and holds
  // the pages to it.
  await step('web sends its security headers with every answer, its errors included', async () => {
    const framedBy = 'frame-ancestors https://localhost:9443';
    /**
     * @param {string} path
     * @param {Record<string, string>} [headers]
     */
    const read = async (path, headers = {}) => {
      const response = await callerOf(path).fetch(`${webUrl}${path}`, {
        headers,
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const body = await response.text();
      return { response, body, policy: response.headers.get('content-security-policy') ?? '' };
    };
    const page = await read('/');
    const script = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/.exec(
      page.body,
    )?.[1];
    assert(script !== undefined, 'index.html loads no script');
    // The whole policy, so that no directive stands twice, of which a browser takes the first. The
    // hashes of the two styles are the unit tests'.
    const directives = page.policy
      .replaceAll(/'sha256-[^']+'/g, "'sha256'")
      .split(';')
      .map((directive) => directive.trim());
    assert(
      directives.toSorted().join('; ') ===
        [
          "base-uri 'none'",
          "connect-src 'self'",
          "default-src 'none'",
          "form-action 'none'",
          framedBy,
          "img-src 'self' data: blob:",
          "object-src 'none'",
          "script-src 'self'",
          "style-src 'self' 'sha256' 'sha256'",
          "worker-src 'none'",
        ].join('; '),
      `/ has the policy ${page.policy}`,
    );
    /** @type {[string, number, string][]} */
    const expected = [
      ['/', 200, 'text/html'],
      [script, 200, 'application/javascript'],
      ['/api/health', 200, 'application/json'],
      // The app-api's own refusal, and nginx's own error page.
      ['/api/no-such-route', 404, 'application/json'],
      ['/assets/no-such-file.js', 404, 'text/html'],
    ];
    const seen = [];
    for (const [path, status, type] of expected) {
      const { response, policy } = await read(path);
      assert(response.status === status, `${path} answered HTTP ${response.status}`);
      const served = response.headers.get('content-type') ?? '';
      assert(served.startsWith(type), `${path} is served as ${served}`);
      assert(policy === page.policy, `${path} has the policy ${policy || 'none'}`);
      for (const [name, value] of /** @type {const} */ ([
        ['x-content-type-options', 'nosniff'],
        ['referrer-policy', 'same-origin'],
      ])) {
        const sent = response.headers.get(name);
        assert(sent === value, `${path} is sent with ${name}: ${sent}`);
      }
      seen.push(`${path} ${status}`);
    }
    // What a browser may keep: a file whose name holds its hash, and no error; the page it asks for
    // again.
    const kept = async (/** @type {string} */ path) =>
      (await read(path)).response.headers.get('cache-control');
    assert((await kept('/')) === 'no-cache', '/ may be kept');
    assert((await kept(script)) === 'public, max-age=31536000, immutable', `${script} is not kept`);
    assert((await kept('/assets/no-such-file.js')) === null, 'an error may be kept');
    // An image of a model has a stricter policy of the app-api's own: it stays as it is, beside a
    // second one that says only who may show it in a frame.
    const model = shared.need('kitchenSink');
    const [image] = [
      ...loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path)).images.keys(),
    ];
    assert(image !== undefined, 'the kitchen sink holds no image');
    const shown = await read(`/api/models/${model.id}/image?path=${encodeURIComponent(image)}`);
    assert(shown.response.ok, `${image} answered HTTP ${shown.response.status}`);
    assert(
      shown.policy === `default-src 'none'; style-src 'unsafe-inline'; sandbox, ${framedBy}`,
      `${image} has the policy ${shown.policy}`,
    );
    assert(
      shown.response.headers.get('x-content-type-options') === 'nosniff',
      `${image} is sent with ${shown.response.headers.get('x-content-type-options')}`,
    );
    // Asked again with its ETag, each of them answers 304 with the headers of its 200: nginx's own
    // files, a read of the app-api, and the image.
    for (const path of [
      '/',
      script,
      `/api/models/${model.id}`,
      `/api/models/${model.id}/image?path=${encodeURIComponent(image)}`,
    ]) {
      const first = await read(path);
      const again = await read(path, { 'if-none-match': first.response.headers.get('etag') ?? '' });
      assert(again.response.status === 304, `${path} answered its ETag ${again.response.status}`);
      for (const name of [
        'content-security-policy',
        'x-content-type-options',
        'referrer-policy',
        'cache-control',
      ]) {
        const sent = again.response.headers.get(name);
        assert(
          sent !== null && sent === first.response.headers.get(name),
          `the 304 of ${path} is sent with ${name}: ${sent}`,
        );
      }
    }
    return `${seen.join(', ')}, four 304s, and an image with its own policy; ${framedBy}`;
  });
}

/**
 * The steps of a model through the web: an image of it, and an import.
 * @param {SmokeContext} context
 */
export async function webModelSteps({ step, webUrl, readBudgetMs, clients: { admin }, shared }) {
  // The views load the images of a model through the web's own origin.
  await step('web proxies an image of a model with its type and headers', async () => {
    const model = shared.need('kitchenSink');
    const [[path, bytes] = []] = loadArchimateFile(
      readFileSync(MODEL_FILES.kitchenSink.path),
    ).images;
    assert(path !== undefined && bytes !== undefined, 'the kitchen sink holds no image');
    // Asked as a browser asks, ready for gzip: an image is never encoded, so its ETag stays strong
    // and answers its conditional read (#72).
    const response = await admin.fetch(
      `${webUrl}/api/models/${model.id}/image?path=${encodeURIComponent(path)}`,
      { headers: { 'accept-encoding': 'gzip' }, signal: AbortSignal.timeout(readBudgetMs) },
    );
    assert(response.ok, `${path} answered HTTP ${response.status}`);
    assert(response.headers.get('content-type') === 'image/png', `${path} is not served as PNG`);
    assert(
      response.headers.get('content-encoding') === null,
      `${path} is encoded as ${String(response.headers.get('content-encoding'))}`,
    );
    const etag = response.headers.get('etag') ?? '';
    assert(etag.startsWith('"'), `${path} has the ETag ${etag}, not a strong one`);
    assert(
      (response.headers.get('content-security-policy') ?? '').includes('sandbox'),
      `${path} is served without its sandbox`,
    );
    const body = new Uint8Array(await response.arrayBuffer());
    assert(Buffer.compare(body, bytes) === 0, `${path} differs from its file`);
    return `${path}, ${body.length} bytes`;
  });

  // nginx refuses a body above 1 MiB by default; an import must reach the app-api, which refuses
  // these bytes itself because they are no .archimate file. Nothing is written.
  await step('web passes an import above 1 MiB to the app-api', async () => {
    const bytes = Buffer.alloc(2 * 1024 * 1024, 0x20);
    const response = await admin.fetch(`${webUrl}/api/models/import?fileName=large.archimate`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
      body: bytes,
      signal: AbortSignal.timeout(readBudgetMs),
    });
    const body = await response.text();
    assert(response.status === 400, `import through the web answered HTTP ${response.status}`);
    const json = JSON.parse(body);
    assert(json.code === 'InvalidFile', `import through the web answered ${json.code}`);
    return `${bytes.length} bytes reached the app-api`;
  });
}
