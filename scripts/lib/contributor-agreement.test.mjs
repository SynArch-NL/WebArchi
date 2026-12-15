// The contributor licence agreement of a pull request's author (ADR-0024, #525): the rules of
// scripts/lib/contributor-agreement.mjs, the text that CONTRIBUTING.md asks for, and
// scripts/check-contributor-agreement.mjs run as a command on a temporary repository with an event
// as GitHub writes it.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  AGREEMENT,
  agreementVersion,
  hasToSign,
  judgePullRequest,
  signaturePath,
  signatureProblem,
  signatureText,
} from './contributor-agreement.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const VERSION = '1.0';
const TEXT = `# Agreement\n\nVersion ${VERSION}\n\nText.\n`;
const OUTSIDER = { login: 'octocat', type: 'User', association: 'FIRST_TIME_CONTRIBUTOR' };
const OWN = 'docs/cla/signatures/octocat.txt';
const SIGNED = signatureText({ login: 'octocat', name: 'Mona Octocat', version: VERSION });

describe('who has to sign', () => {
  it.each([
    'NONE',
    'FIRST_TIMER',
    'FIRST_TIME_CONTRIBUTOR',
    'CONTRIBUTOR',
    'COLLABORATOR',
    'MEMBER',
  ])('a person whom GitHub calls %s', (association) => {
    expect(hasToSign({ ...OUTSIDER, association })).toBe(true);
  });

  it('not the owner, and not a bot', () => {
    expect(hasToSign({ login: 'owner', type: 'User', association: 'OWNER' })).toBe(false);
    expect(hasToSign({ login: 'helper[bot]', type: 'Bot', association: 'NONE' })).toBe(false);
  });

  it('anyone when GitHub says something unknown', () => {
    expect(hasToSign({ login: 'octocat', type: 'Mannequin', association: '' })).toBe(true);
  });
});

describe('a signature', () => {
  const expected = { login: 'octocat', version: VERSION };

  it('is the text with the account, the version, and a name', () => {
    expect(signatureProblem(SIGNED, expected)).toBeUndefined();
    // Line ends of Windows, and none or more than one at the end.
    expect(signatureProblem(SIGNED.replaceAll('\n', '\r\n'), expected)).toBeUndefined();
    expect(signatureProblem(SIGNED.trimEnd(), expected)).toBeUndefined();
    expect(signatureProblem(`${SIGNED}\n`, expected)).toBeUndefined();
    const name = 'Zoë van der Vlugt-李';
    expect(
      signatureProblem(signatureText({ login: 'octocat', name, version: VERSION }), expected),
    ).toBeUndefined();
  });

  it.each([
    ['nothing', ''],
    ['white space', '   '],
    ['the placeholder', '<your full name>'],
    ['an e-mail address', 'octocat@example.org'],
    ['no letter', '...'],
  ])('has a full name, not %s', (_what, name) => {
    expect(
      signatureProblem(signatureText({ login: 'octocat', name, version: VERSION }), expected),
    ).toContain('no full name');
  });

  it('is of this account, of this version, and nothing but the text', () => {
    const other = signatureText({ login: 'hubot', name: 'Hu Bot', version: VERSION });
    const older = signatureText({ login: 'octocat', name: 'Mona Octocat', version: '0.9' });
    for (const text of [
      other,
      older,
      `${SIGNED}\nOnly for this pull request.\n`,
      SIGNED.replace('I agree', 'I do not agree'),
    ]) {
      expect(signatureProblem(text, expected)).toContain('not that of a signature by octocat');
    }
  });

  it('is in a file named after the account, which is a name and no path', () => {
    expect(signaturePath('octocat')).toBe(OWN);
    expect(signaturePath('Mona-Lisa_corp')).toBe('docs/cla/signatures/Mona-Lisa_corp.txt');
    for (const login of ['', '../agreement', 'a/b', 'helper[bot]', 'a b']) {
      expect(() => signaturePath(login), login).toThrow('no name of a GitHub account');
    }
  });
});

describe('the judgement of a pull request', () => {
  /** @param {Partial<Parameters<typeof judgePullRequest>[0]>} pullRequest */
  const judge = (pullRequest) =>
    judgePullRequest({
      author: OUTSIDER,
      agreement: TEXT,
      signature: undefined,
      changed: [],
      ...pullRequest,
    });

  it('passes with a signature, added in this pull request or before it', () => {
    expect(judge({ signature: SIGNED, changed: [OWN] }).errors).toEqual([]);
    expect(judge({ signature: SIGNED }).errors).toEqual([]);
  });

  it('fails without one, and prints the file to add', () => {
    const { errors, notes } = judge({});
    expect(errors).toEqual([
      `octocat has not signed version 1.0 of the contributor licence agreement (${OWN}: it does not exist).`,
    ]);
    expect(notes.join('\n')).toContain(OWN);
    expect(notes.join('\n')).toContain(
      signatureText({ login: 'octocat', name: '<your full name>', version: VERSION }),
    );
  });

  it('fails with one of an earlier version of the agreement', () => {
    const agreement = TEXT.replace('Version 1.0', 'Version 2.0');
    expect(judge({ agreement, signature: SIGNED }).errors).toHaveLength(1);
  });

  it('fails for someone who changes the agreement or the signature of another, also when they signed', () => {
    const changed = [AGREEMENT, 'docs/cla/signatures/hubot.txt', OWN];
    const { errors } = judge({ signature: SIGNED, changed });
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('"docs/cla/agreement.md"');
    expect(errors[1]).toContain('"docs/cla/signatures/hubot.txt"');
  });

  it('keeps the name of a file on one line, so that it adds no command to the log', () => {
    const { errors } = judge({ signature: SIGNED, changed: ['docs/cla/x\n::error::y'] });
    expect(errors).toHaveLength(1);
    expect(errors[0]).not.toContain('\n');
  });

  it('passes for the owner and a bot, who may change the agreement', () => {
    for (const author of [
      { login: 'owner', type: 'User', association: 'OWNER' },
      { login: 'helper[bot]', type: 'Bot', association: 'NONE' },
    ]) {
      expect(judge({ author, changed: [AGREEMENT] }).errors).toEqual([]);
    }
  });
});

describe('the documents', () => {
  const agreement = readFileSync(join(REPO_ROOT, AGREEMENT), 'utf8');

  it('have an agreement with a version', () => {
    expect(agreementVersion(agreement)).toMatch(/^\d+\.\d+$/);
    expect(() => agreementVersion('# Agreement\n')).toThrow('has no line');
  });

  it('ask in CONTRIBUTING.md for the text that the check reads', () => {
    const contributing = readFileSync(join(REPO_ROOT, 'CONTRIBUTING.md'), 'utf8');
    const text = signatureText({
      login: '<your GitHub account>',
      name: '<your full name>',
      version: agreementVersion(agreement),
    });
    expect(contributing).toContain(`\`\`\`text\n${text}\`\`\`\n`);
  });
});

describe('scripts/check-contributor-agreement.mjs', () => {
  /** @type {string[]} */
  const folders = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  /**
   * Runs the script in a checkout as GitHub makes it: the merge of the pull request into a `main`
   * that moved on since, with the signature of another.
   * @param {{ files?: Record<string, string>, author?: typeof OUTSIDER, event?: string }} [options]
   */
  function run({ files = {}, author = OUTSIDER, event = 'pull_request' } = {}) {
    const folder = mkdtempSync(join(tmpdir(), 'webarchi-agreement-'));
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
    /** @param {Record<string, string>} added */
    const commit = (added) => {
      for (const [path, text] of Object.entries(added)) {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), text);
      }
      git('add', '--all');
      git('commit', '--quiet', '--message', 'change');
    };
    git('init', '--quiet', '--initial-branch', 'main');
    commit({ [AGREEMENT]: TEXT });
    git('switch', '--quiet', '--create', 'change');
    commit({ 'README.md': 'changed\n', ...files });
    git('switch', '--quiet', 'main');
    commit({
      'docs/cla/signatures/hubot.txt': signatureText({
        login: 'hubot',
        name: 'Hu Bot',
        version: VERSION,
      }),
    });
    git('update-ref', 'refs/remotes/origin/main', 'main');
    git('switch', '--quiet', '--detach', 'main');
    git('merge', '--quiet', '--no-ff', '--message', 'merge', 'change');

    const payload = join(folder, '.git', 'event.json');
    writeFileSync(
      payload,
      JSON.stringify(
        event === 'pull_request'
          ? {
              pull_request: {
                user: { login: author.login, type: author.type },
                author_association: author.association,
                base: { ref: 'main' },
              },
            }
          : {},
      ),
    );
    return spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/check-contributor-agreement.mjs')],
      {
        cwd: folder,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: payload },
      },
    );
  }

  it('ends with 1 for an author who did not sign, as an annotation of the run', () => {
    const result = run();
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout).toContain(
      '::error title=Contributor licence agreement::octocat has not signed version 1.0',
    );
    expect(result.stdout).toContain('GitHub account: octocat');
  });

  it('ends with 0 for one who signed, whatever others signed on main meanwhile', () => {
    const result = run({ files: { [OWN]: SIGNED } });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('octocat signed version 1.0');
  });

  it('ends with 1 for one who signed and changes the agreement', () => {
    const result = run({ files: { [OWN]: SIGNED, [AGREEMENT]: `${TEXT}More.\n` } });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout).toContain('This pull request changes "docs/cla/agreement.md"');
  });

  it('ends with 0 for a bot, whose name is no name of a file', () => {
    const author = { login: 'helper[bot]', type: 'Bot', association: 'NONE' };
    const result = run({ author });
    expect(result.status, result.stderr).toBe(0);
  });

  it('ends with 0 for another event, and with an error outside a workflow', () => {
    expect(run({ event: 'schedule' }).status).toBe(0);
    const outside = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/check-contributor-agreement.mjs')],
      { encoding: 'utf8', env: { PATH: process.env.PATH } },
    );
    expect(outside.status).toBe(1);
    expect(outside.stderr).toContain('runs in a workflow of GitHub Actions');
  });
});
