// The workflow .github/workflows/ci.yml. The collecting job `CI result`, the one check the ruleset
// of `main` requires: its shape, and its judgement run with bash for the cases that
// matter; GitHub counts a job skipped by its `if:` as passed, so it must fail on anything but green.
// The repository's lock of the jobs: in place, and taken by scripts/stack-lock.sh (its own tests).

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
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
  const WAIT = "Wait for the repository's lock";
  const RELEASE = "Release the repository's lock";
  const lockStep = (name) => workflow.jobs[name].steps.find((step) => step.name === WAIT);

  it("takes the repository's lock in both jobs, through its script", () => {
    for (const name of JOBS) {
      expect(workflow.jobs[name].steps.filter((step) => step.name === WAIT)).toHaveLength(1);
      expect(lockStep(name).run).toBe('bash scripts/stack-lock.sh --ci');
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

describe('when the workflow runs', () => {
  it('runs on a pull request when it is opened, reopened, or marked ready, not on a push', () => {
    expect(workflow.on.pull_request.types).toEqual(['opened', 'reopened', 'ready_for_review']);
    expect(workflow.on.push).toBeUndefined();
    expect(Object.keys(workflow.on).sort()).toEqual([
      'pull_request',
      'schedule',
      'workflow_dispatch',
    ]);
  });

  it('runs nothing on a draft but CI result, which is red for it', () => {
    expect(workflow.jobs.changes.if).toBe('github.event.pull_request.draft != true');
    // checks and integration-smoke need changes, and only integration-smoke runs `always()`, which
    // its own draft condition stops.
    expect(workflow.jobs.checks.if).not.toContain('always()');
    expect(workflow.jobs['integration-smoke'].if).toContain(
      'github.event.pull_request.draft != true',
    );
    expect(judge({ draft: 'true', changes: 'skipped', checks: 'skipped', smoke: 'skipped' })).toBe(
      1,
    );
  });
});

describe('what the jobs check', () => {
  const scripts = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).scripts;

  it('runs every command of `pnpm check` in the checks job, in its order, none skipped or allowed to fail', () => {
    const commands = scripts.check.split(' && ');
    expect(commands).toContain('pnpm docs:check');
    const steps = workflow.jobs.checks.steps.filter((step) => commands.includes(step.run));
    expect(steps.map((step) => step.run)).toEqual(commands);
    for (const step of steps) {
      expect(step.if, step.run).toBeUndefined();
      expect(step['continue-on-error'], step.run).toBeUndefined();
    }
  });

  it('checks the documents of a pull request that changes documentation only, without the checks', () => {
    const steps = workflow.jobs.changes.steps;
    const docsOnly = "steps.filter.outputs.code == 'false'";
    const index = (predicate) => steps.findIndex(predicate);
    const filter = index((step) => step.id === 'filter');
    const submodule = index(
      (step) => step.run === 'git submodule update --init --depth 1 archi-master',
    );
    const node = index((step) => String(step.uses).startsWith('actions/setup-node@'));
    const check = index((step) => step.run === scripts['docs:check']);
    expect(scripts['docs:check']).toBe('node scripts/check-docs.mjs');
    expect(filter).toBeGreaterThanOrEqual(0);
    expect([submodule, node, check].every((at) => at > filter)).toBe(true);
    expect(submodule).toBeLessThan(check);
    expect(node).toBeLessThan(check);
    expect(node, 'the step reads .nvmrc').toBeGreaterThan(-1);
    expect(steps[node].with['node-version-file']).toBe('.nvmrc');
    for (const at of [submodule, node, check]) {
      expect(steps[at].if).toBe(docsOnly);
      expect(steps[at]['continue-on-error']).toBeUndefined();
    }
  });
});
