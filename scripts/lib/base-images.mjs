// The base images of the stacks (#319, ADR-0018): where the Dockerfiles and the compose files name
// them, which versions each may have, what the registry holds, and when a pin has stood for too
// long. scripts/base-images.mjs is the command; infra/docker/README.md, "The base images", says how
// it is used.
//
// A pin is a full version with the digest of its index over all architectures. The digest decides
// what a build takes, the version says what that is.
//
// Node built-ins only: the job of CI that runs the check installs no dependencies.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @typedef {{ versions: RegExp, held?: string }} Line
 *   The full versions of an image that a pin may have. An image that is `held` stays at that version,
 *   and only its digest follows.
 * @typedef {{ file: string, line: number, reference: string }} Reference
 * @typedef {{ tag: string, digest: string, newer: string | undefined }} Newest
 *   What a pin should be; `newer` is the newest version beyond the one that an image is held at.
 */

/** @type {ReadonlyMap<string, Line>} */
export const LINES = new Map(
  /** @type {[string, Line][]} */ ([
    ['node', { versions: /^24\.\d+\.\d+-bookworm-slim$/ }],
    // nginx's stable releases: those with an even second number.
    ['nginx', { versions: /^1\.\d*[02468]\.\d+-alpine$/ }],
    // A next major version needs a migration of the data (AGENTS.md).
    ['postgres', { versions: /^16\.\d+-alpine$/ }],
    // The versions of Trilibre's own stack, whose scripts the sidecars run.
    ['smallstep/step-ca', { versions: /^0\.\d+\.\d+$/, held: '0.30.2' }],
    ['smallstep/step-cli', { versions: /^0\.\d+\.\d+$/, held: '0.31.0' }],
    // Version 5 has another command line.
    ['goacme/lego', { versions: /^v4\.\d+\.\d+$/, held: 'v4.29.0' }],
    ['axllent/mailpit', { versions: /^v1\.\d+\.\d+$/, held: 'v1.33.0' }],
  ]),
);

/** The day of the last update, on which every pin was the newest of its line. */
export const STATE_FILE = 'infra/docker/base-images.json';

/** From this many days after the last update, a pin that is behind fails the check. */
export const UPDATE_DAYS = 28;

/** From this many days after it, a registry that does not answer fails the check too. */
export const SILENT_DAYS = 56;

/** How long the registry may take for all answers together. */
const TIME_LIMIT = 60_000;

/**
 * The one Dockerfile that follows its image's tag: the drawing of Archi's reference images, by hand
 * and for no stack. What it draws with comes from Ubuntu's packages of that day, which a digest does
 * not hold, and Archi itself is held by its checksum.
 */
const NOT_PINNED = 'scripts/archi-images/Dockerfile';

/** The image that a stack builds from Trilibre's own Dockerfile, and names. */
const BUILT = /^webarchi-healthydata:/;

/** The media types of an index over several architectures. */
const INDEX_TYPES = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
];

/**
 * The images that a Dockerfile names: of its stages, of what it copies or mounts from an image, and
 * of its syntax. Not the stages that it names itself.
 * @param {string[]} lines
 * @returns {[number, string][]}
 */
function inDockerfile(lines) {
  const stages = new Set(['scratch']);
  return lines.flatMap((line, index) => {
    const [, image, stage] =
      /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line) ??
      /^\s*#\s*syntax\s*=\s*(\S+)/i.exec(line) ??
      [];
    const from = line.trimStart().startsWith('#')
      ? []
      : [...line.matchAll(/[\s,=-]from=([^\s,]+)/gi)].map(([, name = '']) => name);
    const found = [...(image === undefined ? [] : [image]), ...from].filter(
      (name) => !stages.has(name.toLowerCase()) && !/^\d+$/.test(name),
    );
    if (stage !== undefined) {
      stages.add(stage.toLowerCase());
    }
    return found.map((name) => /** @type {[number, string]} */ ([index, name]));
  });
}

/**
 * The first group of a pattern on every line that it matches.
 * @param {RegExp} pattern
 * @returns {(lines: string[]) => [number, string][]}
 */
function byLine(pattern) {
  return (lines) =>
    lines.flatMap((line, index) => {
      const [, found] = pattern.exec(line) ?? [];
      return found === undefined ? [] : [/** @type {[number, string]} */ ([index, found])];
    });
}

/** How each kind of file names its images. */
const READERS = /** @type {[RegExp, (lines: string[]) => [number, string][]][]} */ ([
  [/dockerfile[^/]*$/i, inDockerfile],
  // The image of a service, or one that a build gets as a context.
  [/compose[^/]*\.ya?ml$/i, byLine(/^\s*(?:image:\s*|[^#\s].*docker-image:\/\/)(\S+)/)],
  // The script that reads a CA's volume does so with an image of the compose files.
  [/^scripts\/lib\/pki\.mjs$/, byLine(/'(smallstep\/[^']+)'/)],
]);

/**
 * Every place of a file that names an image of a registry.
 * @param {string} file
 * @param {string} text
 * @returns {Reference[]}
 */
export function referencesIn(file, text) {
  const read = READERS.find(([files]) => files.test(file))?.[1];
  if (read === undefined || file === NOT_PINNED) {
    return [];
  }
  return read(text.split('\n'))
    .filter(([, reference]) => !BUILT.test(reference))
    .map(([index, reference]) => ({ file, line: index + 1, reference }));
}

/**
 * The files of a checkout that name an image, with their text.
 * @param {string} root
 * @returns {{ file: string, text: string, references: Reference[] }[]}
 */
export function filesWithImages(root) {
  const listed = spawnSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8' },
  );
  if (listed.status !== 0) {
    throw new Error(`git ls-files failed: ${listed.error?.message ?? listed.stderr}`);
  }
  return listed.stdout
    .split('\0')
    .filter((file) => READERS.some(([files]) => files.test(file)) && existsSync(join(root, file)))
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }))
    .map(({ file, text }) => ({ file, text, references: referencesIn(file, text) }))
    .filter(({ references }) => references.length > 0);
}

/** @param {string} reference */
function partsOf(reference) {
  const [, name = '', tag = '', digest] =
    /^([^:@]+)(?::([^@]+))?(?:@(sha256:[0-9a-f]{64}))?$/.exec(reference) ?? [];
  return { name, tag, digest };
}

/**
 * What is wrong with how the files name their images; nothing when each is pinned, at one version.
 * @param {Reference[]} references
 * @returns {string[]}
 */
export function problemsOf(references) {
  /** @type {Map<string, string>} */
  const first = new Map();
  return references.flatMap(({ file, line, reference }) => {
    const { name, tag, digest } = partsOf(reference);
    const known = LINES.get(name);
    if (known === undefined) {
      return [`${file}:${line}: ${reference} is no image of LINES (scripts/lib/base-images.mjs)`];
    }
    if (digest === undefined || !known.versions.test(tag) || (known.held ?? tag) !== tag) {
      return [`${file}:${line}: ${reference} is not a full version of its line with its digest`];
    }
    const other = first.get(name) ?? reference;
    first.set(name, other);
    return other === reference
      ? []
      : [`${file}:${line}: ${reference} is ${other} in another place`];
  });
}

/** Orders the versions of a line, 1.30.9 before 1.30.10. */
const BY_VERSION = new Intl.Collator('en', { numeric: true }).compare;

/**
 * What the registry has for an image: the newest version of its line, or the one that it is held at,
 * with its digest. Docker Hub gives it to anyone, without a login.
 * @param {string} name
 * @param {string} pinned the tag that the files name now
 * @param {(url: string, init?: RequestInit) => Promise<Response>} ask
 * @returns {Promise<Newest>}
 */
async function newestOf(name, pinned, ask) {
  const line = LINES.get(name);
  if (line === undefined) {
    throw new Error('it is no image of LINES (scripts/lib/base-images.mjs)');
  }
  const repository = name.includes('/') ? name : `library/${name}`;
  const access = await ask(
    `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repository}:pull`,
  );
  const { token } = /** @type {{ token: string }} */ (await access.json());
  const headers = { authorization: `Bearer ${token}` };
  const api = `https://registry-1.docker.io/v2/${repository}`;

  const list = await ask(`${api}/tags/list`, { headers });
  const { tags } = /** @type {{ tags: string[] }} */ (await list.json());
  // The newest of a part of the list could be older than the pin.
  if (list.headers.has('link') || !tags.includes(pinned)) {
    throw new Error(`the registry's list of tags is not whole, or no longer has ${pinned}`);
  }
  const newest = tags
    .filter((tag) => line.versions.test(tag))
    .sort(BY_VERSION)
    .at(-1);
  const tag = line.held ?? newest;
  if (tag === undefined || newest === undefined) {
    throw new Error('the registry has no version of its line');
  }

  // HEAD, as Docker Hub limits how many manifests an address may read, but not how many it asks for.
  const manifest = await ask(`${api}/manifests/${tag}`, {
    method: 'HEAD',
    headers: { ...headers, accept: INDEX_TYPES.join(', ') },
  });
  const digest = manifest.headers.get('docker-content-digest') ?? '';
  if (
    !/^sha256:[0-9a-f]{64}$/.test(digest) ||
    !INDEX_TYPES.includes(manifest.headers.get('content-type') ?? '')
  ) {
    throw new Error(`the registry gives no digest of an index for ${tag}`);
  }
  return { tag, digest, newer: newest === tag ? undefined : newest };
}

/**
 * The pin of every image in the files, and what the registry has for it; an error where it gave no
 * answer.
 * @param {Reference[]} references
 * @param {typeof globalThis.fetch} fetch
 */
async function compared(references, fetch) {
  const signal = AbortSignal.timeout(TIME_LIMIT);
  /** @type {(url: string, init?: RequestInit) => Promise<Response>} */
  const ask = async (url, init) => {
    const response = await fetch(url, { ...init, signal });
    if (!response.ok) {
      throw new Error(`${new URL(url).host} answered with ${response.status}`);
    }
    return response;
  };
  const pins = new Map(
    references.map(({ reference }) => partsOf(reference)).map((parts) => [parts.name, parts]),
  );
  return Promise.all(
    [...pins].sort().map(async ([name, pinned]) => {
      try {
        return { name, pinned, newest: await newestOf(name, pinned.tag, ask) };
      } catch (error) {
        const { message, cause } = error instanceof Error ? error : new Error(String(error));
        return { name, pinned, silent: cause instanceof Error ? cause.message : message };
      }
    }),
  );
}

/**
 * What to say of an image that is held at a version, when there is a newer one.
 * @param {Newest} newest
 */
function held({ newer }) {
  return newer === undefined ? '' : `; held at this version by hand, and ${newer} is there`;
}

/**
 * Whether the pins of a checkout are the newest of their lines. A pin may be behind until
 * {@link UPDATE_DAYS} after the last update. The time counts from there and not from when the newer
 * image came, which the registry does not tell: it has the last build of a version only, and the
 * images of Docker's own library are built anew under the same version every few weeks.
 * @param {{ root: string, fetch: typeof globalThis.fetch, today: string }} options `today` as
 *   `2026-12-29`
 * @returns {Promise<{ errors: string[], warnings: string[], notes: string[] }>} it failed when there
 *   are errors
 */
export async function checkImages({ root, fetch, today }) {
  const { updated } = /** @type {{ updated: string }} */ (
    JSON.parse(readFileSync(join(root, STATE_FILE), 'utf8'))
  );
  const days = (Date.parse(today) - Date.parse(updated)) / 86_400_000;
  if (!(days >= 0)) {
    throw new Error(`${STATE_FILE} has no day of the last update: ${updated}`);
  }
  /** @type {{ errors: string[], warnings: string[], notes: string[] }} */
  const { errors, warnings, notes } = { errors: [], warnings: [], notes: [] };
  const since = `the last update was on ${updated}, ${days} days ago`;
  const references = filesWithImages(root).flatMap((file) => file.references);
  for (const { name, pinned, newest, silent } of await compared(references, fetch)) {
    if (newest === undefined) {
      (days >= SILENT_DAYS ? errors : warnings).push(
        `${name}: not compared, as the registry gave no answer (${silent}); ${since}`,
      );
    } else if (newest.digest === pinned.digest) {
      notes.push(`${name}: ${pinned.tag} is the newest${held(newest)}`);
    } else {
      const there = newest.tag === pinned.tag ? 'a newer build of it' : newest.tag;
      (days >= UPDATE_DAYS ? errors : notes).push(
        `${name}: ${pinned.tag} is behind, ${there} is there; ${since}`,
      );
    }
  }
  return { errors, warnings, notes };
}

/**
 * Writes the newest pins into the files of a checkout, with the day of the update. Writes nothing
 * when the registry leaves one image without an answer, as that day says that all were the newest.
 * @param {{ root: string, fetch: typeof globalThis.fetch, today: string }} options
 * @returns {Promise<string[]>} what it did, a line per image
 */
export async function updateImages({ root, fetch, today }) {
  const files = filesWithImages(root);
  const images = await compared(
    files.flatMap(({ references }) => references),
    fetch,
  );
  /** @type {Map<string, string>} */
  const pins = new Map();
  const done = images.map(({ name, pinned, newest, silent }) => {
    if (newest === undefined) {
      throw new Error(`Nothing is written: the registry gave no answer for ${name} (${silent})`);
    }
    pins.set(name, `${name}:${newest.tag}@${newest.digest}`);
    const change =
      newest.digest === pinned.digest
        ? `${pinned.tag} is the newest`
        : `${pinned.tag} becomes ${newest.tag === pinned.tag ? 'its newest build' : newest.tag}`;
    return `${name}: ${change}${held(newest)}`;
  });
  for (const { file, text, references } of files) {
    const lines = text.split('\n');
    for (const { line, reference } of references) {
      const pin = pins.get(partsOf(reference).name) ?? reference;
      lines[line - 1] = (lines[line - 1] ?? '').replace(reference, () => pin);
    }
    writeFileSync(join(root, file), lines.join('\n'));
  }
  writeFileSync(join(root, STATE_FILE), `${JSON.stringify({ updated: today }, null, 2)}\n`);
  return done;
}
