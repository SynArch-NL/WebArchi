// The preview's mail and its first admin's address (ADR-0017; docs/end-user-authentication-plan.md,
// section 9), which the user keeps in .cache/preview-mail-credentials outside Git: ADMIN_EMAIL, the
// address the first admin signs in with, required to start the preview since the e-mail address
// became the login; and, optionally, the SMTP relay of the mail provider the user chose
// (SMTP_URL, SMTP_USER, SMTP_PASSWORD, MAIL_FROM). Without the relay the preview starts, and the
// sign-in by code and the verification of new addresses answer 503 MailUnavailable. The smoke
// stack has its own fixed values in its compose file (Mailpit) and needs no file.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The variables of the compose file that the file fills. */
export const PREVIEW_MAIL_VARIABLES = Object.freeze({
  adminEmail: 'WEBARCHI_BOOTSTRAP_ADMIN_EMAIL',
  smtpUrl: 'WEBARCHI_SMTP_URL',
  smtpUser: 'WEBARCHI_SMTP_USER',
  smtpPassword: 'WEBARCHI_SMTP_PASSWORD',
  mailFrom: 'WEBARCHI_MAIL_FROM',
  publicWebUrl: 'WEBARCHI_PUBLIC_WEB_URL',
});

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const KNOWN = ['ADMIN_EMAIL', 'SMTP_URL', 'SMTP_USER', 'SMTP_PASSWORD', 'MAIL_FROM'];

export function mailCredentialsFile(cacheDir) {
  return join(cacheDir, 'preview-mail-credentials');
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
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/**
 * The compose variables of the preview's mail. `required` (an action that starts the stack)
 * refuses without the file or without ADMIN_EMAIL, and an incomplete relay; otherwise the
 * variables are empty. Nothing of the file is ever printed.
 * @param {{ cacheDir: string, webName: string, required: boolean }} options
 * @returns {Record<string, string>}
 */
export function previewMailEnv({ cacheDir, webName, required }) {
  const file = mailCredentialsFile(cacheDir);
  const empty = Object.fromEntries(Object.values(PREVIEW_MAIL_VARIABLES).map((name) => [name, '']));
  if (!existsSync(file)) {
    if (required) {
      throw new Error(
        `${file} is missing. Since the e-mail address is the login (ADR-0017), the preview needs ` +
          'its first admin\'s address (docs/testing.md, "Preview stack"): a file with the line ' +
          'ADMIN_EMAIL=<address>, mode 0600, and, for the sign-in by code, the relay of the mail ' +
          'provider: SMTP_URL=smtp://host:587 (or smtps://host:465), SMTP_USER, SMTP_PASSWORD, ' +
          'MAIL_FROM. Nothing has been changed.',
      );
    }
    return empty;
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
      `${file} could not be read; the preview's mail variables stay empty for this action`,
    );
    return empty;
  }
  const adminEmail = values.ADMIN_EMAIL ?? '';
  if (required && !EMAIL.test(adminEmail)) {
    throw new Error(`${file} has no ADMIN_EMAIL that is an e-mail address`);
  }
  const smtpUrl = values.SMTP_URL ?? '';
  const smtpUser = values.SMTP_USER ?? '';
  const smtpPassword = values.SMTP_PASSWORD ?? '';
  const mailFrom = values.MAIL_FROM ?? '';
  if (required && smtpUrl !== '') {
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
  if (required && smtpUrl === '' && (smtpUser !== '' || smtpPassword !== '' || mailFrom !== '')) {
    throw new Error(`${file} has relay settings without SMTP_URL`);
  }
  const relay = smtpUrl !== '';
  return {
    [PREVIEW_MAIL_VARIABLES.adminEmail]: adminEmail.toLowerCase(),
    [PREVIEW_MAIL_VARIABLES.smtpUrl]: smtpUrl,
    [PREVIEW_MAIL_VARIABLES.smtpUser]: relay ? smtpUser : '',
    [PREVIEW_MAIL_VARIABLES.smtpPassword]: relay ? smtpPassword : '',
    [PREVIEW_MAIL_VARIABLES.mailFrom]: relay ? mailFrom : '',
    [PREVIEW_MAIL_VARIABLES.publicWebUrl]: relay ? `https://${webName}:5273` : '',
  };
}
