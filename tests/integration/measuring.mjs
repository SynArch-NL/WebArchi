// What the scripts that work with a running smoke stack by themselves share (#322): the measurements
// beside this file, make-formatting-model.mjs, and scripts/record-web-fixtures.mjs. It holds their
// caller, which is the stack's first admin (ADR-0016), a request with its duration and Trilibre's part
// of it, the import and the delete of a model, the summary of durations, the log, and the file with
// the results. What a script measures, and in which order, is the script's own.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { isSubtypeOf } from '../../packages/core/src/index.ts';
import { buildLargeModel } from '../../packages/core/testing/index.ts';
import { createSession } from '../../scripts/lib/app-api-session.mjs';
import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';
import { createClient } from './smoke/clients.mjs';
import { reportedCalls } from './smoke/read-smoke.mjs';

/** @typedef {import('./smoke/clients.mjs').Client} Client */
/** @typedef {import('../../packages/core/src/index.ts').ArchimateModel} ArchimateModel */
/** @typedef {import('../../packages/core/src/index.ts').Folder} Folder */
/** @typedef {import('../../packages/healthydata-client/src/index.ts').ClientCertificate} ClientCertificate */

/** @typedef {{ type: string, [key: string]: unknown }} Operation an operation of ADR-0014 */

/** Three times the hard limit of a read (docs/development-agreements.md §9): it ends one that hangs. */
const READ_LIMIT_MS = 30_000;
/** Above Trilibre's limit of 300 s for an audit: a write near the capacity validates much. */
const WRITE_LIMIT_MS = 330_000;

/**
 * An answer, whatever its status.
 * @typedef {object} Answer
 * @property {number} status
 * @property {any} json what the body holds when it is JSON
 * @property {Uint8Array<ArrayBuffer>} bytes the body
 * @property {number} ms from the moment that the request is sent until its whole answer is read, in
 *   tenths of a millisecond
 * @property {{ ms: number, calls: number } | undefined} trilibre the time in which a call to Trilibre
 *   was open, and the number of its calls (`Server-Timing`); nothing where the answer has none
 */

/** @param {string} message */
export const log = (message) => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
};

/** How much of a refusal an error quotes: its code, its message, and the first of what it names. */
const QUOTED_CHARACTERS = 1_000;

/**
 * An answer that has to have this status.
 * @param {Answer} answer
 * @param {number} status
 * @param {string} what what was asked, for the error
 */
export function answered(answer, status, what) {
  if (answer.status !== status) {
    const said = answer.json === undefined ? '' : `: ${JSON.stringify(answer.json)}`;
    throw new Error(`${what} answered HTTP ${answer.status}${said.slice(0, QUOTED_CHARACTERS)}`);
  }
  return answer;
}

/**
 * Trilibre's part of an answer, for a line of the log.
 * @param {Pick<Answer, 'trilibre'>} answer
 */
export const trilibrePart = ({ trilibre }) =>
  trilibre === undefined
    ? 'Trilibre ?'
    : `Trilibre ${Math.round(trilibre.ms)} ms in ${trilibre.calls} calls`;

/** @param {Response} response */
function trilibreOf(response) {
  const duration = /healthydata;dur=([\d.]+)/.exec(response.headers.get('server-timing') ?? '');
  return duration === null
    ? undefined
    : { ms: Number(duration[1]), calls: reportedCalls(response) };
}

/**
 * The timed requests of one caller, by path.
 * @param {string} baseUrl
 * @param {Pick<Client, 'fetch'>} client
 * @param {() => Promise<unknown>} [ready] what the caller needs before its first request, such as a
 *   session, so that no duration holds it
 */
function requestsOf(baseUrl, client, ready = async () => {}) {
  /**
   * A request, whatever its status. A body of bytes goes as a file, any other as JSON.
   * @param {string} method
   * @param {string} path
   * @param {unknown} [body]
   * @returns {Promise<Answer>}
   */
  async function request(method, path, body) {
    /** @type {{ type: string, content: Uint8Array<ArrayBuffer> | string } | undefined} */
    let sent;
    if (body instanceof Uint8Array) {
      sent = {
        type: 'application/octet-stream',
        content: /** @type {Uint8Array<ArrayBuffer>} */ (body),
      };
    } else if (body !== undefined) {
      sent = { type: 'application/json', content: JSON.stringify(body) };
    }
    await ready();
    const started = performance.now();
    const response = await client.fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        ...(sent === undefined ? {} : { 'content-type': sent.type }),
      },
      ...(sent === undefined ? {} : { body: sent.content }),
      signal: AbortSignal.timeout(method === 'GET' ? READ_LIMIT_MS : WRITE_LIMIT_MS),
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const ms = Math.round((performance.now() - started) * 10) / 10;
    const isJson = (response.headers.get('content-type') ?? '').includes('json');
    return {
      status: response.status,
      json: isJson && bytes.length > 0 ? JSON.parse(new TextDecoder().decode(bytes)) : undefined,
      bytes,
      ms,
      trilibre: trilibreOf(response),
    };
  }
  /**
   * A read, which has to answer 200.
   * @param {string} path
   */
  const read = async (path) => answered(await request('GET', path), 200, `GET ${path}`);
  return { request, read };
}

/**
 * The path that imports a file into a new model.
 * @param {string} fileName
 */
export const importPath = (fileName) =>
  `/api/models/import?fileName=${encodeURIComponent(fileName)}`;

/**
 * The callers of the scripts, over the `fetch` that they are given.
 * @param {{ fetch: typeof fetch, appApiUrl: string }} options
 */
export function createMeasuring({ fetch: send, appApiUrl }) {
  /**
   * @param {string} who
   * @param {string} place
   * @param {string} url the only address that the credential goes to
   * @param {Parameters<typeof createClient>[0]['credential']} credential
   */
  const clientOf = (who, place, url, credential) =>
    createClient({
      who,
      fetch: send,
      origins: [new URL(url).origin],
      place,
      readBudgetMs: READ_LIMIT_MS,
      writeBudgetMs: WRITE_LIMIT_MS,
      credential,
    });
  const session = createSession({ appApiUrl, fetch: send });
  const { request, read } = requestsOf(
    appApiUrl,
    clientOf('the first admin', 'the app-api', appApiUrl, async () => ({
      authorization: `Bearer ${(await session.current()).token}`,
    })),
    session.current,
  );

  /**
   * Imports a file into a new model.
   * @param {Uint8Array} file
   * @param {string} fileName
   */
  const importFile = async (file, fileName) =>
    answered(await request('POST', importPath(fileName), file), 201, `the import of ${fileName}`);

  const admin = {
    request,
    read,
    importFile,
    /**
     * Imports a model as the `.archimate` file of it, and says so in the log.
     * @param {ArchimateModel} model
     * @param {string} fileName
     */
    async importModel(model, fileName) {
      const file = writeArchimateFile(model);
      log(`import of ${fileName} (${file.length} bytes)`);
      const imported = await importFile(file, fileName);
      log(`imported ${imported.json.counts.triples} triples in ${Math.round(imported.ms)} ms`);
      return imported;
    },
    /**
     * Deletes a model, says so in the log, and answers how long it took.
     * @param {string} id
     */
    async deleteModel(id) {
      const { ms } = answered(
        await request('DELETE', `/api/models/${id}`),
        204,
        `the delete of model ${id}`,
      );
      log(`deleted model ${id} in ${ms} ms`);
      return ms;
    },
    /**
     * Applies an operation (ADR-0014). `what` tells it from others of its type in an error.
     * @param {string} modelId
     * @param {Operation} operation
     * @param {{ dryRun?: boolean, what?: string }} [options]
     */
    operate: async (modelId, operation, { what, ...options } = {}) =>
      answered(
        await request('POST', `/api/models/${modelId}/operations`, { operation, ...options }),
        200,
        what === undefined ? operation.type : `${what} (${operation.type})`,
      ),
  };
  return {
    admin,
    /**
     * Trilibre as the test scripts, with their client certificate (ADR-0015), which goes nowhere else.
     * @param {string} url
     * @param {Pick<ClientCertificate, 'dispatcher'>} certificate
     */
    trilibre: (url, certificate) =>
      requestsOf(
        url,
        clientOf('the test scripts', 'Trilibre', url, () => ({
          dispatcher: certificate.dispatcher(),
        })),
      ),
  };
}

/** The callers on the smoke stack. */
export const { admin, trilibre } = createMeasuring({
  // eslint-disable-next-line no-restricted-globals -- the one place that hands it to these scripts
  fetch,
  appApiUrl: process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201',
});

/** What runs on the smoke stack: Trilibre at its current main, or an error (AGENTS.md). */
export function runningTrilibre() {
  const check = checkStack('test');
  if (!check.ok) {
    throw new Error(check.message);
  }
  return check.message;
}

/**
 * The largest generated model within the capacity budget (ADR-0010), about 197,000 triples, or a
 * fraction of it.
 * @param {number} [fraction]
 */
export const largeModel = (fraction = 1) =>
  buildLargeModel(
    {
      elements: Math.round(3_300 * fraction),
      relationships: Math.round(6_600 * fraction),
      views: Math.round(132 * fraction),
      objectsPerView: 40,
      foldersPerLayer: 20,
    },
    2,
  );

/** @type {(object: any, name: string) => any[]} */
export const list = (object, name) => (Array.isArray(object?.[name]) ? object[name] : []);

/**
 * The elements of a model, each with its top-level folder, and its views, in the order of the folders,
 * each folder's own before those of its subfolders. `hub` is the element with the most relationships,
 * and `degree` says how many an element has.
 * @param {ArchimateModel} model
 */
export function inventory(model) {
  /** @type {{ id: string, type: string, top: string }[]} */
  const elements = [];
  /** @type {{ id: string, objects: number, connections: number }[]} */
  const views = [];
  /** @type {Map<string, number>} */
  const degree = new Map();
  const relationshipsOf = (/** @type {string} */ id) => degree.get(id) ?? 0;
  const countObjects = (/** @type {any} */ object) =>
    list(object, 'children').reduce((sum, child) => sum + 1 + countObjects(child), 0);
  const countConnections = (/** @type {any} */ object) =>
    list(object, 'sourceConnections').length +
    list(object, 'children').reduce((sum, child) => sum + countConnections(child), 0);
  const visit = (/** @type {Folder} */ folder, /** @type {string} */ top) => {
    for (const item of folder.elements) {
      if (item.eClass === 'ArchimateDiagramModel') {
        views.push({
          id: item.id,
          objects: countObjects(item),
          connections: countConnections(item),
        });
      } else if (isSubtypeOf(item.eClass, 'ArchimateRelationship')) {
        const { source, target } = /** @type {{ source: string, target: string }} */ (item);
        for (const end of [source, target]) {
          degree.set(end, relationshipsOf(end) + 1);
        }
      } else if (isSubtypeOf(item.eClass, 'ArchimateElement')) {
        elements.push({ id: item.id, type: item.eClass, top });
      }
    }
    folder.folders.forEach((inner) => visit(inner, top));
  };
  model.folders.forEach((folder) => visit(folder, folder.id));
  const [hub] = [...elements].sort((a, b) => relationshipsOf(b.id) - relationshipsOf(a.id));
  if (hub === undefined) {
    throw new Error('the model has no element');
  }
  return { elements, views, degree: relationshipsOf, hub };
}

/**
 * The least, the median, the 95th percentile, and the greatest of a list of numbers, and how many
 * there are. The median of an even number of them is the upper of the two in the middle.
 * @param {readonly number[]} values
 */
export function summaryOf(values) {
  const sorted = [...values].sort((a, b) => a - b);
  /** @param {number} index */
  const at = (index) => {
    const value = sorted[Math.min(sorted.length - 1, index)];
    if (value === undefined) {
      throw new Error('nothing was measured');
    }
    return value;
  };
  return {
    count: sorted.length,
    min: at(0),
    median: at(Math.floor(sorted.length * 0.5)),
    p95: at(Math.floor(sorted.length * 0.95)),
    max: at(sorted.length),
  };
}

/**
 * The durations of a few requests, for the results.
 * @param {readonly number[]} durations
 */
export function timesOf(durations) {
  const { count: times, min, median, max } = summaryOf(durations);
  return { times, ms: { min, median, max } };
}

/**
 * The durations of a few reads of the same thing, with the numbers of calls to Trilibre that they
 * reported.
 * @param {readonly Answer[]} answers
 */
export const readsOf = (answers) => ({
  ...timesOf(answers.map(({ ms }) => ms)),
  calls: [...new Set(answers.map(({ trilibre }) => trilibre?.calls))],
});

/**
 * How much a search found: `matches`, all of them, and `answered`, those on the page that it answered,
 * which holds 1,000 when the search asks for no other number (#322).
 * @param {{ total: number, matches: readonly unknown[] }} search
 */
export const foundBy = ({ total, matches }) => ({ matches: total, answered: matches.length });

/**
 * Writes the results of a measurement to test-results/measurements/.
 * @param {string} name
 * @param {Record<string, unknown>} content
 */
export function writeResults(name, content) {
  const folder = join(REPO_ROOT, 'test-results', 'measurements');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${name}.json`);
  const finishedAt = new Date().toISOString();
  writeFileSync(file, `${JSON.stringify({ finishedAt, ...content }, null, 2)}\n`);
  log(`results written to ${file}`);
}
