// No values of an installation in the tree (issue #291; AGENTS.md, "The installation's own values
// stay out of Git"): every file that Git tracks or would add, but the Archi reference source, holds
// no e-mail address outside the names reserved for examples, no address of a private network
// outside the compose networks of the repository, and no host path into a home folder. The check
// searches by pattern, so it knows no installation's values; what the repository defines itself is
// on the allow-lists below, each entry with its reason. A bare name (of a person, a host, a tenant,
// or a DNS name) has no pattern and is not caught. `scripts/check-docs.mjs` (`pnpm docs:check`)
// runs it over the tree, with Node's built-ins only.

/** The folders that are not searched: the Archi reference source, which is not the project's. */
export const EXCLUDED_FOLDERS = Object.freeze(['archi-master/']);

/** The kinds of value, as a finding names them. */
export const KINDS = Object.freeze({
  email: 'an e-mail address outside the names reserved for examples (RFC 2606)',
  private: 'an address of a private network outside the compose networks of infra/docker/',
  path: 'a host path into a home folder',
});

/**
 * The domains of an e-mail address that need no entry: the second-level names and the top-level
 * names that RFC 2606 reserves for examples and tests, with every name below them.
 */
export const EXAMPLE_DOMAINS = Object.freeze([
  'example.com',
  'example.net',
  'example.org',
  'example',
  'test',
  'invalid',
  'localhost',
]);

/**
 * What looks like an e-mail address and is none, or is the repository's own; each with its reason.
 * @type {readonly { pattern: RegExp, reason: string }[]}
 */
export const ALLOWED_ADDRESSES = Object.freeze([
  {
    pattern: /^git@github\.com$/i,
    reason: "the SSH user of GitHub's Git address in a clone URL, no mailbox",
  },
  {
    pattern: /@2x\.(png|svg|gif|jpe?g|webp)$/i,
    reason: "a file name with Archi's `@2x` for an icon's image at double size",
  },
]);

/**
 * The files whose addresses are not the project's to change; each with its reason.
 * @type {readonly { file: string, reason: string }[]}
 */
export const ALLOWED_FILES = Object.freeze([
  {
    file: 'packages/exchange/src/generated/exchange-xsd.ts',
    reason:
      "generated from the schemas in Archi's source (`pnpm generate:check` keeps it equal), whose " +
      'Dublin Core schema names the addresses of its authors',
  },
]);

/**
 * The private ranges: RFC 1918, the shared address space of RFC 6598, and the link-local range of
 * RFC 3927. An address in one of them belongs to a network of some installation unless the
 * repository defines that network itself.
 */
export const PRIVATE_RANGES = Object.freeze([
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  '169.254.0.0/16',
]);

/**
 * The private addresses that the repository uses beside its compose networks (which the check
 * reads from `infra/docker/*.yml`); each range with its reason.
 * @type {readonly { first: string, last: string, reason: string }[]}
 */
export const ALLOWED_PRIVATE = Object.freeze([
  {
    first: '10.231.0.0',
    last: '10.231.1.255',
    reason:
      'the start of the block 10.231.0.0/16 that holds the compose networks, and the range of ' +
      "HealthyData's development stack, 10.231.1.0/24, which infra/docker/README.md names so " +
      "that the stacks' networks stay clear of it",
  },
  {
    first: '10.231.20.0',
    last: '10.231.29.255',
    reason: "the OneDB-Scheduler's range, which infra/docker/README.md names for the same reason",
  },
]);

/**
 * The home folders that the repository names itself, inside a container; each with its reason.
 * @type {readonly { pattern: RegExp, reason: string }[]}
 */
export const ALLOWED_PATHS = Object.freeze([
  {
    pattern: /^\/home\/step(?![\w.-])/,
    reason: "the home folder of the smallstep CA image's user, inside the stacks' CA container",
  },
]);

// The local part and the domain of an address; the top-level name starts with a letter and has two
// characters at least, so that a version (`pnpm@10.1.0`) is no address.
const EMAIL =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@((?:[\p{L}\p{N}-]+\.)+\p{L}[\p{L}\p{N}-]+)/gu;
// An IPv4 address with an optional prefix length, not part of a longer dotted number (an OID).
const IPV4 = /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,3}))?(?!\.?\d)/g;
// A home folder on Linux or macOS, or a user's folder on Windows in any case (also with the
// backslashes of a string literal, with forward slashes, or under WSL's /mnt), with a name after it:
// the folder alone (`/home/`) or a placeholder (`/home/<user>`) names nobody. Not inside a web URL or
// a longer path, but after a file URL's `file://` (in any case, with or without a host) and right
// after an option's letter (`-v/home/…`). A URL of another scheme is not searched: a web URL's
// `/home/` is a route.
const HOME_PATH =
  /(?:(?<![\w.~/\\-])|(?<=[Ff][Ii][Ll][Ee]:\/\/[\w.-]*\/?)|(?<=(?:^|[^\w-])-[A-Za-z]))(?:\/home\/|\/Users\/|\/mnt\/[a-z]\/[Uu][Ss][Ee][Rr][Ss]\/|[A-Za-z]:(?:\\{1,2}|\/)[Uu][Ss][Ee][Rr][Ss](?:\\{1,2}|\/))(?=[\w.-])/g;

/**
 * The number of an IPv4 address, or undefined for one with an octet above 255.
 * @param {string} address
 * @returns {number | undefined}
 */
export function ipv4Number(address) {
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet > 255)) {
    return undefined;
  }
  return octets.reduce((number, octet) => number * 256 + octet, 0);
}

/**
 * The first and the last number of a CIDR range, or undefined for one that is malformed.
 * @param {string} cidr
 * @returns {{ first: number, last: number, prefix: number } | undefined}
 */
export function cidrRange(cidr) {
  const [address, prefixText, ...rest] = cidr.split('/');
  const number = ipv4Number(address ?? '');
  const prefix = Number(prefixText);
  if (
    number === undefined ||
    rest.length > 0 ||
    !/^\d{1,2}$/.test(prefixText ?? '') ||
    prefix > 32
  ) {
    return undefined;
  }
  const size = 2 ** (32 - prefix);
  const first = Math.floor(number / size) * size;
  return { first, last: first + size - 1, prefix };
}

/**
 * The subnets of the compose files, from their `subnet:` lines.
 * @param {Iterable<string>} texts the texts of `infra/docker/*.yml`
 * @returns {{ first: number, last: number, prefix: number }[]}
 */
export function composeSubnets(texts) {
  const subnets = [];
  for (const text of texts) {
    for (const match of text.matchAll(/^\s*-?\s*subnet:\s*['"]?([\d./]+)/gm)) {
      const range = cidrRange(match[1] ?? '');
      if (range !== undefined) {
        subnets.push(range);
      }
    }
  }
  return subnets;
}

/**
 * Whether the compose files are among the repository's files.
 * @param {string} file relative to the repository root, with forward slashes
 */
export function isComposeFile(file) {
  return /^infra\/docker\/[^/]+\.ya?ml$/.test(file);
}

/**
 * Whether the check searches the file: one that Git tracks or would add, outside
 * {@link EXCLUDED_FOLDERS} and {@link ALLOWED_FILES}.
 * @param {string} file relative to the repository root, with forward slashes
 */
export function isSearched(file) {
  return (
    !EXCLUDED_FOLDERS.some((folder) => file.startsWith(folder)) &&
    !ALLOWED_FILES.some((allowed) => allowed.file === file)
  );
}

/**
 * Whether an e-mail address is allowed: its domain is reserved for examples, or it is on
 * {@link ALLOWED_ADDRESSES}.
 * @param {string} address
 * @param {string} domain
 */
export function isAllowedAddress(address, domain) {
  const name = domain.toLowerCase();
  return (
    EXAMPLE_DOMAINS.some((example) => name === example || name.endsWith(`.${example}`)) ||
    ALLOWED_ADDRESSES.some(({ pattern }) => pattern.test(address))
  );
}

const PRIVATE = PRIVATE_RANGES.map(
  (cidr) => /** @type {NonNullable<ReturnType<typeof cidrRange>>} */ (cidrRange(cidr)),
);
const ALLOWED_RANGES = ALLOWED_PRIVATE.map(({ first, last }) => ({
  first: /** @type {number} */ (ipv4Number(first)),
  last: /** @type {number} */ (ipv4Number(last)),
}));

/**
 * Whether an address, with the prefix length written after it if any, is a private one that the
 * repository does not define: in a private range, not in a compose network or on
 * {@link ALLOWED_PRIVATE}, and not a range as wide as the private range it lies in, written with
 * its own network address (`10.0.0.0/8` names the range itself, no network of an installation; a
 * host's address with a wide prefix length, as an interface listing prints it, still names a host).
 * @param {string} address
 * @param {string | undefined} prefixText
 * @param {{ first: number, last: number }[]} subnets the compose networks
 */
export function isForeignPrivate(address, prefixText, subnets) {
  const number = ipv4Number(address);
  if (number === undefined) {
    return false;
  }
  const block = PRIVATE.find(({ first, last }) => number >= first && number <= last);
  if (block === undefined) {
    return false;
  }
  const prefix = prefixText === undefined ? undefined : Number(prefixText);
  if (prefix !== undefined && prefix <= block.prefix && number % 2 ** (32 - prefix) === 0) {
    return false;
  }
  return ![...subnets, ...ALLOWED_RANGES].some(
    ({ first, last }) => number >= first && number <= last,
  );
}

/**
 * The values of an installation in the files, by their pattern: each with its file, line, column,
 * and kind, but not the value, so that the check's output does not spread it.
 * @param {Map<string, string>} files the searched files' texts, by path relative to the root
 * @param {{ first: number, last: number }[]} subnets the compose networks ({@link composeSubnets})
 * @returns {{ file: string, line: number, column: number, kind: string }[]}
 */
export function installationValues(files, subnets) {
  /** @type {{ file: string, line: number, column: number, kind: string }[]} */
  const found = [];
  for (const [file, text] of files) {
    if (!isSearched(file)) {
      continue;
    }
    text.split(/\r?\n/).forEach((line, index) => {
      /** @param {number} at @param {string} kind */
      const add = (at, kind) => found.push({ file, line: index + 1, column: at + 1, kind });
      for (const match of line.matchAll(EMAIL)) {
        if (!isAllowedAddress(match[0], match[1] ?? '')) {
          add(match.index ?? 0, KINDS.email);
        }
      }
      for (const match of line.matchAll(IPV4)) {
        if (isForeignPrivate(match[1] ?? '', match[2], subnets)) {
          add(match.index ?? 0, KINDS.private);
        }
      }
      for (const match of line.matchAll(HOME_PATH)) {
        const rest = line.slice(match.index);
        if (!ALLOWED_PATHS.some(({ pattern }) => pattern.test(rest))) {
          add(match.index ?? 0, KINDS.path);
        }
      }
    });
  }
  return found;
}
