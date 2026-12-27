// The rules of the contributor licence agreement (ADR-0024, issue #525), which
// scripts/check-contributor-agreement.mjs runs on a pull request in CI: whoever opens a pull request
// has signed the agreement, but the owner of the repository and the bot accounts that the owner lets
// in. Node built-ins only, so that CI runs it without installing the dependencies.
//
// A signature is a file of its own per person, `docs/cla/signatures/<GitHub account>.txt`, with the
// text of `signatureText`. The person adds it in a pull request of their own, so the account that
// submitted it is the one that it names: a pull request of someone who has to sign may change
// nothing else in the folder of the agreement, neither its text nor the signature of another.
//
// It helps the reviewer and binds nobody: a pull request could change this check too, which the
// review sees (AGENTS.md, "Reviews on the pull request").

/** The folder of the agreement and its signatures. */
export const AGREEMENT_FOLDER = 'docs/cla/';
/** The text of the agreement. */
export const AGREEMENT = `${AGREEMENT_FOLDER}agreement.md`;
/** The document that says how to sign it. */
export const INSTRUCTIONS = 'CONTRIBUTING.md';

/**
 * Who opened a pull request, as GitHub's event gives it: `type` is `User` or `Bot`, `association`
 * the `author_association`.
 * @typedef {{ login: string, type: string, association: string }} Author
 */

/**
 * The signature file of an account. The name of an account holds letters, digits, and hyphens, and
 * an underscore for one that an enterprise manages.
 * @param {string} login
 */
export function signaturePath(login) {
  if (!/^[A-Za-z0-9_-]+$/.test(login)) {
    throw new Error(`${JSON.stringify(login)} is no name of a GitHub account`);
  }
  return `${AGREEMENT_FOLDER}signatures/${login}.txt`;
}

/**
 * The version of the agreement, from its line `Version <n>.<n>`; nothing without one.
 * @param {string} agreement
 * @returns {string | undefined}
 */
export function agreementVersion(agreement) {
  return /^Version (\d+\.\d+)$/m.exec(agreement)?.[1];
}

/**
 * The text of a signature.
 * @param {{ login: string, name: string, version: string }} signature
 */
export function signatureText({ login, name, version }) {
  return `I have read the WebArchi Individual Contributor License Agreement, version ${version}
(${AGREEMENT}), and I agree to it.

GitHub account: ${login}
Full name: ${name}
`;
}

/**
 * What is wrong with the two documents: the agreement names its version, and the instructions ask
 * for the text of a signature under that version. The job checks them on every run: a pull request
 * that changes only them is one of documentation, for which CI runs no unit test.
 * @param {{ agreement: string, instructions: string }} documents
 * @returns {string[]}
 */
export function documentProblems({ agreement, instructions }) {
  const version = agreementVersion(agreement);
  if (version === undefined) {
    return [`${AGREEMENT} has no line "Version <n>.<n>".`];
  }
  const text = signatureText({
    login: '<your GitHub account>',
    name: '<your full name>',
    version,
  });
  return instructions.replaceAll('\r\n', '\n').includes(`\`\`\`text\n${text}\`\`\`\n`)
    ? []
    : [`${INSTRUCTIONS} does not ask for the text of a signature under version ${version}.`];
}

/**
 * What is wrong with a signature; nothing when it is the one of this account under this version.
 * @param {string} text
 * @param {{ login: string, version: string }} expected
 * @returns {string | undefined}
 */
export function signatureProblem(text, { login, version }) {
  const found = text.replaceAll('\r\n', '\n').trimEnd();
  const name = /^Full name: (.*)$/m.exec(found)?.[1] ?? '';
  // A name with a letter in it, so neither nothing nor the placeholder of the instructions, and no
  // e-mail address: the file is public.
  if (!/\p{L}/u.test(name) || /[<>@]/.test(name)) {
    return 'it has no full name behind "Full name:" (a name, without an e-mail address)';
  }
  if (found !== signatureText({ login, name, version }).trimEnd()) {
    return `its text is not that of a signature by ${login} under version ${version}`;
  }
  return undefined;
}

/**
 * Whether a person has to sign: everyone but the owner of the repository and a bot. A bot account
 * opens a pull request only where the owner installed it. Someone with access to the repository
 * signs too, as the copyright in what they write is still theirs.
 * @param {Author} author
 */
export function hasToSign({ type, association }) {
  return association !== 'OWNER' && type !== 'Bot';
}

/**
 * The judgement of a pull request: the errors, none when it passes, and what to tell beside them.
 * @param {{ author: Author, version: string, signature: string | undefined,
 *   changed: readonly string[] }} pullRequest `version` is that of the agreement, `signature` is the text of the author's signature in
 *   the pull request's tree, `changed` the files that the pull request changes
 * @returns {{ errors: string[], notes: string[] }}
 */
export function judgePullRequest({ author, version, signature, changed }) {
  const { login } = author;
  if (!hasToSign(author)) {
    return { errors: [], notes: [`${login} is the owner or a bot, and signs no agreement.`] };
  }
  const path = signaturePath(login);
  const errors = changed
    .filter((file) => file.startsWith(AGREEMENT_FOLDER) && file !== path)
    .map(
      (file) =>
        `This pull request changes ${JSON.stringify(file)}. In ${AGREEMENT_FOLDER}, a contributor changes their own signature only.`,
    );
  const problem =
    signature === undefined ? 'it does not exist' : signatureProblem(signature, { login, version });
  if (problem === undefined) {
    return { errors, notes: [`${login} signed version ${version} of the agreement.`] };
  }
  return {
    errors: [
      ...errors,
      `${login} has not signed version ${version} of the contributor licence agreement (${path}: ${problem}).`,
    ],
    notes: [
      `To sign it, read ${AGREEMENT}, and add the file ${path} to this pull request, with your full name in it:`,
      '',
      signatureText({ login, name: '<your full name>', version }),
      'Set the pull request back to draft before you push, and mark it ready again after it: the checks run then (CONTRIBUTING.md).',
    ],
  };
}
