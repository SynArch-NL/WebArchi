// The collecting job `CI result` of .github/workflows/ci.yml, the one check the ruleset of `main`
// requires (decision B21): its shape, and its judgement run with bash for the cases that matter.
// GitHub counts a job skipped by its `if:` as passed, so this job must fail on anything but green.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { REPO_ROOT } from './healthydata.mjs';

const workflow = parse(readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8'));
const job = workflow.jobs['ci-result'];

function judge({ event = 'pull_request', draft = 'false', checks, smoke, others = [] }) {
  const [step] = job.steps;
  // As GitHub runs a `run:` step on Linux: bash --noprofile --norc -eo pipefail.
  const results = [checks, smoke, ...others].join(' ');
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run], {
    env: {
      PATH: process.env.PATH,
      EVENT: event,
      DRAFT: draft,
      RESULTS: results,
      CHECKS: checks,
      NEEDS: '{}',
    },
    encoding: 'utf8',
  });
  return result.status;
}

describe('the lock of the jobs', () => {
  const lockSteps = (name) =>
    workflow.jobs[name].steps.filter((step) => step.name === "Wait for the repository's lock");

  it("holds the repository's own lock in both jobs, with no way around it", () => {
    for (const name of ['checks', 'integration-smoke']) {
      const [step, ...others] = lockSteps(name);
      expect(others).toHaveLength(0);
      expect(step.run).toContain('lock=/var/lib/ci-locks/webarchi.lock');
    }
    const text = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(text).not.toContain('smoke.lock');
    expect(text).not.toContain('.ci-locks');
  });

  it('stops the job when the lock file is missing, instead of running unlocked', () => {
    for (const name of ['checks', 'integration-smoke']) {
      const [step] = lockSteps(name);
      const result = spawnSync(
        'bash',
        [
          '--noprofile',
          '--norc',
          '-eo',
          'pipefail',
          '-c',
          step.run.replace('/var/lib/ci-locks/webarchi.lock', '/nonexistent/webarchi.lock'),
        ],
        { env: { PATH: process.env.PATH, RUNNER_TEMP: tmpdir() }, encoding: 'utf8' },
      );
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('::error::/nonexistent/webarchi.lock is missing');
    }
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
    expect(judge({ checks: '', smoke: '' })).toBe(1);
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
