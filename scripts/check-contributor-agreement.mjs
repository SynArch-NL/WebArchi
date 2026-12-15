// Checks that the author of a pull request signed the contributor licence agreement (ADR-0024,
// issue #525; the rules: scripts/lib/contributor-agreement.mjs). CI runs it in the checkout of the
// pull request, with the history of its base; it reads the event that GitHub writes for every step
// (GITHUB_EVENT_NAME, GITHUB_EVENT_PATH). Another event than a pull request has no author to ask.
// On every event, it checks that the agreement and the instructions for signing it agree.
//
//   node scripts/check-contributor-agreement.mjs
//
// Node built-ins only: the job installs no dependencies.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import {
  AGREEMENT,
  AGREEMENT_FOLDER,
  INSTRUCTIONS,
  agreementVersion,
  documentProblems,
  hasToSign,
  judgePullRequest,
  signaturePath,
} from './lib/contributor-agreement.mjs';

/**
 * The files of the agreement's folder that the pull request changes, from where it left its base; a
 * file that moved shows under both names.
 * @param {string} base
 */
function changedFiles(base) {
  const range = `origin/${base}...HEAD`;
  return execFileSync(
    'git',
    ['diff', '--no-renames', '--name-only', '-z', range, '--', AGREEMENT_FOLDER],
    { encoding: 'utf8' },
  )
    .split('\0')
    .filter((file) => file !== '');
}

const { GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: eventPath } = process.env;
if (event === undefined || eventPath === undefined) {
  throw new Error('This check runs in a workflow of GitHub Actions, on the event of its run.');
}

/** @param {readonly string[]} errors */
function fail(errors) {
  for (const error of errors) {
    console.log(`::error title=Contributor licence agreement::${error}`);
  }
  process.exitCode = errors.length === 0 ? process.exitCode : 1;
}

const agreement = readFileSync(AGREEMENT, 'utf8');
fail(documentProblems({ agreement, instructions: readFileSync(INSTRUCTIONS, 'utf8') }));

const version = agreementVersion(agreement);
if (event !== 'pull_request') {
  console.log('Not a pull request: there is no author to ask.');
} else if (version !== undefined) {
  /**
   * @type {{ user: { login: string, type: string }, author_association: string,
   *   base: { ref: string } }}
   */
  const pullRequest = JSON.parse(readFileSync(eventPath, 'utf8')).pull_request;
  const author = {
    login: pullRequest.user.login,
    type: pullRequest.user.type,
    association: pullRequest.author_association,
  };
  // The name of a bot is no name of a file.
  const path = hasToSign(author) ? signaturePath(author.login) : undefined;
  const { errors, notes } = judgePullRequest({
    author,
    version,
    signature: path !== undefined && existsSync(path) ? readFileSync(path, 'utf8') : undefined,
    changed: changedFiles(pullRequest.base.ref),
  });
  fail(errors);
  for (const note of notes) {
    console.log(note);
  }
}
