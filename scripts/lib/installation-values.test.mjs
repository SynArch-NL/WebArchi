// The patterns and allow-lists of the check that keeps an installation's values out of the tree
// (issue #291; scripts/lib/installation-values.mjs). The values that must fail are put together at
// run time, so that this file passes the check it tests.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import {
  ALLOWED_FILES,
  cidrRange,
  composeSubnets,
  installationValues,
  isComposeFile,
  isSearched,
  KINDS,
} from './installation-values.mjs';

/** @param {...string} parts */
const at = (...parts) => parts.join('@');
/** @param {...string} parts */
const dotted = (...parts) => parts.join('.');
/** @param {...string} parts */
const slash = (...parts) => parts.join('/');

const COMPOSE = [
  'networks:',
  '  net-web:',
  '    ipam:',
  '      config:',
  '        - subnet: 10.231.17.0/24',
].join('\n');
const SUBNETS = composeSubnets([COMPOSE]);

/**
 * The findings in one file with the text `text`, as `line:column kind`.
 * @param {string} text
 */
function found(text, file = 'docs/commit-summaries/commit-summary-x.md') {
  return installationValues(new Map([[file, text]]), SUBNETS).map(
    ({ line, column, kind }) => `${line}:${column} ${kind}`,
  );
}

describe('the e-mail addresses', () => {
  it('fails on an address outside the names reserved for examples, by line and column', () => {
    expect(found(`# Summary\n\nThe first admin is ${at('someone', 'company.nl')}.\n`)).toEqual([
      `3:20 ${KINDS.email}`,
    ]);
    expect(found(at('a', 'b.nl'))).toEqual([`1:1 ${KINDS.email}`]);
    // A name that only ends like a reserved one, or holds it in the middle, is none.
    expect(found(at('x', 'notexample.org'))).toHaveLength(1);
    expect(found(at('x', 'example.org.mail.nl'))).toHaveLength(1);
    // Unicode, as a mailbox can be.
    expect(found(at('kim', 'bücher.de'))).toHaveLength(1);
  });

  it('passes the names that RFC 2606 reserves, with the names below them, in any case', () => {
    const reserved = [
      at('admin', 'example.org'),
      at('Victim', 'Example.org'),
      at('a', 'mail.example.com'),
      at('b', 'example.net'),
      at('admin', 'webarchi-smoke.test'),
      at('kim', 'bücher.example'),
      at('kim', 'xn--bcher-kva.example'),
      at('nobody', 'mail.invalid'),
      at('dev', 'app.localhost'),
    ];
    expect(found(reserved.join('\n'))).toEqual([]);
  });

  it('passes what looks like an address and is none: a version, a clone URL, an icon at 2x', () => {
    expect(found(`"packageManager": "${at('pnpm', '10.20.0')}"`)).toEqual([]);
    expect(found(`git clone ${at('git', 'github.com')}:SynArch-NL/WebArchi.git`)).toEqual([]);
    expect(found(`/icons/${at('folder-default', '2x.png')}`)).toEqual([]);
    expect(found('import { x } from "@webarchi/core";')).toEqual([]);
  });
});

describe('the addresses of a private network', () => {
  it('fails on one outside the compose networks and the allow-list, in every private range', () => {
    for (const address of [
      dotted('192', '168', '178', '20'),
      dotted('172', '20', '0', '5'),
      dotted('10', '1', '2', '3'),
      dotted('100', '100', '1', '1'),
      dotted('169', '254', '10', '10'),
      `${dotted('192', '168', '0', '0')}/24`,
    ]) {
      expect(found(`The router is at \`${address}\`.`), address).toEqual([`1:19 ${KINDS.private}`]);
    }
  });

  it("passes the compose networks, read from the compose files, and the allow-list's ranges", () => {
    expect(found('The gateway `10.231.17.1`, the web `10.231.17.10`, `10.231.17.0/24`.')).toEqual(
      [],
    );
    // Outside the compose file of this test, so only the files make it the repository's.
    expect(found('`10.231.18.1`')).toHaveLength(1);
    // HealthyData's and the OneDB-Scheduler's documented ranges, to their last address.
    expect(found('`10.231.1.0/24`, `10.231.1.255`, `10.231.20.0`, `10.231.29.255`.')).toEqual([]);
  });

  it("fails just past each end of the allow-list's ranges, which hold no example ranges", () => {
    for (const address of [
      dotted('10', '230', '255', '255'),
      dotted('10', '231', '2', '0'),
      dotted('10', '231', '19', '255'),
      dotted('10', '231', '30', '0'),
      // A router's usual address, and the tests' former example ranges: the tests use RFC 5737's.
      dotted('10', '0', '0', '1'),
      dotted('10', '9', '8', '7'),
    ]) {
      expect(found(`\`${address}\``), address).toEqual([`1:2 ${KINDS.private}`]);
    }
  });

  it('passes a range as wide as the private range it lies in, and public or reserved addresses', () => {
    expect(found('`10.0.0.0/8`, `10.0.0.0/7`, `172.16.0.0/12`, `192.168.0.0/16`.')).toEqual([]);
    expect(found('`127.0.0.1`, `0.0.0.0`, `192.0.2.1`, `198.51.100.7`, `203.0.113.10`.')).toEqual(
      [],
    );
    // An OID or a longer dotted number, also one that starts or ends like a private address, and
    // an octet above 255 are no address.
    expect(found('`1.3.6.1.5.5.7.3.1`, `10.0.300.1`')).toEqual([]);
    expect(
      found(`${dotted('172', '16', '5', '4', '1')} ${dotted('2', '192', '168', '5', '4')}`),
    ).toEqual([]);
  });

  it("fails on a host's address with a wide prefix length, which is not its range's own", () => {
    for (const address of [
      `${dotted('10', '20', '30', '40')}/8`,
      `${dotted('192', '168', '1', '20')}/16`,
      `${dotted('172', '20', '5', '1')}/12`,
      `${dotted('192', '168', '1', '20')}/0`,
      `${dotted('10', '4', '0', '0')}/7`,
    ]) {
      expect(found(`\`${address}\``), address).toEqual([`1:2 ${KINDS.private}`]);
    }
  });

  it('reads the subnets of a compose file, quoted or not, and skips a malformed one', () => {
    expect(
      composeSubnets([
        "  - subnet: '10.231.12.0/24'\n  - subnet: 10.231.13.0/\n  - subnet: 10.231.14.0/24/8\n",
      ]).map(({ first, last }) => [first, last]),
    ).toEqual([[cidrRange('10.231.12.0/24')?.first, cidrRange('10.231.12.0/24')?.last]]);
    expect(cidrRange('10.231.12.7/24')).toEqual({
      first: 10 * 2 ** 24 + 231 * 2 ** 16 + 12 * 2 ** 8,
      last: 10 * 2 ** 24 + 231 * 2 ** 16 + 12 * 2 ** 8 + 255,
      prefix: 24,
    });
    expect(cidrRange('10.231.12.0/33')).toBeUndefined();
    expect(cidrRange('10.231.12.0')).toBeUndefined();
    expect(cidrRange('10.231.12.0/24/8')).toBeUndefined();
    expect(isComposeFile('infra/docker/docker-compose.test.yml')).toBe(true);
    expect(isComposeFile('infra/docker/pki/x.yml')).toBe(false);
  });
});

describe('the host paths', () => {
  it('fails on a home folder on Linux, macOS, Windows, and under WSL', () => {
    for (const path of [
      `/${slash('home', 'someone', 'code')}`,
      `/${slash('Users', 'someone', 'code')}`,
      `C:${['', 'Users', 'someone'].join('\\')}`,
      `C:${['', 'Users', 'someone'].join('\\\\')}`,
      `c:/${slash('users', 'someone')}`,
      `/${slash('mnt', 'c', 'Users', 'someone')}`,
      // Windows paths in any case.
      `D:${['', 'USERS', 'someone'].join('\\')}`,
      `/${slash('mnt', 'd', 'USERS', 'someone')}`,
    ]) {
      expect(found(`See \`${path}\`.`), path).toEqual([`1:6 ${KINDS.path}`]);
    }
  });

  it("fails on a home folder in a file URL and right after an option's letter", () => {
    const home = `/${slash('home', 'someone')}`;
    expect(found(`file://${home}/x`)).toEqual([`1:8 ${KINDS.path}`]);
    expect(found(`file:///C:/${slash('Users', 'someone')}`)).toEqual([`1:9 ${KINDS.path}`]);
    // A file URL with a host, and its scheme in another case.
    expect(found(`file://localhost${home}/x`)).toEqual([`1:17 ${KINDS.path}`]);
    expect(found(`file://localhost/C:/${slash('Users', 'someone')}`)).toEqual([
      `1:18 ${KINDS.path}`,
    ]);
    expect(found(`FILE://${home}/x`)).toEqual([`1:8 ${KINDS.path}`]);
    expect(found(`File:///D:/${slash('Users', 'someone')}`)).toEqual([`1:9 ${KINDS.path}`]);
    expect(found(`docker run -v${home}:/x`)).toEqual([`1:14 ${KINDS.path}`]);
    expect(found(`-I${home}/include`)).toEqual([`1:3 ${KINDS.path}`]);
  });

  it("passes the CA image's home in its container, a route, and a URL's path", () => {
    expect(found('`ca_data:/home/step` and `cat /home/step/certs/root_ca.crt`')).toEqual([]);
    expect(found('fetch(`/users/${id}`) and https://example.org/home/x and /api/Users/')).toEqual(
      [],
    );
    // A dash and a letter inside a word are no option.
    expect(found('https://a-b/home/x and node-v/home/x')).toEqual([]);
    // The folder alone, or with a placeholder, names nobody.
    expect(found('`/home/`, `/Users/`, `C:\\Users\\`, `/home/<user>/code`')).toEqual([]);
    // A user named like the CA's is no exception.
    expect(found(`/${slash('home', 'stepper')}`)).toHaveLength(1);
  });
});

describe('the files', () => {
  it('searches every file but the Archi source and the generated schemas, a summary too', () => {
    expect(isSearched('docs/commit-summaries/commit-summary-x.md')).toBe(true);
    expect(isSearched('apps/app-api/test/codes.test.ts')).toBe(true);
    expect(isSearched('archi-master/README.md')).toBe(false);
    expect(found(at('someone', 'company.nl'), 'archi-master/x.xsd')).toEqual([]);
    for (const { file } of ALLOWED_FILES) {
      expect(isSearched(file)).toBe(false);
    }
  });

  it("keeps the allowed generated file what it says: Archi's schemas, generated", () => {
    for (const { file } of ALLOWED_FILES) {
      expect(readFileSync(join(REPO_ROOT, file), 'utf8')).toMatch(/^\/\/ Generated by scripts\//);
    }
  });

  it('names no value in a finding, only its place and kind', () => {
    const value = at('someone', 'company.nl');
    const findings = installationValues(new Map([['a.md', `x ${value}`]]), SUBNETS);
    expect(findings).toEqual([{ file: 'a.md', line: 1, column: 3, kind: KINDS.email }]);
    expect(JSON.stringify(findings)).not.toContain('company');
  });
});
