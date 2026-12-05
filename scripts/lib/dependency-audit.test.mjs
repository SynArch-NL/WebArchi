// The audit of the dependencies (#320): the judgement of scripts/lib/dependency-audit.mjs, and
// scripts/audit-dependencies.mjs run as a command with a stand-in for `pnpm` on the PATH, so that
// no test asks the registry.

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  PRODUCTION_LEVEL,
  SEVERITIES,
  describeAdvisory,
  judgeAudits,
  reaches,
  readReport,
} from './dependency-audit.mjs';
import { REPO_ROOT } from './healthydata.mjs';

/**
 * A report as `pnpm audit --json` prints it.
 * @param {...{ severity: string, module?: string, paths?: string[] }} advisories
 */
function report(...advisories) {
  return JSON.stringify({
    advisories: Object.fromEntries(
      advisories.map(
        ({ severity, module = 'some-package', paths = ['apps__web>some-package'] }, index) => [
          String(1000 + index),
          {
            findings: [{ version: '1.0.0', paths }],
            id: 1000 + index,
            title: `A defect of ${module}`,
            module_name: module,
            vulnerable_versions: '<1.0.1',
            patched_versions: '>=1.0.1',
            severity,
            url: `https://example.org/advisories/${1000 + index}`,
          },
        ],
      ),
    ),
    metadata: { vulnerabilities: {}, dependencies: 1 },
  });
}

const CLEAN = report();

describe('the report of an audit', () => {
  it('is read with its advisories, their severity, and where they come from', () => {
    const { advisories } = readReport(
      report({ severity: 'high', module: 'left', paths: ['.>a>left', '.>b>left'] }),
    );
    expect(advisories).toEqual([
      {
        id: '1000',
        severity: 'high',
        module: 'left',
        title: 'A defect of left',
        url: 'https://example.org/advisories/1000',
        vulnerable: '<1.0.1',
        patched: '>=1.0.1',
        paths: ['.>a>left', '.>b>left'],
      },
    ]);
    expect(describeAdvisory(/** @type {typeof advisories[0]} */ (advisories[0]))).toBe(
      'high: left <1.0.1, fixed in >=1.0.1: A defect of left ' +
        '(https://example.org/advisories/1000); .>a>left and 1 more',
    );
    expect(readReport(CLEAN).advisories).toEqual([]);
  });

  it.each([
    ['no output', ''],
    ['text', 'ERR_PNPM_AUDIT_BAD_RESPONSE  The audit endpoint responded with 503'],
    ['an error object', '{"error":{"code":"ERR_PNPM_AUDIT_BAD_RESPONSE"}}'],
    ['a report without its metadata', '{"advisories":{}}'],
    ['an array', '[]'],
    ['an advisory without a known severity', report({ severity: 'severe' })],
  ])('is refused when it is %s', (_what, output) => {
    expect(() => readReport(output)).toThrow();
  });
});

describe('the judgement of the audits', () => {
  it('fails from moderate on, for production dependencies', () => {
    expect(PRODUCTION_LEVEL).toBe('moderate');
    expect(SEVERITIES.filter((severity) => reaches(severity, PRODUCTION_LEVEL))).toEqual([
      'moderate',
      'high',
      'critical',
    ]);
    for (const severity of SEVERITIES) {
      const judgement = judgeAudits({ production: report({ severity }), development: CLEAN });
      expect(judgement.failed, severity).toBe(reaches(severity, PRODUCTION_LEVEL));
      expect(judgement.errors.length + judgement.warnings.length, severity).toBe(1);
    }
  });

  it('passes without advisories', () => {
    expect(judgeAudits({ production: CLEAN, development: CLEAN })).toEqual({
      failed: false,
      errors: [],
      warnings: [],
      notes: [
        'production dependencies: 0 advisories from moderate, 0 below it',
        'development dependencies: 0 advisories, reported only',
      ],
    });
  });

  it('reports the advisories against development dependencies, and fails nothing for them', () => {
    const judgement = judgeAudits({
      production: CLEAN,
      development: report({ severity: 'critical' }, { severity: 'high' }),
    });
    expect(judgement.failed).toBe(false);
    expect(judgement.errors).toEqual([]);
    expect(judgement.warnings).toHaveLength(2);
    expect(judgement.warnings[0]).toMatch(/^development dependency, critical: some-package /);
  });

  it('fails when the audit of the production dependencies gave no report', () => {
    const judgement = judgeAudits({ production: 'ECONNREFUSED', development: CLEAN });
    expect(judgement.failed).toBe(true);
    expect(judgement.errors[0]).toMatch(/gave no report, so nothing is known/);
  });

  it('warns, and fails nothing, when the audit of the development dependencies gave no report', () => {
    const judgement = judgeAudits({ production: CLEAN, development: '' });
    expect(judgement.failed).toBe(false);
    expect(judgement.warnings).toEqual([
      'the audit of the development dependencies gave no report (no JSON: no output)',
    ]);
  });
});

describe.runIf(process.platform === 'linux')('scripts/audit-dependencies.mjs', () => {
  /** @type {string[]} */
  const folders = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  /**
   * Runs the script with a `pnpm` that prints the given reports and ends as pnpm does: with 1 when
   * it found anything. `productionError` is what it prints on its error output for the production
   * dependencies, as pnpm does for an error of the registry or the network.
   * @param {{ production: string, development: string, productionError?: string,
   *   actions?: boolean }} outputs
   */
  function run({ production, development, productionError = '', actions = false }) {
    const bin = mkdtempSync(join(tmpdir(), 'webarchi-audit-bin-'));
    folders.push(bin);
    writeFileSync(join(bin, 'prod'), production);
    writeFileSync(join(bin, 'prod-error'), productionError);
    writeFileSync(join(bin, 'dev'), development);
    writeFileSync(
      join(bin, 'pnpm'),
      `#!/bin/sh
dir=$(dirname "$0")
printf '%s\\n' "$*" >> "$dir/calls"
[ "$1" = audit ] || exit 97
case "$2" in
  --prod) cat "$dir/prod"; cat "$dir/prod-error" >&2 ;;
  --dev) cat "$dir/dev" ;;
  *) exit 98 ;;
esac
exit 1
`,
    );
    chmodSync(join(bin, 'pnpm'), 0o755);
    return spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/audit-dependencies.mjs')], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        ...(actions ? { GITHUB_ACTIONS: 'true' } : {}),
      },
    });
  }

  it('ends with 0 without an advisory against a production dependency, also with ones of development', () => {
    const result = run({ production: CLEAN, development: report({ severity: 'critical' }) });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('warning: development dependency, critical: some-package');
    expect(result.stdout).toContain('No advisory from moderate against a production dependency.');
  });

  it('ends with 1 for an advisory against a production dependency, as an annotation in a run', () => {
    const result = run({
      production: report({ severity: 'high', module: 'left' }),
      development: report({ severity: 'high', module: 'right' }),
      actions: true,
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      '::error title=Dependency audit::production dependency, high: left',
    );
    expect(result.stdout).toContain(
      '::warning title=Dependency audit::development dependency, high: right',
    );
  });

  it('ends with 1 when the registry gave no report of the production dependencies', () => {
    const result = run({ production: 'ERR_PNPM_AUDIT_BAD_RESPONSE', development: CLEAN });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('gave no report');
  });

  it('ends with 1 for an error of the registry as pnpm gives it: nothing as a report, the error beside it', () => {
    const result = run({
      production: '',
      productionError: 'ERR_PNPM_AUDIT_BAD_RESPONSE The audit endpoint responded with 503\n',
      development: CLEAN,
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('the audit of the production dependencies gave no report');
    expect(result.stdout).toContain('ERR_PNPM_AUDIT_BAD_RESPONSE');
    expect(result.stdout).not.toContain('No advisory from moderate');
  });

  it('ends with 1 when pnpm printed nothing at all', () => {
    const result = run({ production: '', development: CLEAN });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('gave no report');
    expect(result.stdout).toContain('no output');
  });

  it('ends with 1 when pnpm is not there', () => {
    const result = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/audit-dependencies.mjs')],
      {
        encoding: 'utf8',
        env: { PATH: '/nonexistent' },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('pnpm did not run');
  });
});
