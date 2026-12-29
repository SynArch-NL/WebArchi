// The issue in which a red daily run of CI shows (#381): what it says, and when it is opened, gets a
// line more, and is closed. scripts/announce-daily-run.mjs runs it in the job `announce-daily-run`
// of .github/workflows/ci.yml, the one job that may write issues.
//
// - One issue per failure, not per day: a red run opens an issue when none is open, else it adds its
//   line to the open one. The next green run closes that one, with a comment that links the run.
// - The repository is public, and so is the issue: it says which jobs did not succeed, by the names
//   that the workflow gives them, and nothing that a job printed or put out.
// - Anyone can open an issue, with this title and with this mark. So only an issue that the
//   workflow's own account wrote is read further, changed, or closed; GitHub gives that name to
//   nobody else. The mark in its text says whether its last word was red or green, and of which run.
// - What GitHub does not answer is tried again, all of it: every try reads the issues first, so it
//   finds what an earlier one did whose answer was lost.

/** The account that writes with the token of a workflow run. */
export const AUTHOR = 'github-actions[bot]';

/** The subject of GitHub's mail too, also of the one that tells of the close: what failed comes first. */
export const TITLE = 'The daily run of CI on main failed and has to be green again';

/** The job that judges the others: named only when nothing else explains the red run. */
const COLLECTING_JOB = 'ci-result';

/**
 * The pauses between the tries, in minutes: a disturbance at GitHub of twenty minutes loses no
 * announcement, and the job still ends.
 */
const PAUSES = [1, 5, 15];

const MARK = /<!-- daily-run: (red|green) (\d+) -->/u;

/**
 * @typedef {{ id: number, number: number, attempt: number, commit: string, repository: string }} Run
 *   A run of the workflow. `id` grows from run to run and stays when a run is started again, which
 *   `attempt` counts; `number` is what GitHub shows; `repository` is its address in a browser.
 * @typedef {Record<string, { result: string }>} Needs
 *   The jobs before this one, as the workflow's context `needs` holds them.
 * @typedef {(method: 'GET' | 'POST' | 'PATCH', path: string, body?: object) => Promise<unknown>} Call
 * @typedef {{ number: number, open: boolean, body: string, last: 'red' | 'green', run: number }} OwnIssue
 */

/** GitHub refuses the call itself, so the same call would get the same answer. */
class Refused extends Error {}

/**
 * The calls to GitHub for one repository.
 * @param {{ fetch: typeof globalThis.fetch, api: string, token: string }} options `api` is the
 *   address of the repository in GitHub's API
 * @returns {Call}
 */
export function callsTo({ fetch, api, token }) {
  return async (method, path, body) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) {
      const answer = text.replace(/\s+/gu, ' ').slice(0, 200);
      // 429 asks to come back later, and from 500 on the fault is GitHub's.
      const passes = response.status === 429 || response.status >= 500;
      throw new (passes ? Error : Refused)(
        `GitHub answered ${method} ${path} with ${response.status}: ${answer}`,
      );
    }
    return JSON.parse(text);
  };
}

/**
 * The jobs that did not succeed; none for a green run. A cancelled or skipped job counts, as it does
 * for `CI result`: the daily run needs every job.
 * @param {Needs} needs
 */
export function jobsNotGreen(needs) {
  if (needs[COLLECTING_JOB] === undefined) {
    throw new Error(`The results hold no ${COLLECTING_JOB}, so they do not say how the run ended.`);
  }
  const all = Object.entries(needs)
    .map(([job, { result }]) => ({ job, result }))
    .filter(({ result }) => result !== 'success');
  const others = all.filter(({ job }) => job !== COLLECTING_JOB);
  return others.length === 0 ? all : others;
}

/**
 * @param {OwnIssue['last']} last
 * @param {Run} run
 */
function markOf(last, run) {
  return `<!-- daily-run: ${last} ${run.id} -->`;
}

/**
 * Where GitHub shows the attempts of a run.
 * @param {Run} run
 */
function attemptsOf({ id, repository }) {
  return `${repository}/actions/runs/${id}/attempts/`;
}

/** @param {Run} run */
function linkOf(run) {
  const { number, attempt } = run;
  const name = attempt === 1 ? `Run ${number}` : `Run ${number}, attempt ${attempt}`;
  return `[${name}](${attemptsOf(run)}${attempt})`;
}

/**
 * The mark with the line of a red run under it, which is how both a new and an open issue get it.
 * @param {Run} run
 * @param {{ job: string, result: string }[]} jobs
 */
function redLine(run, jobs) {
  const ended = jobs.map(({ job, result }) => `\`${job}\` ${result}`).join(', ');
  return `${markOf('red', run)}\n- ${linkOf(run)} of commit ${run.commit}: ${ended}`;
}

/**
 * @param {Run} run
 * @param {{ job: string, result: string }[]} jobs
 */
function newBody(run, jobs) {
  return `The daily run of CI on \`main\` did not end green. The workflow opened this issue, adds a line under "What happened" for every further red run, and closes the issue at the next green one. A person takes it up from here.

## Why

The daily run is the only run that checks \`main\` as it is merged, runs it against the newest \`main\` of Trilibre, and audits the dependencies. While it is red, a second break does not show.

## What happened

The jobs that did not succeed, the newest run first:

${redLine(run, jobs)}

The run shows the step that failed, with its log; [docs/testing.md, "CI"](${run.repository}/blob/main/docs/testing.md#ci) says what each job does.

## Expected

Every job of the daily run succeeds.

## Steps to reproduce

Start the workflow CI by hand on \`main\`, or run the commands of the job that failed on the commit of the run.

## Scope

The cause of the red run. A cause that a green run leaves in place, such as a test that fails now and then, gets an issue of its own, as this one closes at the next green run.

## Acceptance criteria

- The daily run is green.
`;
}

/**
 * The issues that this script wrote, the newest first. The newest hundred are enough: the workflow
 * writes one per failure.
 * @param {Call} call
 * @returns {Promise<OwnIssue[]>}
 */
async function ownIssues(call) {
  const query = new URLSearchParams({
    creator: AUTHOR,
    state: 'all',
    sort: 'created',
    direction: 'desc',
    per_page: '100',
  });
  /** @typedef {{ number: number, state: string, body: string | null, user: { login: string } | null, pull_request?: unknown }} Issue */
  const issues = /** @type {Issue[]} */ (await call('GET', `/issues?${query}`));
  return issues.flatMap(({ number, state, body, user, pull_request }) => {
    const mark = MARK.exec(body ?? '');
    // The author is read here too, whatever the list was asked for.
    if (user?.login !== AUTHOR || pull_request !== undefined || body === null || mark === null) {
      return [];
    }
    const last = mark[1] === 'red' ? 'red' : 'green';
    return [{ number, open: state === 'open', body, last, run: Number(mark[2]) }];
  });
}

/**
 * One try to say how a daily run ended.
 * @param {{ run: Run, jobs: { job: string, result: string }[], call: Call, commented: Set<number> }} options
 *   `jobs` are those that did not succeed; `commented` keeps the issues that got their comment from
 *   one try to the next
 * @returns {Promise<string>} what it did, for the log of the job
 */
async function tell({ run, jobs, call, commented }) {
  const issues = await ownIssues(call);
  // A run that somebody starts again keeps its id, so it can end after a later run did. What it
  // finds on its older commit neither closes the issue of the later one nor opens another.
  const later = issues.find((issue) => issue.run > run.id);
  if (later !== undefined) {
    return `Issue #${later.number} holds a later run than this one: nothing to announce.`;
  }
  // An issue whose last word was green and that is open was opened again by a person, who has a
  // reason that no run knows: it is theirs now, and no run writes in it.
  const own = issues.filter(({ open, last }) => !open || last === 'red');
  const open = own.filter((issue) => issue.open);

  if (jobs.length === 0) {
    for (const { number } of open.filter((issue) => !commented.has(issue.number))) {
      await call('POST', `/issues/${number}/comments`, {
        body: `${linkOf(run)} of commit ${run.commit} is green.`,
      });
      commented.add(number);
    }
    // Every issue that says red gets the mark, a closed one too, without a word: a person or a fix
    // closed it, and whoever opens it again from now on does so after a green run. The newest gets
    // it from every green run, so that a run before this one, started again, finds this one.
    for (const issue of own.filter(({ last }, index) => last === 'red' || index === 0)) {
      await call('PATCH', `/issues/${issue.number}`, {
        body: issue.body.replace(MARK, () => markOf('green', run)),
        ...(issue.open ? { state: 'closed', state_reason: 'completed' } : {}),
      });
    }
    return open.length === 0
      ? 'The run is green, and no issue of a red one is open.'
      : `The run is green: closed ${open.map(({ number }) => `issue #${number}`).join(', ')}.`;
  }

  const [current] = open;
  if (current !== undefined) {
    // The line is there already when an earlier try wrote it and its answer was lost.
    if (!current.body.includes(linkOf(run))) {
      await call('PATCH', `/issues/${current.number}`, {
        body: current.body.replace(MARK, () => redLine(run, jobs)),
      });
    }
    return `The run is red, and issue #${current.number} says so.`;
  }
  // The same run, started again, when its issue is closed already: one run opens one issue.
  const announced = issues.find(({ body }) => body.includes(attemptsOf(run)));
  if (announced !== undefined) {
    return `The run is red, and issue #${announced.number} announced it before.`;
  }
  const opened = /** @type {{ number: number }} */ (
    await call('POST', '/issues', { title: TITLE, body: newBody(run, jobs) })
  );
  return `The run is red: opened issue #${opened.number}.`;
}

/**
 * Says how a daily run ended, in the issue of its failure. A try that fails is made again after a
 * pause, but for a call that GitHub refuses.
 * @param {{ run: Run, needs: Needs, call: Call }} options
 * @returns {Promise<string>} what it did, for the log of the job
 */
export async function announce({ run, needs, call }) {
  const jobs = jobsNotGreen(needs);
  /** @type {Set<number>} */
  const commented = new Set();
  for (const minutes of PAUSES) {
    try {
      return await tell({ run, jobs, call, commented });
    } catch (error) {
      if (error instanceof Refused) {
        throw error;
      }
      const reason = error instanceof Error ? error.message : String(error);
      console.log(`${reason}\nTrying again after ${minutes} min.`);
      await new Promise((resolve) => setTimeout(resolve, minutes * 60_000));
    }
  }
  return tell({ run, jobs, call, commented });
}
