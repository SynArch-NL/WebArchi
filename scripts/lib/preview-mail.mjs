// The preview's mail and its first admin's address (ADR-0017; docs/end-user-authentication-plan.md,
// section 9), which the user keeps in .cache/preview-mail-credentials outside Git: ADMIN_EMAIL, the
// address the first admin signs in with, required to start the preview since the e-mail address
// became the login; and, optionally, one transport for the mail: Microsoft 365 through Microsoft
// Graph, the user's choice of 2026-11-02 (GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET of
// the app registration, and MAIL_FROM, the mailbox that sends; decision 9.8), or an SMTP relay
// (SMTP_URL, SMTP_USER, SMTP_PASSWORD, MAIL_FROM). Without a transport the preview starts, and the
// sign-in by code and the verification of new addresses answer 503 MailUnavailable. PUBLIC_WEB_URL,
// optional, is the web's address that the mail names: https://<name>:5273 by default, and
// https://<name> once Caddy on the host serves the name on 443 (infra/docker/README.md, "The web").
// The production stack (issue #137) reads a file of its own in the same form,
// .cache/production-mail-credentials, whose PUBLIC_WEB_URL defaults to https://<name>, the public
// name that the reverse proxy on its host serves on 443; the demo beside it (issue #286) likewise
// reads .cache/demo-mail-credentials. The smoke stack has its own fixed values in its compose file
// (Mailpit) and needs no file.

import { existsSync, readFileSync } from 'node:fs';

import { hostedStack, isHostedStack } from './hosted-stacks.mjs';
import { refuseOpenSecretFile, refuseRepeatedKey, stackFile } from './secret-file.mjs';

/** The variables of the compose file that the file fills. */
export const PREVIEW_MAIL_VARIABLES = Object.freeze({
  adminEmail: 'WEBARCHI_BOOTSTRAP_ADMIN_EMAIL',
  smtpUrl: 'WEBARCHI_SMTP_URL',
  smtpUser: 'WEBARCHI_SMTP_USER',
  smtpPassword: 'WEBARCHI_SMTP_PASSWORD',
  graphTenantId: 'WEBARCHI_MAIL_GRAPH_TENANT_ID',
  graphClientId: 'WEBARCHI_MAIL_GRAPH_CLIENT_ID',
  graphClientSecret: 'WEBARCHI_MAIL_GRAPH_CLIENT_SECRET',
  mailFrom: 'WEBARCHI_MAIL_FROM',
  publicWebUrl: 'WEBARCHI_PUBLIC_WEB_URL',
});

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
const KNOWN = [
  'ADMIN_EMAIL',
  'GRAPH_TENANT_ID',
  'GRAPH_CLIENT_ID',
  'GRAPH_CLIENT_SECRET',
  'SMTP_URL',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'MAIL_FROM',
  'PUBLIC_WEB_URL',
];

export function mailCredentialsFile(cacheDir, stackName = 'preview') {
  return stackFile(cacheDir, stackName, 'mail-credentials');
}

/** How the messages name a stack, and its section in docs/testing.md. */
function stackDescription(stackName) {
  return isHostedStack(stackName)
    ? hostedStack(stackName)
    : { label: 'the preview', section: 'Preview stack' };
}

/**
 * The web's address that the mail names by default: the preview's port, or the reverse proxy on 443
 * in front of the production stack and the demo.
 */
function defaultPublicWebUrl(stackName, webName) {
  return isHostedStack(stackName) ? `https://${webName}` : `https://${webName}:5273`;
}

/**
 * Parses the file: `KEY=VALUE` lines, `#` comments and blank lines ignored, a value optionally in
 * quotes. Unknown keys are refused, so that a typo does not pass as an absent optional value.
 */
export function parseMailCredentials(text) {
  const values = {};
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return;
    }
    const match = /^([A-Z_]+)=(.*)$/.exec(trimmed);
    if (match === null || !KNOWN.includes(match[1])) {
      throw new Error(
        `line ${index + 1} of the mail credentials is no KEY=VALUE of ${KNOWN.join(', ')}`,
      );
    }
    refuseRepeatedKey(values, match[1], index + 1, 'mail credentials');
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/**
 * The compose variables of the mail of the preview, the production stack or the demo. `required`
 * (an action that starts the stack) refuses without the file or without ADMIN_EMAIL, and an
 * incomplete relay; otherwise the variables are empty. Nothing of the file is ever printed.
 * @param {{ cacheDir: string, webName: string, required: boolean, stackName?: 'preview' | 'production' | 'demo' }} options
 * @returns {Record<string, string>}
 */
export function previewMailEnv({ cacheDir, webName, required, stackName = 'preview' }) {
  const file = mailCredentialsFile(cacheDir, stackName);
  const { label, section } = stackDescription(stackName);
  const empty = Object.fromEntries(Object.values(PREVIEW_MAIL_VARIABLES).map((name) => [name, '']));
  if (!existsSync(file)) {
    if (required) {
      throw new Error(
        `${file} is missing. Since the e-mail address is the login (ADR-0017), ${label} needs ` +
          `its first admin's address (docs/testing.md, "${section}"): a file with the line ` +
          'ADMIN_EMAIL=<address>, mode 0600, and, for the sign-in by code, the mail: ' +
          'GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET, and MAIL_FROM for Microsoft 365, ' +
          'or SMTP_URL=smtp://host:587 (or smtps://host:465), SMTP_USER, SMTP_PASSWORD, and ' +
          'MAIL_FROM for a relay. Nothing has been changed.',
      );
    }
    return empty;
  }
  if (required) {
    refuseOpenSecretFile(file);
  }
  let values;
  try {
    values = parseMailCredentials(readFileSync(file, 'utf8'));
  } catch (error) {
    if (required) {
      throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
    console.warn(
      `${file} could not be read; the mail variables of ${label} stay empty for this action`,
    );
    return empty;
  }
  const adminEmail = values.ADMIN_EMAIL ?? '';
  if (required && !EMAIL.test(adminEmail)) {
    throw new Error(`${file} has no ADMIN_EMAIL that is an e-mail address`);
  }
  const publicWebUrl = values.PUBLIC_WEB_URL ?? '';
  if (required && publicWebUrl !== '' && !/^https:\/\/[^/@\s]+\/?$/.test(publicWebUrl)) {
    throw new Error(`${file} has a PUBLIC_WEB_URL that is not https://host or https://host:port`);
  }
  const smtpUrl = values.SMTP_URL ?? '';
  const smtpUser = values.SMTP_USER ?? '';
  const smtpPassword = values.SMTP_PASSWORD ?? '';
  const mailFrom = values.MAIL_FROM ?? '';
  const tenantId = values.GRAPH_TENANT_ID ?? '';
  const clientId = values.GRAPH_CLIENT_ID ?? '';
  const clientSecret = values.GRAPH_CLIENT_SECRET ?? '';
  const graph = tenantId !== '' || clientId !== '' || clientSecret !== '';
  if (required && graph) {
    if (smtpUrl !== '' || smtpUser !== '' || smtpPassword !== '') {
      throw new Error(`${file} has both Microsoft Graph and SMTP settings: keep one transport`);
    }
    if (!GUID.test(tenantId) && !TENANT_DOMAIN.test(tenantId)) {
      throw new Error(`${file} has no GRAPH_TENANT_ID that is the directory (tenant) ID`);
    }
    if (!GUID.test(clientId)) {
      throw new Error(`${file} has no GRAPH_CLIENT_ID that is the application (client) ID`);
    }
    if (clientSecret === '') {
      throw new Error(`${file} has GRAPH_TENANT_ID without GRAPH_CLIENT_SECRET`);
    }
    if (!EMAIL.test(/<([^>]+)>\s*$/.exec(mailFrom)?.[1] ?? mailFrom)) {
      throw new Error(`${file} has Microsoft Graph without MAIL_FROM, the mailbox that sends`);
    }
  }
  if (required && !graph && smtpUrl !== '') {
    if (!/^smtps?:\/\/[^/@\s]+$/.test(smtpUrl.replace(/\/$/, ''))) {
      throw new Error(`${file} has an SMTP_URL that is not smtp://host:port or smtps://host:port`);
    }
    if ((smtpUser === '') !== (smtpPassword === '')) {
      throw new Error(`${file} has SMTP_USER and SMTP_PASSWORD only together`);
    }
    if (mailFrom === '') {
      throw new Error(`${file} has SMTP_URL without MAIL_FROM`);
    }
  }
  if (
    required &&
    !graph &&
    smtpUrl === '' &&
    (smtpUser !== '' || smtpPassword !== '' || mailFrom !== '')
  ) {
    throw new Error(`${file} has relay settings without SMTP_URL`);
  }
  const relay = !graph && smtpUrl !== '';
  return {
    [PREVIEW_MAIL_VARIABLES.adminEmail]: adminEmail.toLowerCase(),
    [PREVIEW_MAIL_VARIABLES.smtpUrl]: relay ? smtpUrl : '',
    [PREVIEW_MAIL_VARIABLES.smtpUser]: relay ? smtpUser : '',
    [PREVIEW_MAIL_VARIABLES.smtpPassword]: relay ? smtpPassword : '',
    [PREVIEW_MAIL_VARIABLES.graphTenantId]: graph ? tenantId : '',
    [PREVIEW_MAIL_VARIABLES.graphClientId]: graph ? clientId : '',
    [PREVIEW_MAIL_VARIABLES.graphClientSecret]: graph ? clientSecret : '',
    [PREVIEW_MAIL_VARIABLES.mailFrom]: relay || graph ? mailFrom : '',
    [PREVIEW_MAIL_VARIABLES.publicWebUrl]:
      relay || graph
        ? publicWebUrl.replace(/\/$/, '') || defaultPublicWebUrl(stackName, webName)
        : '',
  };
}
