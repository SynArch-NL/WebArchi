// The workflow .github/workflows/ci.yml. The collecting job `CI result`, the one check the ruleset
// of `main` requires (decision B21): its shape, and its judgement run with bash for the cases that
// matter; GitHub counts a job skipped by its `if:` as passed, so it must fail on anything but green.
// The repository's lock of the jobs (decision B23): named, in place, really held, and required.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { REPO_ROOT } from './healthydata.mjs';

const workflow = parse(readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8'));
const job = workflow.jobs['ci-result'];

function judge({
  event = 'pull_request',
  draft = 'false',
  changes = 'success',
  code = 'true',
  checks,
  smoke,
  others = [],
}) {
  const [step] = job.steps;
  // As GitHub runs a `run:` step on Linux: bash --noprofile --norc -eo pipefail.
  const results = [changes, checks, smoke, ...others].join(' ');
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run], {
    env: {
      PATH: process.env.PATH,
      EVENT: event,
      DRAFT: draft,
      RESULTS: results,
      CHECKS: checks,
      CHANGES: changes,
      CODE: code,
      NEEDS: '{}',
    },
    encoding: 'utf8',
  });
  return result.status;
}

describe('the lock of the jobs', () => {
  const JOBS = ['checks', 'integration-smoke'];
  const LOCK = '/var/lib/ci-locks/webarchi.lock';
  const WAIT = "Wait for the repository's lock";
  const RELEASE = "Release the repository's lock";
  const lockStep = (name) => workflow.jobs[name].steps.find((step) => step.name === WAIT);

  /** Runs a job's lock step on another file, as GitHub runs a `run:` step on Linux. */
  function waitFor(name, file, runnerTemp) {
    return spawnSync(
      'bash',
      ['--noprofile', '--norc', '-eo', 'pipefail', '-c', lockStep(name).run.replace(LOCK, file)],
      { env: { PATH: process.env.PATH, RUNNER_TEMP: runnerTemp }, encoding: 'utf8' },
    );
  }

  it("names the repository's own lock in both jobs, and no other", () => {
    for (const name of JOBS) {
      expect(workflow.jobs[name].steps.filter((step) => step.name === WAIT)).toHaveLength(1);
      expect(lockStep(name).run).toContain(`lock=${LOCK}`);
      expect(lockStep(name)['continue-on-error']).toBeUndefined();
    }
    const text = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(text).not.toContain('smoke.lock');
    expect(text).not.toContain('.ci-locks');
  });

  it('takes the lock before the load of the job, and frees it after the stack is down', () => {
    const order = (name) => workflow.jobs[name].steps.map((step) => step.name ?? step.run);
    const checks = order('checks');
    expect(checks.indexOf(WAIT)).toBeLessThan(checks.indexOf('pnpm test'));
    expect(checks.indexOf(WAIT)).toBeLessThan(checks.indexOf('pnpm test:performance'));
    expect(checks.indexOf('pnpm build')).toBeLessThan(checks.indexOf(RELEASE));
    const smoke = order('integration-smoke');
    expect(smoke.indexOf(WAIT)).toBeLessThan(smoke.indexOf('Start smoke stack'));
    expect(smoke.indexOf('Stop smoke stack')).toBeLessThan(smoke.indexOf(RELEASE));
  });

  // flock and these paths exist on the runner's Linux, not on a Windows or macOS development machine.
  describe.runIf(process.platform === 'linux')('on Linux', () => {
    let directory = '';
    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), 'ci-lock-'));
    });
    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    it.each(JOBS)(
      'holds the lock after the step of %s ends, until its holder is ended',
      async (name) => {
        const file = join(directory, 'webarchi.lock');
        writeFileSync(file, '');
        expect(waitFor(name, file, directory).status).toBe(0);
        const holder = readFileSync(join(directory, 'repository-lock.pid'), 'utf8').trim();
        try {
          expect(spawnSync('flock', ['-n', file, 'true']).status).toBe(1);
        } finally {
          process.kill(Number(holder));
        }
        await expect
          .poll(() => spawnSync('flock', ['-n', file, 'true']).status, { timeout: 2000 })
          .toBe(0);
      },
    );

    it.each(JOBS)('stops %s when the lock file is missing, and does not create it', (name) => {
      const file = join(directory, 'webarchi.lock');
      const result = waitFor(name, file, directory);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain(`::error::${file} is missing`);
      expect(existsSync(file)).toBe(false);
    });

    it.runIf(process.getuid?.() !== 0).each(JOBS)(
      'stops %s when the lock file cannot be read',
      (name) => {
        const file = join(directory, 'webarchi.lock');
        writeFileSync(file, '');
        chmodSync(file, 0o000);
        const result = waitFor(name, file, directory);
        expect(result.status).toBe(1);
        expect(result.stdout).toContain(`::error::${file} is missing or not readable`);
      },
    );
  });
});

describe('the job CI result', () => {
  it('runs always, after every other job, under the name the ruleset requires', () => {
    expect(job.name).toBe('CI result');
    expect(job.if).toBe('always()');
    const others = Object.keys(workflow.jobs).filter((name) => name !== 'ci-result');
    expect([...job.needs].sort()).toEqual(others.sort());
    expect(job.steps).toHaveLength(1);
  });

  it('is green for a ready pull request whose jobs are green', () => {
    expect(judge({ checks: 'success', smoke: 'success' })).toBe(0);
  });

  it('is red for a draft, also when its checks are green and the smoke suite skipped', () => {
    expect(judge({ draft: 'true', checks: 'success', smoke: 'skipped' })).toBe(1);
    expect(judge({ draft: 'true', checks: 'success', smoke: 'success' })).toBe(1);
  });

  it('is red when the checks failed, and the smoke suite was skipped for it', () => {
    expect(judge({ checks: 'failure', smoke: 'skipped' })).toBe(1);
  });

  it('is red for a failed, cancelled, or skipped job of a ready pull request', () => {
    expect(judge({ checks: 'success', smoke: 'failure' })).toBe(1);
    expect(judge({ checks: 'success', smoke: 'cancelled' })).toBe(1);
    expect(judge({ checks: 'cancelled', smoke: 'skipped' })).toBe(1);
    expect(judge({ checks: 'success', smoke: 'skipped' })).toBe(1);
  });

  it('judges the daily run by its smoke suite alone', () => {
    expect(judge({ event: 'schedule', draft: '', checks: 'skipped', smoke: 'success' })).toBe(0);
    expect(judge({ event: 'schedule', draft: '', checks: 'skipped', smoke: 'failure' })).toBe(1);
  });

  it('judges a job added to needs without an edit of the step', () => {
    expect(judge({ checks: 'success', smoke: 'success', others: ['success'] })).toBe(0);
    expect(judge({ checks: 'success', smoke: 'success', others: ['failure'] })).toBe(1);
    expect(
      judge({
        event: 'schedule',
        draft: '',
        checks: 'skipped',
        smoke: 'success',
        others: ['skipped'],
      }),
    ).toBe(1);
  });

  it('is red without any result to judge', () => {
    expect(judge({ changes: '', checks: '', smoke: '' })).toBe(1);
  });

  it('is green for documentation only, when the changes job said so and the rest was skipped', () => {
    expect(judge({ code: 'false', checks: 'skipped', smoke: 'skipped' })).toBe(0);
  });

  it('is red for documentation only when a job failed or was cancelled', () => {
    expect(judge({ code: 'false', checks: 'failure', smoke: 'skipped' })).toBe(1);
    expect(judge({ code: 'false', checks: 'skipped', smoke: 'cancelled' })).toBe(1);
  });

  it('is red when the changes job did not succeed, whatever it said', () => {
    expect(judge({ changes: 'failure', code: '', checks: 'skipped', smoke: 'skipped' })).toBe(1);
    expect(judge({ changes: 'failure', code: 'false', checks: 'skipped', smoke: 'skipped' })).toBe(
      1,
    );
  });

  it('runs the checks only when the changes job found code', () => {
    expect(workflow.jobs.checks.needs).toBe('changes');
    expect(workflow.jobs.checks.if).toContain("needs.changes.outputs.code == 'true'");
    expect(workflow.jobs['integration-smoke'].needs).toEqual(['changes', 'checks']);
  });

  it('needs both jobs on a run by hand', () => {
    expect(
      judge({ event: 'workflow_dispatch', draft: '', checks: 'success', smoke: 'success' }),
    ).toBe(0);
    expect(
      judge({ event: 'workflow_dispatch', draft: '', checks: 'skipped', smoke: 'success' }),
    ).toBe(1);
  });
});
