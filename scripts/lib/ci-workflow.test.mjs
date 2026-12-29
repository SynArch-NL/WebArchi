// The workflow .github/workflows/ci.yml. The collecting job `CI result`, the one check of it that
// the ruleset of `main` requires: its shape, and its judgement run with bash for the cases that
// matter; GitHub counts a job skipped by its `if:` as passed, so it must fail on anything but green.
// The one job outside it, which announces how the daily run ended (#381): held as a whole, with its
// runner and its setup, as it alone has a right to write.
// The repository's lock of the jobs: in place, and taken by scripts/stack-lock.sh (its own tests).
// And what guards the workflow's own skip rules (#320): the script that decides that a pull request
// is documentation only, run against a temporary repository; every `if:`, every step, every
// `with:`, every `env:`, and every `|| true` of the project's steps, listed here, with the keys that
// the workflow, a job, and a step may have, so that a job or a step cannot be skipped, removed,
// pointed elsewhere, or allowed to fail without a change of this file; and the actions, pinned by
// commit.
//
// What this file deliberately does not hold of the other jobs, because it belongs to where the
// workflow runs and not to the project, and must be changeable without an edit here:
// - the two steps of the lock, beyond what the project needs of them (one wait step per job, taken
//   through scripts/stack-lock.sh, never allowed to fail, before the load of the job; one release
//   step, after the stack is down): their wording, their conditions, and their keys are left out of
//   every list below by their two names;
// - `runs-on`, `permissions` (but a right to write, which is held), `concurrency`, and an `env` of
//   the workflow or of a job: held out of the lists of keys by name, and not read;
// - the steps that set up Node and pnpm: which they are, how many, in which order, and what they
//   are named (they are told by their action); only that the checkout is first and the
//   installation precedes the commands;
// - the secrets: the `env` of the step that validates them, the `with` of the step that makes the
//   token, and the `token` of the checkout of HealthyData.
// A line of those kinds can therefore weaken a run without a failing test here; it is reviewed as
// a change of the workflow itself.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { KEPT_AS, KEPT_IN } from '../../tests/gui/compare/kept.ts';
import { REPO_ROOT } from './healthydata.mjs';

/**
 * @typedef {{ name?: string, id?: string, if?: string, run?: string, uses?: string,
 *   with?: Record<string, unknown>, env?: Record<string, string> }} Step
 * @typedef {string | Record<string, string>} Permissions
 * @typedef {{ name: string, if?: string, needs?: string | string[], permissions?: Permissions,
 *   outputs?: Record<string, string>, steps: Step[] }} Job
 * @typedef {{ name: string, on: Record<string, { types?: string[] } | null | unknown[]>,
 *   permissions?: Permissions, jobs: Record<string, Job> }} Workflow
 */

const WORKFLOW_TEXT = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
/** @type {Workflow} */
const workflow = parse(WORKFLOW_TEXT);

/**
 * @param {string} name
 * @returns {Job}
 */
function jobOf(name) {
  const found = workflow.jobs[name];
  if (found === undefined) {
    throw new Error(`The workflow has no job ${name}`);
  }
  return found;
}

/** The two steps of the lock, which the lists below leave out (see the header). */
const WAIT = "Wait for the repository's lock";
const RELEASE = "Release the repository's lock";
/** The actions that set up Node and pnpm, whose steps the lists below leave out too. */
const SETUP_ACTIONS = ['actions/setup-node', 'pnpm/action-setup'];

/**
 * The action of a step, without the commit it is pinned by; nothing for a command.
 * @param {Step} step
 * @returns {string | undefined}
 */
function actionOf(step) {
  return step.uses === undefined ? undefined : String(step.uses).split('@')[0];
}

/** @param {Step} step */
function isLockStep(step) {
  return step.name === WAIT || step.name === RELEASE;
}

/**
 * A step that sets up Node or pnpm: told by the action it uses, whatever it is named, since a name
 * on such a step is the setup's to give (see the header). A step with a command is never one, so
 * that a command cannot hide behind the action of a setup, and a step under one of the lock's two
 * names is a step of the lock.
 * @param {Step} step
 */
function isSetupStep(step) {
  return (
    step.run === undefined && !isLockStep(step) && SETUP_ACTIONS.includes(actionOf(step) ?? '')
  );
}

/**
 * What a step is called in the lists below: a setup step by its action, whatever it is named; any
 * other step by its name, else its command, else its action.
 * @param {Step} step
 * @returns {string}
 */
function stepKey(step) {
  if (isSetupStep(step)) {
    return actionOf(step) ?? '';
  }
  return step.name ?? step.run ?? actionOf(step) ?? '';
}

/**
 * The project's steps of a job: every step but the two of the lock.
 * @param {string} name
 * @returns {Step[]}
 */
function projectSteps(name) {
  return jobOf(name).steps.filter((step) => !isLockStep(step));
}

/**
 * Every project step of the workflow, with what it is called in a list: `<job>: <step>`.
 * @returns {[string, Step][]}
 */
function everyProjectStep() {
  return Object.keys(workflow.jobs).flatMap((name) =>
    projectSteps(name).map(
      (step) => /** @type {[string, Step]} */ ([`${name}: ${stepKey(step)}`, step]),
    ),
  );
}

const job = jobOf('ci-result');

/** The job that says how the daily run ended: it runs after CI result, so that one cannot need it. */
const ANNOUNCE = 'announce-daily-run';

/**
 * As GitHub runs a `run:` step on Linux: bash --noprofile --norc -eo pipefail.
 * @param {string} script
 * @param {Record<string, string | undefined>} env
 * @param {string} [cwd]
 */
function runStep(script, env, cwd) {
  return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
    ...(cwd === undefined ? {} : { cwd }),
  });
}

/**
 * The exit code of the judgement of `CI result` for the results of the jobs it needs. A pull
 * request has no audit of the dependencies, every other event has one.
 * @param {{ event?: string, draft?: string, changes?: string, code?: string, checks: string,
 *   smoke: string, audit?: string, others?: string[] }} results
 */
function judge({
  event = 'pull_request',
  draft = 'false',
  changes = 'success',
  code = 'true',
  checks,
  smoke,
  audit = event === 'pull_request' ? 'skipped' : 'success',
  others = [],
}) {
  const [step] = job.steps;
  const results = [changes, checks, smoke, audit, ...others].join(' ');
  return runStep(step?.run ?? 'exit 99', {
    EVENT: event,
    DRAFT: draft,
    RESULTS: results,
    AUDIT: audit,
    CHANGES: changes,
    CODE: code,
    NEEDS: '{}',
  }).status;
}

describe('the lock of the jobs', () => {
  const JOBS = ['checks', 'integration-smoke'];
  /** @param {string} name */
  const lockSteps = (name) => jobOf(name).steps.filter((step) => step.name === WAIT);

  it("takes the repository's lock in both jobs, through its script", () => {
    for (const name of JOBS) {
      expect(lockSteps(name)).toHaveLength(1);
      expect(lockSteps(name)[0]?.run).toBe('bash scripts/stack-lock.sh --ci');
      expect(Object.keys(lockSteps(name)[0] ?? {}), name).not.toContain('continue-on-error');
    }
    expect(WORKFLOW_TEXT).not.toContain('smoke.lock');
    expect(WORKFLOW_TEXT).not.toContain('.ci-locks');
  });

  it('has the two steps of the lock in those jobs, once each, and in no other job', () => {
    // The lists of this file leave a step with one of these two names out, so no further step may
    // carry one: a project step renamed to one of them would otherwise be held by nothing.
    for (const [name, found] of Object.entries(workflow.jobs)) {
      const expected = JOBS.includes(name) ? [WAIT, RELEASE] : [];
      expect(
        found.steps.filter(isLockStep).map((step) => step.name),
        name,
      ).toEqual(expected);
    }
  });

  it('takes the lock before the load of the job, and frees it after the stack is down', () => {
    /** @param {string} name */
    const order = (name) => jobOf(name).steps.map(stepKey);
    const checks = order('checks');
    expect(checks.indexOf(WAIT)).toBeLessThan(checks.indexOf('pnpm test'));
    expect(checks.indexOf(WAIT)).toBeLessThan(checks.indexOf('pnpm test:performance'));
    expect(checks.indexOf('pnpm compare:archi')).toBeLessThan(checks.indexOf(RELEASE));
    expect(checks.indexOf('pnpm build')).toBeLessThan(checks.indexOf('pnpm compare:archi'));
    const smoke = order('integration-smoke');
    expect(smoke.indexOf(WAIT)).toBeLessThan(smoke.indexOf('Start smoke stack'));
    expect(smoke.indexOf('Stop smoke stack')).toBeLessThan(smoke.indexOf(RELEASE));
  });
});

describe('how the lists tell a setup step', () => {
  const PNPM = 'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115';
  const NODE = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';

  it('by the action it uses, whatever it is named', () => {
    // A name on a setup step is free (see the header): the step stays a setup step, under the
    // same key in every list, so that its `with:`, `env:`, and `if:` are held as before.
    /** @type {[string, string][]} */
    const setups = [
      [PNPM, 'pnpm/action-setup'],
      [NODE, 'actions/setup-node'],
    ];
    for (const [uses, action] of setups) {
      expect(isSetupStep({ uses })).toBe(true);
      expect(isSetupStep({ name: 'Set up the tools', uses })).toBe(true);
      expect(stepKey({ name: 'Set up the tools', uses })).toBe(action);
      expect(stepKey({ uses })).toBe(action);
    }
  });

  it('never a step with a command, another action, or a name of the lock', () => {
    // A command behind the action of a setup is a project step, under the name it hides behind,
    // so the lists of the steps and of the forgiven lines see it.
    const hidden = { name: 'Set up pnpm', uses: PNPM, run: 'pnpm lint || true' };
    expect(isSetupStep(hidden)).toBe(false);
    expect(stepKey(hidden)).toBe('Set up pnpm');
    expect(isSetupStep({ uses: PNPM, run: 'true' })).toBe(false);
    expect(isSetupStep({ name: 'actions/setup-node', run: 'true' })).toBe(false);
    expect(isSetupStep({ name: 'pnpm/action-setup', uses: 'another/action-setup@v1' })).toBe(false);
    expect(isSetupStep({ uses: 'actions/setup-node-of-another@v1' })).toBe(false);
    expect(isSetupStep({ uses: 'actions/checkout@v7' })).toBe(false);
    // The lock's two names stay the lock's: the count of the lock's steps refuses such a step.
    expect(isSetupStep({ name: WAIT, uses: PNPM })).toBe(false);
    expect(isLockStep({ name: WAIT, uses: PNPM })).toBe(true);
  });
});

describe('the job CI result', () => {
  it('runs always, after every other job but the announcing one, under the name the ruleset requires', () => {
    expect(job.name).toBe('CI result');
    expect(job.if).toBe('always()');
    const others = Object.keys(workflow.jobs).filter(
      (name) => name !== 'ci-result' && name !== ANNOUNCE,
    );
    expect([job.needs].flat().sort()).toEqual(others.sort());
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

  it('needs every job in the daily run: the checks of main as merged, the smoke suite, the audit', () => {
    const daily = { event: 'schedule', draft: '' };
    expect(judge({ ...daily, checks: 'success', smoke: 'success' })).toBe(0);
    expect(judge({ ...daily, checks: 'skipped', smoke: 'success' })).toBe(1);
    expect(judge({ ...daily, checks: 'failure', smoke: 'skipped' })).toBe(1);
    // The daily smoke run does not wait for green checks, and neither failure hides the other.
    expect(judge({ ...daily, checks: 'failure', smoke: 'success' })).toBe(1);
    expect(judge({ ...daily, checks: 'failure', smoke: 'failure' })).toBe(1);
    expect(judge({ ...daily, checks: 'cancelled', smoke: 'success' })).toBe(1);
    expect(judge({ ...daily, checks: 'success', smoke: 'failure' })).toBe(1);
    expect(judge({ ...daily, checks: 'success', smoke: 'skipped' })).toBe(1);
    expect(judge({ ...daily, checks: 'success', smoke: 'success', audit: 'failure' })).toBe(1);
    expect(judge({ ...daily, checks: 'success', smoke: 'success', audit: 'skipped' })).toBe(1);
    expect(judge({ ...daily, checks: 'success', smoke: 'success', audit: 'cancelled' })).toBe(1);
  });

  it('allows a pull request the one skip of the audit, and no other', () => {
    expect(judge({ checks: 'success', smoke: 'success', audit: 'skipped' })).toBe(0);
    expect(judge({ checks: 'success', smoke: 'skipped', audit: 'skipped' })).toBe(1);
    expect(judge({ checks: 'skipped', smoke: 'success', audit: 'skipped' })).toBe(1);
    // An audit that ran on a pull request after all is judged as any job.
    expect(judge({ checks: 'success', smoke: 'success', audit: 'success' })).toBe(0);
    expect(judge({ checks: 'success', smoke: 'success', audit: 'failure' })).toBe(1);
    // The skip that is allowed is the audit's: a skipped smoke suite beside an audit that ran is red.
    expect(judge({ checks: 'success', smoke: 'skipped', audit: 'success' })).toBe(1);
  });

  it('judges a job added to needs without an edit of the step', () => {
    expect(judge({ checks: 'success', smoke: 'success', others: ['success'] })).toBe(0);
    expect(judge({ checks: 'success', smoke: 'success', others: ['failure'] })).toBe(1);
    expect(judge({ checks: 'success', smoke: 'success', others: ['skipped'] })).toBe(1);
    expect(
      judge({
        event: 'schedule',
        draft: '',
        checks: 'success',
        smoke: 'success',
        others: ['skipped'],
      }),
    ).toBe(1);
  });

  it('is red without any result to judge', () => {
    expect(judge({ changes: '', checks: '', smoke: '', audit: '' })).toBe(1);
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
    expect(jobOf('checks').needs).toBe('changes');
    expect(jobOf('checks').if).toBe("needs.changes.outputs.code == 'true'");
    expect(jobOf('integration-smoke').needs).toEqual(['changes', 'checks']);
  });

  it('needs every job on a run by hand', () => {
    expect(
      judge({ event: 'workflow_dispatch', draft: '', checks: 'success', smoke: 'success' }),
    ).toBe(0);
    expect(
      judge({ event: 'workflow_dispatch', draft: '', checks: 'skipped', smoke: 'success' }),
    ).toBe(1);
    expect(
      judge({
        event: 'workflow_dispatch',
        draft: '',
        checks: 'success',
        smoke: 'success',
        audit: 'skipped',
      }),
    ).toBe(1);
  });
});

describe('the job that announces how the daily run ended (#381)', () => {
  const announce = jobOf(ANNOUNCE);

  it('runs in the daily run alone, whatever the other jobs concluded, after all of them', () => {
    // CI result cannot catch a skip of this job, as it does for every other; so the job checks
    // nothing (its steps are below), and its condition and its place are held here.
    expect(announce.if).toBe("always() && github.event_name == 'schedule'");
    const others = Object.keys(workflow.jobs).filter((name) => name !== ANNOUNCE);
    expect([announce.needs].flat().sort()).toEqual(others.sort());
  });

  it('runs the script of the repository on a GitHub-hosted runner, and has nothing else', () => {
    // The whole job, so that no step, no input of a step, and no key can be added to it unseen; the
    // jobs it needs are held above.
    expect({ ...announce, needs: [] }).toEqual({
      name: 'Announce the daily run',
      if: "always() && github.event_name == 'schedule'",
      needs: [],
      permissions: { contents: 'read', issues: 'write' },
      'runs-on': 'ubuntu-latest',
      steps: [
        {
          uses: expect.stringMatching(/^actions\/checkout@/),
          with: { 'persist-credentials': false },
        },
        {
          uses: expect.stringMatching(/^actions\/setup-node@/),
          with: { 'node-version-file': '.nvmrc' },
        },
        {
          name: 'Open, update, or close the issue of the daily run',
          env: { NEEDS: '${{ toJSON(needs) }}', GITHUB_TOKEN: '${{ github.token }}' },
          run: 'node scripts/announce-daily-run.mjs',
        },
      ],
    });
  });

  it('is the only one with a right to write', () => {
    // Without a key, the workflow or a job would have what the settings of the repository give.
    expect(workflow.permissions).toBeDefined();
    /** @type {[string, Permissions | undefined][]} */
    const others = [
      ['the workflow', workflow.permissions],
      ...Object.entries(workflow.jobs)
        .filter(([name]) => name !== ANNOUNCE)
        .map(
          ([name, found]) =>
            /** @type {[string, Permissions | undefined]} */ ([name, found.permissions]),
        ),
    ];
    for (const [name, permissions] of others) {
      // `write-all`, or a permission of its own.
      expect(JSON.stringify(permissions ?? {}), name).not.toContain('write');
    }
  });
});

describe('when the workflow runs', () => {
  it('runs on a pull request when it is opened, reopened, or marked ready, not on a push', () => {
    expect(workflow.on.pull_request).toEqual({
      types: ['opened', 'reopened', 'ready_for_review'],
    });
    expect(workflow.on.push).toBeUndefined();
    expect(Object.keys(workflow.on).sort()).toEqual([
      'pull_request',
      'schedule',
      'workflow_dispatch',
    ]);
  });

  it('runs nothing on a draft but CI result, which is red for it', () => {
    expect(jobOf('changes').if).toBe('github.event.pull_request.draft != true');
    // checks and integration-smoke need changes, and only integration-smoke runs `always()`, which
    // its own draft condition stops; the audit runs on no pull request.
    expect(jobOf('checks').if).not.toContain('always()');
    expect(jobOf('integration-smoke').if).toContain('github.event.pull_request.draft != true');
    expect(jobOf('dependency-audit').if).toBe("github.event_name != 'pull_request'");
    expect(judge({ draft: 'true', changes: 'skipped', checks: 'skipped', smoke: 'skipped' })).toBe(
      1,
    );
  });
});

describe('what the jobs check', () => {
  /** @type {Record<string, string>} */
  const scripts = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).scripts;
  const INSTALL = 'pnpm install --frozen-lockfile';
  const INSTALL_BROWSER = 'pnpm --filter @webarchi/gui-tests exec playwright install chromium';

  /**
   * The project steps of a job in three parts: the checkout, which is first; the setup, of which
   * only the installation's place is held; and what follows the installation.
   * @param {string} name
   */
  function parts(name) {
    const steps = projectSteps(name);
    const install = steps.findIndex((step) => step.run === INSTALL);
    expect(stepKey(steps[0] ?? {}), `${name}: the checkout is first`).toBe('actions/checkout');
    expect(install, `${name}: the installation`).toBeGreaterThan(0);
    // The installation is a command and nothing else, as the commands behind it.
    expect(steps[install], name).toEqual({ run: INSTALL });
    return { before: steps.slice(1, install), after: steps.slice(install + 1) };
  }

  it("runs the commands of `pnpm check` in the checks job, then the build and the comparison with Archi's images: no more, no fewer, in its order", () => {
    const commands = (scripts.check ?? '').split(' && ');
    expect(commands).toContain('pnpm docs:check');
    expect(commands).toContain('pnpm typecheck');
    expect(commands.length).toBeGreaterThanOrEqual(8);
    const { before, after } = parts('checks');
    // Between the checkout and the installation: the setup of Node and pnpm, and nothing else.
    expect(before.filter((step) => !isSetupStep(step))).toEqual([]);
    // Behind the installation: the commands of `pnpm check`, the build, and the comparison with
    // Archi's images (#388), each a step that is its command and nothing else, and before the last
    // the browser that it needs. Compared as whole steps, so that a step that only carries the name
    // of a command, or a command with a key beside it, is not one of them. Last, the evidence of a
    // comparison that failed: the images of the views that it named, whose folder the comparison says.
    expect(after).toEqual([
      ...[...commands, 'pnpm build'].map((run) => ({ run })),
      { name: 'Install the browser of the comparison with Archi', run: INSTALL_BROWSER },
      { run: 'pnpm compare:archi', id: 'compare-archi' },
      {
        name: "Keep the images of the views that differ from Archi's",
        if: "failure() && steps.compare-archi.outcome == 'failure'",
        uses: expect.stringMatching(/^actions\/upload-artifact@/),
        with: {
          name: KEPT_AS,
          path: KEPT_IN,
          'if-no-files-found': 'warn',
        },
      },
    ]);
    for (const command of [...commands, 'pnpm build', 'pnpm compare:archi']) {
      expect(scripts[command.replace(/^pnpm /, '')], command).toBeDefined();
    }
  });

  it('runs the smoke suite and the GUI tests against the smoke stack, each step with its command', () => {
    const steps = projectSteps('integration-smoke');
    const { before, after } = parts('integration-smoke');
    expect(before.filter((step) => !isSetupStep(step)).map(stepKey)).toEqual([
      'Validate HealthyData checkout credentials',
    ]);
    expect(after.map(stepKey)).toEqual([
      'Create the HealthyData checkout token',
      'Check out HealthyData main',
      'Start smoke stack',
      'Run smoke suite',
      'Install the browser of the GUI tests',
      'Run GUI tests',
      'Collect container logs',
      'Keep smoke evidence',
      'Stop smoke stack',
    ]);
    /** @param {string} name */
    const command = (name) => steps.find((step) => step.name === name)?.run;
    expect(command('Start smoke stack')).toBe(scripts['stack:test:up']);
    expect(command('Run smoke suite')).toBe(scripts['smoke:integration']);
    expect(command('Install the browser of the GUI tests')).toBe(INSTALL_BROWSER);
    expect(command('Run GUI tests')).toBe('pnpm test:gui');
    expect(scripts['test:gui']).toBe('pnpm --filter @webarchi/gui-tests test:gui');
    expect(command('Stop smoke stack')).toBe(scripts['stack:test:down']);
  });

  it('audits the dependencies and the base images in the daily run and a run by hand, with the scripts of the repository', () => {
    const audit = jobOf('dependency-audit');
    expect(audit.if).toBe("github.event_name != 'pull_request'");
    expect(audit.needs).toBeUndefined();
    const steps = projectSteps('dependency-audit');
    expect(stepKey(steps[0] ?? {})).toBe('actions/checkout');
    // The checkout, the setup, and the two audits, each a command and nothing else; the second one
    // runs whatever the first one found (#319).
    const audits = [
      { run: 'pnpm audit:dependencies' },
      { run: 'pnpm images:check', if: '!cancelled()' },
    ];
    expect(steps.slice(1).filter((step) => !isSetupStep(step))).toEqual(audits);
    expect(steps.slice(-2)).toEqual(audits);
    expect(scripts['audit:dependencies']).toBe('node scripts/audit-dependencies.mjs');
    expect(scripts['images:check']).toBe('node scripts/base-images.mjs check');
    expect(workflow.on.schedule).toEqual([{ cron: '0 5 * * *' }]);
  });

  it('checks the contributor licence agreement on every event, after nothing, so that only a draft skips it (#525)', () => {
    const agreement = jobOf('contributor-agreement');
    expect(agreement.needs).toBeUndefined();
    expect(agreement.if).toBe('github.event.pull_request.draft != true');
    const steps = projectSteps('contributor-agreement');
    expect(stepKey(steps[0] ?? {})).toBe('actions/checkout');
    // The checkout, the setup of Node, and the check as a command and nothing else.
    expect(steps.slice(1).filter((step) => !isSetupStep(step))).toEqual([
      {
        name: 'Check that the author signed the agreement',
        run: 'node scripts/check-contributor-agreement.mjs',
      },
    ]);
    // An author who did not sign makes the pull request red, also one of documentation only.
    expect(judge({ checks: 'success', smoke: 'success', others: ['failure'] })).toBe(1);
    expect(judge({ code: 'false', checks: 'skipped', smoke: 'skipped', others: ['failure'] })).toBe(
      1,
    );
    expect(judge({ code: 'false', checks: 'skipped', smoke: 'skipped', others: ['success'] })).toBe(
      0,
    );
  });

  it('judges the jobs in one step of CI result, and determines the changed paths in the first job', () => {
    expect(job.steps.map(stepKey)).toEqual(['Judge the jobs']);
    expect(jobOf('changes').steps.map(stepKey)).toEqual([
      'actions/checkout',
      'Classify the changed files',
      "Check out the Archi submodule for the documents' paths",
      'actions/setup-node',
      'Check the paths in the documents',
    ]);
    expect(Object.keys(workflow.jobs)).toEqual([
      'changes',
      'checks',
      'integration-smoke',
      'dependency-audit',
      'contributor-agreement',
      'ci-result',
      ANNOUNCE,
    ]);
  });

  it('hands the answer of the classifying step to the jobs, and the results of the jobs to the judging step', () => {
    // The two scripts are run below and above with an environment of this file's making; what the
    // workflow gives them is held here. A constant in one of these places (`code: 'false'`,
    // `RESULTS: success`) would make a pull request green without its checks.
    expect(jobOf('changes').outputs).toEqual({ code: '${{ steps.filter.outputs.code }}' });
    const classifier = jobOf('changes').steps.filter((step) => step.id === 'filter');
    expect(classifier.map(stepKey)).toEqual(['Classify the changed files']);
    expect(classifier[0]?.env).toEqual({
      EVENT_NAME: '${{ github.event_name }}',
      BASE_REF: '${{ github.base_ref }}',
    });
    expect(job.steps[0]?.env).toEqual({
      EVENT: '${{ github.event_name }}',
      DRAFT: '${{ github.event.pull_request.draft }}',
      RESULTS: "${{ join(needs.*.result, ' ') }}",
      AUDIT: '${{ needs.dependency-audit.result }}',
      CHANGES: '${{ needs.changes.result }}',
      CODE: '${{ needs.changes.outputs.code }}',
      NEEDS: '${{ toJSON(needs) }}',
    });
    // The only job with outputs, and the only step with that id.
    for (const [name, found] of Object.entries(workflow.jobs)) {
      if (name !== 'changes') {
        expect(found.outputs, name).toBeUndefined();
        expect(
          found.steps.filter((step) => step.id === 'filter'),
          name,
        ).toEqual([]);
      }
    }
  });

  it('checks the documents of a pull request that changes documentation only, without the checks', () => {
    const steps = jobOf('changes').steps;
    const docsOnly = "steps.filter.outputs.code == 'false'";
    /** @param {(step: Step) => boolean} predicate */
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
    expect(steps[node]?.with?.['node-version-file']).toBe('.nvmrc');
    for (const at of [submodule, node, check]) {
      expect(steps[at]?.if).toBe(docsOnly);
    }
  });
});

describe('what the workflow, a job, and a step may hold', () => {
  // The keys that belong to where the workflow runs (see the header): left out by name, not read.
  const NOT_THE_PROJECTS = ['runs-on', 'permissions', 'concurrency', 'env'];
  /** @param {object} holder */
  const projectKeys = (holder) =>
    Object.keys(holder).filter((key) => !NOT_THE_PROJECTS.includes(key));

  it('has no key of the workflow or of a job but the listed ones', () => {
    // So no `defaults` (a shell that runs nothing), `strategy` (an empty matrix), `timeout-minutes`,
    // `container`, `services`, or `continue-on-error`.
    expect(projectKeys(workflow)).toEqual(['name', 'on', 'jobs']);
    const allowed = ['name', 'if', 'needs', 'outputs', 'steps'];
    for (const [name, found] of Object.entries(workflow.jobs)) {
      expect(
        projectKeys(found).filter((key) => !allowed.includes(key)),
        name,
      ).toEqual([]);
    }
  });

  it('has no key of a project step but the listed ones', () => {
    // So no `shell`, `working-directory`, `continue-on-error`, or `timeout-minutes`; `with` and
    // `env` are listed below, `if` under "what may be skipped or may fail".
    const allowed = ['name', 'id', 'if', 'run', 'uses', 'with', 'env'];
    for (const [key, step] of everyProjectStep()) {
      expect(
        Object.keys(step).filter((found) => !allowed.includes(found)),
        key,
      ).toEqual([]);
      // A step is a command or an action, never both and never neither; `with` belongs to an action.
      expect(
        [step.run, step.uses].filter((found) => found !== undefined),
        key,
      ).toHaveLength(1);
      if (step.with !== undefined) {
        expect(step.uses, key).toBeDefined();
      }
    }
  });

  it('gives a `with:` to the listed steps only, each the listed one', () => {
    /** @type {Record<string, unknown>} */
    const found = {};
    for (const [key, step] of everyProjectStep()) {
      if (isSetupStep(step)) {
        // The setup's steps are not listed; whatever they are, they read the version of the
        // repository and may only add the store's cache.
        expect(
          Object.keys(step.with ?? {}).filter((name) => name !== 'cache'),
          key,
        ).toEqual(actionOf(step) === 'actions/setup-node' ? ['node-version-file'] : []);
        if (actionOf(step) === 'actions/setup-node') {
          expect(step.with?.['node-version-file'], key).toBe('.nvmrc');
        }
      } else if (step.with !== undefined) {
        found[key] = step.with;
      }
    }
    // The secrets are not this file's to hold (see the header).
    const token = found['integration-smoke: Create the HealthyData checkout token'];
    expect(token).toBeDefined();
    // The token is for the repository that the checkout below names.
    expect(token).toMatchObject({ repositories: 'Trilibre' });
    delete found['integration-smoke: Create the HealthyData checkout token'];
    const healthydata = /** @type {Record<string, unknown>} */ ({
      .../** @type {object} */ (found['integration-smoke: Check out HealthyData main'] ?? {}),
    });
    delete healthydata.token;
    found['integration-smoke: Check out HealthyData main'] = healthydata;
    expect(found).toEqual({
      // The checkouts of the repository: the run's own ref, never a `ref:` of their own. All of
      // the history for the comparison with the base; the Archi reference source for the tests.
      'changes: actions/checkout': { 'fetch-depth': 0 },
      'checks: actions/checkout': { submodules: true },
      'integration-smoke: actions/checkout': { submodules: true },
      'contributor-agreement: actions/checkout': { 'fetch-depth': 0 },
      // The job that may write issues leaves no token in the checkout.
      'announce-daily-run: actions/checkout': { 'persist-credentials': false },
      // HealthyData always follows the current main.
      'integration-smoke: Check out HealthyData main': {
        repository: 'SynArch-NL/Trilibre',
        ref: 'main',
        path: '.cache/healthydata',
      },
      // The images of the comparison with Archi's that failed, and nothing else.
      "checks: Keep the images of the views that differ from Archi's": {
        name: KEPT_AS,
        path: KEPT_IN,
        'if-no-files-found': 'warn',
      },
      'integration-smoke: Keep smoke evidence': {
        name: 'smoke-evidence',
        path: 'test-results/',
        'if-no-files-found': 'ignore',
      },
    });
  });

  it('gives an `env:` to the listed steps only', () => {
    const withEnv = everyProjectStep()
      .filter(([, step]) => step.env !== undefined)
      .map(([key]) => key);
    expect(withEnv).toEqual([
      // Held above, with the expressions.
      'changes: Classify the changed files',
      // The secrets (see the header).
      'integration-smoke: Validate HealthyData checkout credentials',
      // Held below.
      'integration-smoke: Collect container logs',
      // Held above, with the expressions.
      'ci-result: Judge the jobs',
      // Held above, with the expressions.
      'announce-daily-run: Open, update, or close the issue of the daily run',
    ]);
    const logs = jobOf('integration-smoke').steps.find(
      (step) => step.name === 'Collect container logs',
    );
    // Compose needs the variables to read the logs; their values do not matter.
    expect(logs?.env).toEqual({
      HEALTHYDATA_REVISION: 'unknown',
      WEBARCHI_CA_PROVISIONER_PASSWORD: 'unknown',
      WEBARCHI_POSTGRES_PASSWORD: 'unknown',
    });
  });
});

describe('what may be skipped or may fail', () => {
  const DOCS_ONLY = "steps.filter.outputs.code == 'false'";

  it('has no job and no step that may fail without failing its job', () => {
    expect(WORKFLOW_TEXT).not.toContain('continue-on-error');
    for (const [name, found] of Object.entries(workflow.jobs)) {
      expect(Object.keys(found), name).not.toContain('continue-on-error');
      for (const step of found.steps) {
        expect(Object.keys(step), `${name}: ${stepKey(step)}`).not.toContain('continue-on-error');
      }
    }
  });

  it('gives a condition to the listed jobs and project steps only, each the listed one', () => {
    /** @type {Record<string, string>} */
    const conditions = {};
    for (const [name, found] of Object.entries(workflow.jobs)) {
      if (found.if !== undefined) {
        conditions[name] = found.if;
      }
    }
    for (const [key, step] of everyProjectStep()) {
      if (step.if !== undefined) {
        conditions[key] = step.if;
      }
    }
    expect(conditions).toEqual({
      // The jobs. A draft runs nothing; the checks run for code; the smoke suite after green
      // checks, and in the daily run whatever the checks concluded (it answers another question:
      // whether the newest HealthyData main still works); the audit on no pull request; the
      // contributor licence agreement on all but a draft; CI result always; the announcement after
      // the daily run, whatever it concluded.
      changes: 'github.event.pull_request.draft != true',
      checks: "needs.changes.outputs.code == 'true'",
      'integration-smoke':
        "always() && (github.event_name == 'schedule' || needs.checks.result == 'success') && github.event.pull_request.draft != true",
      'dependency-audit': "github.event_name != 'pull_request'",
      'contributor-agreement': 'github.event.pull_request.draft != true',
      'ci-result': 'always()',
      'announce-daily-run': "always() && github.event_name == 'schedule'",
      // The check of the documents, which runs here when the checks job does not.
      "changes: Check out the Archi submodule for the documents' paths": DOCS_ONLY,
      'changes: actions/setup-node': DOCS_ONLY,
      'changes: Check the paths in the documents': DOCS_ONLY,
      // The second audit, so that a finding of the first one does not hide its own.
      'dependency-audit: pnpm images:check': '!cancelled()',
      // What ends a job: the evidence and the stack. No step that checks anything.
      "checks: Keep the images of the views that differ from Archi's":
        "failure() && steps.compare-archi.outcome == 'failure'",
      'integration-smoke: Collect container logs': 'failure()',
      'integration-smoke: Keep smoke evidence': 'always()',
      'integration-smoke: Stop smoke stack':
        "always() && steps.repository-lock.outcome == 'success'",
    });
  });

  it('lets a command of a project step fail unnoticed in the listed lines only', () => {
    // `|| true` and its kin, and a shell that goes on after a failure.
    const forgiving = /\|\|\s*(true|:|exit 0|echo)\b|\|\|\s*$|set \+e|set \+o/;
    /** @type {string[]} */
    const lines = [];
    for (const [key, step] of everyProjectStep()) {
      for (const line of (step.run ?? '').split('\n')) {
        if (forgiving.test(line)) {
          lines.push(`${key}: ${line.trim()}`);
        }
      }
    }
    expect(lines).toEqual([
      // grep ends with 1 when no line is left, which is the answer "documentation only".
      'changes: Classify the changed files: code=$(echo "$changed" | grep -Ev \'^docs/|^[^/]+\\.md$\' || true)',
      // The logs are evidence of a failure that has failed the job already.
      'integration-smoke: Collect container logs: docker compose --project-name webarchi-smoke --file infra/docker/docker-compose.test.yml logs --no-color > test-results/stack.log 2>&1 || true',
    ]);
  });
});

describe('the actions', () => {
  it('are the listed ones, each pinned by one commit, with its release in a comment', () => {
    const uses = WORKFLOW_TEXT.split('\n').filter((line) => /^\s*(- )?uses:/.test(line));
    /** @type {Map<string, Set<string>>} */
    const pins = new Map();
    for (const line of uses) {
      const match = /^\s*(?:- )?uses: ([\w.-]+\/[\w.-]+)@([0-9a-f]{40}) # v\d+\.\d+\.\d+$/.exec(
        line,
      );
      expect(match, line.trim()).not.toBeNull();
      const [, action = '', commit = ''] = match ?? [];
      pins.set(action, (pins.get(action) ?? new Set()).add(commit));
    }
    expect([...pins.keys()].sort()).toEqual([
      'actions/checkout',
      'actions/create-github-app-token',
      'actions/setup-node',
      'actions/upload-artifact',
      'pnpm/action-setup',
    ]);
    for (const [action, commits] of pins) {
      expect(commits.size, action).toBe(1);
    }
    const steps = Object.values(workflow.jobs).flatMap((found) => found.steps);
    expect(uses).toHaveLength(steps.filter((step) => step.uses !== undefined).length);
  });
});

describe('the script that decides that a pull request is documentation only', () => {
  const script = jobOf('changes').steps.find((step) => step.id === 'filter')?.run ?? 'exit 99';
  /** @type {string[]} */
  const folders = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  /**
   * A repository with `origin/main` and a pull request's head on top of it.
   * @param {{ change: (write: (path: string, text?: string) => void, git: (...args: string[]) => string) => void,
   *   mainMovesOn?: boolean }} options
   */
  function repository({ change, mainMovesOn = false }) {
    const folder = mkdtempSync(join(tmpdir(), 'webarchi-ci-classify-'));
    folders.push(folder);
    /** @param {...string} args */
    const git = (...args) =>
      execFileSync('git', args, {
        cwd: folder,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          PATH: process.env.PATH,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_SYSTEM: '/dev/null',
          GIT_AUTHOR_NAME: 'test',
          GIT_AUTHOR_EMAIL: 'test@example.org',
          GIT_COMMITTER_NAME: 'test',
          GIT_COMMITTER_EMAIL: 'test@example.org',
        },
      });
    /**
     * @param {string} path
     * @param {string} [text]
     */
    const write = (path, text = `${path}\n`) => {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    };
    git('init', '--quiet', '--initial-branch', 'main');
    write('README.md');
    write('docs/testing.md');
    write('apps/web/src/main.ts');
    write('apps/web/README.md');
    git('add', '.');
    git('commit', '--quiet', '--message', 'main');
    git('switch', '--quiet', '--create', 'change');
    change(write, git);
    git('add', '--all');
    git('commit', '--quiet', '--allow-empty', '--message', 'change');
    if (mainMovesOn) {
      // As GitHub checks a pull request out: the merge of its head into a main that moved on.
      git('switch', '--quiet', 'main');
      write('apps/web/src/other.ts');
      git('add', '.');
      git('commit', '--quiet', '--message', 'main moves on');
      git('switch', '--quiet', '--detach', 'main');
      git('merge', '--quiet', '--no-ff', '--message', 'merge', 'change');
    }
    git('update-ref', 'refs/remotes/origin/main', 'main');
    return folder;
  }

  /**
   * What the step writes to its outputs.
   * @param {Parameters<typeof repository>[0]} options
   * @param {{ event?: string, base?: string }} [run]
   */
  function classify(options, { event = 'pull_request', base = 'main' } = {}) {
    const folder = repository(options);
    const output = join(folder, '.git', 'github-output');
    writeFileSync(output, '');
    const result = runStep(
      script,
      { EVENT_NAME: event, BASE_REF: base, GITHUB_OUTPUT: output, GIT_CONFIG_GLOBAL: '/dev/null' },
      folder,
    );
    expect(result.status, result.stderr).toBe(0);
    return readFileSync(output, 'utf8');
  }

  it('says documentation only for changes under docs/ and of Markdown in the root', () => {
    expect(classify({ change: (write) => write('docs/testing.md', 'changed\n') })).toBe(
      'code=false\n',
    );
    expect(
      classify({
        change: (write) => {
          write('README.md', 'changed\n');
          write('docs/adr/new.md');
          write('docs/images/figure.svg');
        },
      }),
    ).toBe('code=false\n');
  });

  it('says documentation only when main moved on with code, as the merge that GitHub checks out', () => {
    expect(
      classify({ change: (write) => write('docs/testing.md', 'changed\n'), mainMovesOn: true }),
    ).toBe('code=false\n');
    expect(
      classify({
        change: (write) => write('apps/web/src/main.ts', 'changed\n'),
        mainMovesOn: true,
      }),
    ).toBe('code=true\n');
  });

  it.each([
    ['a source file', 'apps/web/src/main.ts'],
    ['a new file in the root', 'package.json'],
    ['Markdown outside docs/ and the root, which a test may read', 'apps/web/README.md'],
    ['the workflow', '.github/workflows/ci.yml'],
    ['Markdown under .github/', '.github/pull_request_template.md'],
    ['a folder whose name starts with docs', 'docs-site/index.md'],
    ['a file in the root whose name only contains .md', 'notes.md.sh'],
  ])('says code for %s', (_what, path) => {
    expect(classify({ change: (write) => write(path, 'changed\n') })).toBe('code=true\n');
  });

  it('says code when one file of many is code', () => {
    expect(
      classify({
        change: (write) => {
          write('docs/testing.md', 'changed\n');
          write('README.md', 'changed\n');
          write('scripts/stack.mjs');
        },
      }),
    ).toBe('code=true\n');
  });

  it('says code for a file moved into docs/, by its old path, and for a removed source file', () => {
    expect(
      classify({ change: (_write, git) => git('mv', 'apps/web/src/main.ts', 'docs/main.ts') }),
    ).toBe('code=true\n');
    expect(
      classify({ change: (_write, git) => git('rm', '--quiet', 'apps/web/src/main.ts') }),
    ).toBe('code=true\n');
  });

  it('says code without any changed file, for another base than main, and outside a pull request', () => {
    expect(classify({ change: () => undefined })).toBe('code=true\n');
    const docs = {
      change: (/** @type {(path: string, text?: string) => void} */ write) =>
        write('docs/testing.md', 'changed\n'),
    };
    expect(classify(docs, { base: 'release' })).toBe('code=true\n');
    expect(classify(docs, { event: 'schedule', base: '' })).toBe('code=true\n');
    expect(classify(docs, { event: 'workflow_dispatch', base: '' })).toBe('code=true\n');
  });

  it('fails, and says nothing, when the changed files cannot be read', () => {
    const folder = repository({ change: (write) => write('docs/testing.md', 'changed\n') });
    execFileSync('git', ['update-ref', '-d', 'refs/remotes/origin/main'], { cwd: folder });
    const output = join(folder, '.git', 'github-output');
    writeFileSync(output, '');
    const result = runStep(
      script,
      { EVENT_NAME: 'pull_request', BASE_REF: 'main', GITHUB_OUTPUT: output },
      folder,
    );
    expect(result.status).not.toBe(0);
    expect(readFileSync(output, 'utf8')).toBe('');
  });
});
