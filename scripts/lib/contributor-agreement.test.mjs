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
  INSTRUCTIONS,
  agreementVersion,
  documentProblems,
  hasToSign,
  judgePullRequest,
  signaturePath,
  signatureProblem,
  signatureText,
} from './contributor-agreement.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const VERSION = '1.0';
const TEXT = `# Agreement\n\nVersion ${VERSION}\n\nText.\n`;
/** @param {string} version */
const instructionsFor = (version) =>
  `# Contributing\n\n\`\`\`text\n${signatureText({
    login: '<your GitHub account>',
    name: '<your full name>',
    version,
  })}\`\`\`\n`;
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
      version: VERSION,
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
    expect(judge({ version: '2.0', signature: SIGNED }).errors).toHaveLength(1);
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
  it('agree: CONTRIBUTING.md asks for the signature that the agreement of the repository needs', () => {
    /** @param {string} path */
    const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');
    expect(
      documentProblems({ agreement: read(AGREEMENT), instructions: read(INSTRUCTIONS) }),
    ).toEqual([]);
    expect(agreementVersion(read(AGREEMENT))).toMatch(/^\d+\.\d+$/);
  });

  it('do not when the version is gone, or the text asked for is of another version or changed', () => {
    const instructions = instructionsFor(VERSION);
    expect(documentProblems({ agreement: TEXT, instructions })).toEqual([]);
    expect(documentProblems({ agreement: '# Agreement\n', instructions })).toEqual([
      'docs/cla/agreement.md has no line "Version <n>.<n>".',
    ]);
    for (const other of [instructionsFor('0.9'), instructions.replace('I agree', 'we agree'), '']) {
      expect(documentProblems({ agreement: TEXT, instructions: other })).toEqual([
        'CONTRIBUTING.md does not ask for the text of a signature under version 1.0.',
      ]);
    }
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
    commit({ [AGREEMENT]: TEXT, [INSTRUCTIONS]: instructionsFor(VERSION) });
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

  it('ends with 1 when the two documents part, whoever the author is and on every event', () => {
    const bot = { login: 'helper[bot]', type: 'Bot', association: 'NONE' };
    const newer = { [AGREEMENT]: TEXT.replace('Version 1.0', 'Version 1.1') };
    const parted = run({ author: bot, files: newer });
    expect(parted.status, parted.stderr).toBe(1);
    expect(parted.stdout).toContain(
      '::error title=Contributor licence agreement::CONTRIBUTING.md does not ask',
    );
    expect(run({ event: 'schedule', files: newer }).status).toBe(1);
    const without = run({ author: bot, files: { [AGREEMENT]: '# Agreement\n' } });
    expect(without.status, without.stderr).toBe(1);
    expect(without.stdout).toContain('has no line "Version <n>.<n>"');
    const together = { ...newer, [INSTRUCTIONS]: instructionsFor('1.1') };
    expect(run({ author: bot, files: together }).status).toBe(0);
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
