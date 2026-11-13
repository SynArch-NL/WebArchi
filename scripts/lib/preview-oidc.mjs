// The preview's single sign-on (iteration 20b, decision 10.11 of the authentication plan): the app
// registration at the OpenID Connect provider, Microsoft Entra ID by the user's choice of
// 2026-11-12, which the user keeps in .cache/preview-oidc-credentials outside Git: OIDC_ISSUER (the
// tenant's v2.0 endpoint), OIDC_CLIENT_ID (the application ID), OIDC_CLIENT_SECRET (a secret of the
// registration, handed to the app-api as a Compose secret), and OIDC_NAME, the provider's name on
// the sign-in screen ("Microsoft"). The file is optional: without it the preview runs without single
// sign-on, and the variables stay empty. Provisioning stays `none` (the app-api's default) and the
// local login stays on (the user's choices): neither is in the file. The smoke stack has its own
// fixed values in its compose file (the mock provider) and needs no file.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { refuseOpenSecretFile, refuseRepeatedKey } from './secret-file.mjs';

/** The variables of the compose file that the file fills. */
export const PREVIEW_OIDC_VARIABLES = Object.freeze({
  issuer: 'WEBARCHI_OIDC_ISSUER',
  clientId: 'WEBARCHI_OIDC_CLIENT_ID',
  clientSecret: 'WEBARCHI_OIDC_CLIENT_SECRET',
  name: 'WEBARCHI_OIDC_NAME',
});

const KNOWN = ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_NAME'];

export function oidcCredentialsFile(cacheDir) {
  return join(cacheDir, 'preview-oidc-credentials');
}

/**
 * Parses the file: `KEY=VALUE` lines, `#` comments and blank lines ignored, a value optionally in
 * quotes. Unknown keys are refused, so that a typo does not pass as an absent optional value.
 */
export function parseOidcCredentials(text) {
  const values = {};
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return;
    }
    const match = /^([A-Z_]+)=(.*)$/.exec(trimmed);
    if (match === null || !KNOWN.includes(match[1])) {
      throw new Error(
        `line ${index + 1} of the single sign-on credentials is no KEY=VALUE of ${KNOWN.join(', ')}`,
      );
    }
    refuseRepeatedKey(values, match[1], index + 1, 'single sign-on credentials');
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/** An issuer as the app-api takes it: https, without query or fragment. */
function isIssuer(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.search === '' && url.hash === '';
}

/**
 * The compose variables of the preview's single sign-on. Without the file every variable is empty
 * and the preview runs without a provider (decision 10.11). With the file, `required` (an action
 * that starts the stack) refuses one that is open to others, malformed, or incomplete; otherwise
 * the variables stay empty for the action. Nothing of the file is ever printed.
 * @param {{ cacheDir: string, required: boolean }} options
 * @returns {Record<string, string>}
 */
export function previewOidcEnv({ cacheDir, required }) {
  const file = oidcCredentialsFile(cacheDir);
  const empty = Object.fromEntries(Object.values(PREVIEW_OIDC_VARIABLES).map((name) => [name, '']));
  if (!existsSync(file)) {
    return empty;
  }
  if (required) {
    refuseOpenSecretFile(file);
  }
  let values;
  try {
    values = parseOidcCredentials(readFileSync(file, 'utf8'));
  } catch (error) {
    if (required) {
      throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
    console.warn(
      `${file} could not be read; the preview's single sign-on variables stay empty for this action`,
    );
    return empty;
  }
  const issuer = values.OIDC_ISSUER ?? '';
  const clientId = values.OIDC_CLIENT_ID ?? '';
  const clientSecret = values.OIDC_CLIENT_SECRET ?? '';
  const name = values.OIDC_NAME ?? '';
  if (required) {
    if (!isIssuer(issuer)) {
      throw new Error(
        `${file} has no OIDC_ISSUER that is an https URL without query or fragment (the tenant's v2.0 endpoint)`,
      );
    }
    if (clientId === '' || /\s/.test(clientId)) {
      throw new Error(
        `${file} has no OIDC_CLIENT_ID, the application (client) ID of the registration`,
      );
    }
    if (clientSecret === '') {
      throw new Error(`${file} has no OIDC_CLIENT_SECRET, a client secret of the registration`);
    }
  }
  return {
    [PREVIEW_OIDC_VARIABLES.issuer]: issuer,
    [PREVIEW_OIDC_VARIABLES.clientId]: clientId,
    [PREVIEW_OIDC_VARIABLES.clientSecret]: clientSecret,
    [PREVIEW_OIDC_VARIABLES.name]: name,
  };
}
