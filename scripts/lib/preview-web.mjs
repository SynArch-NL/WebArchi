// The preview's web over HTTPS (ADR-0016; docs/end-user-authentication-plan.md, section 2.7): its
// DNS name, from the installation's own settings (scripts/lib/preview-settings.mjs), and the
// credentials of its ACME sidecar, which the user keeps in
// .cache/preview-dns-credentials outside Git: the deSEC token that writes the DNS-01 challenge
// record (the challenge is delegated by a CNAME to a deSEC zone of its own, so that the token can
// change that record only), the e-mail
// of the Let's Encrypt account, and optionally the ACME server (`staging` for a rehearsal). The
// smoke stack has no ACME sidecar: its web takes a certificate from the stack's CA.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { previewSettings } from './preview-settings.mjs';
import { refuseOpenSecretFile, refuseRepeatedKey } from './secret-file.mjs';

export const PREVIEW_WEB_NAME_VARIABLE = 'WEBARCHI_PREVIEW_WEB_NAME';
/** The variables of the compose file that the credentials fill. */
export const PREVIEW_WEB_VARIABLES = Object.freeze({
  name: PREVIEW_WEB_NAME_VARIABLE,
  email: 'WEBARCHI_ACME_EMAIL',
  token: 'WEBARCHI_DESEC_TOKEN',
  server: 'WEBARCHI_ACME_SERVER',
});

/** The credentials file of the preview's ACME sidecar. */
export function dnsCredentialsFile(cacheDir) {
  return join(cacheDir, 'preview-dns-credentials');
}

/**
 * The preview's DNS name: `WEBARCHI_PREVIEW_WEB_NAME`, or WEB_NAME of .cache/preview-settings. It
 * has no default, as it is the installation's own; `required` refuses without one, and a name with
 * no dot or with other characters than a DNS name has is refused, as the certificate takes it.
 */
export function previewWebName({ cacheDir, env = process.env, required }) {
  return previewSettings({ cacheDir, env, required }).webName;
}

/**
 * Parses the credentials file: `KEY=VALUE` lines, `#` comments and blank lines ignored, a value
 * optionally in single or double quotes. Unknown keys are refused, so that a typo does not pass
 * as an absent optional value.
 */
export function parseDnsCredentials(text) {
  const known = new Set(['DESEC_TOKEN', 'ACME_EMAIL', 'ACME_SERVER']);
  const values = {};
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return;
    }
    const match = /^([A-Z_]+)=(.*)$/.exec(trimmed);
    if (match === null || !known.has(match[1])) {
      throw new Error(
        `line ${index + 1} of the DNS credentials is no KEY=VALUE of DESEC_TOKEN, ACME_EMAIL or ACME_SERVER`,
      );
    }
    refuseRepeatedKey(values, match[1], index + 1, 'DNS credentials');
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/**
 * Reads the credentials the preview's ACME sidecar needs. Without the file, `required` throws
 * with what to create; otherwise the variables are empty, so that an action that does not start
 * the stack (stop, down) still runs. Nothing of the file is ever printed.
 * @returns {Record<string, string>} the compose variables of {@link PREVIEW_WEB_VARIABLES}
 */
export function previewWebEnv({ cacheDir, env = process.env, required, webName }) {
  // The caller's name when it has read the settings already, else the settings' own.
  const name = webName ?? previewWebName({ cacheDir, env, required });
  const file = dnsCredentialsFile(cacheDir);
  if (!existsSync(file)) {
    if (required) {
      throw new Error(
        `${file} is missing. The preview's web needs the credentials of its ACME sidecar ` +
          '(docs/testing.md, "Preview stack"): a file with the lines DESEC_TOKEN=<token of the ' +
          `deSEC zone that holds the challenge record of ${name}> and ACME_EMAIL=<the account's ` +
          "e-mail>, mode 0600; optionally ACME_SERVER=staging for a rehearsal against Let's " +
          "Encrypt's staging CA. Nothing has been changed.",
      );
    }
    return {
      [PREVIEW_WEB_VARIABLES.name]: name,
      [PREVIEW_WEB_VARIABLES.email]: '',
      [PREVIEW_WEB_VARIABLES.token]: '',
      [PREVIEW_WEB_VARIABLES.server]: '',
    };
  }
  if (required) {
    refuseOpenSecretFile(file);
  }
  let values;
  try {
    values = parseDnsCredentials(readFileSync(file, 'utf8'));
  } catch (error) {
    if (required) {
      throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
    // An action that does not start the stack (stop, down) runs without the credentials.
    console.warn(
      `${file} could not be read; the preview's web variables stay empty for this action`,
    );
    values = {};
  }
  const token = values.DESEC_TOKEN ?? '';
  const email = values.ACME_EMAIL ?? '';
  if (required && token === '') {
    throw new Error(`${file} has no DESEC_TOKEN`);
  }
  if (required && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error(`${file} has no ACME_EMAIL that is an e-mail address`);
  }
  const server = values.ACME_SERVER ?? '';
  if (
    required &&
    server !== '' &&
    server !== 'staging' &&
    server !== 'production' &&
    !/^https:\/\//.test(server)
  ) {
    throw new Error(
      `${file} has an ACME_SERVER that is neither staging, production nor an https URL`,
    );
  }
  return {
    [PREVIEW_WEB_VARIABLES.name]: name,
    [PREVIEW_WEB_VARIABLES.email]: email,
    [PREVIEW_WEB_VARIABLES.token]: token,
    [PREVIEW_WEB_VARIABLES.server]: server,
  };
}
