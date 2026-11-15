// The production stack's own settings (issue #137), which differ per installation and stay outside
// Git, as the preview's do (scripts/lib/preview-settings.mjs): .cache/production-settings,
// `KEY=VALUE` lines, `#` comments and blank lines ignored, a value optionally in quotes, every key
// once, unknown keys refused.
//
//   WEB_NAME   the public name that the reverse proxy on the production host serves over HTTPS on
//              443; the web's Strict-Transport-Security header and the mail's links take it;
//              required to start the production stack
//
// The proxies in front of the web are no setting: the web publishes on the host's loopback
// interface only, so every connection comes from a process on the host, through net-web's gateway,
// which the compose file trusts (infra/docker/README.md, "The production stack"). The secrets are
// elsewhere: the generated .cache/production-* files and the user's
// .cache/production-mail-credentials (scripts/lib/preview-mail.mjs).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { isDnsName } from './preview-settings.mjs';
import { refuseRepeatedKey } from './secret-file.mjs';

export const PRODUCTION_SETTINGS_KEYS = Object.freeze(['WEB_NAME']);
/** The name of an action that does not start the stack (stop) and has no name (RFC 6761). */
export const NO_PRODUCTION_WEB_NAME = 'production.invalid';

export function productionSettingsFile(cacheDir) {
  return join(cacheDir, 'production-settings');
}

export function parseProductionSettings(text) {
  const values = {};
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return;
    }
    const match = /^([A-Z_]+)=(.*)$/.exec(trimmed);
    if (match === null || !PRODUCTION_SETTINGS_KEYS.includes(match[1])) {
      throw new Error(
        `line ${index + 1} of the production settings is no KEY=VALUE of ${PRODUCTION_SETTINGS_KEYS.join(', ')}`,
      );
    }
    refuseRepeatedKey(values, match[1], index + 1, 'production settings');
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/**
 * The production stack's settings. `required` (an action that starts the stack) refuses without
 * its public name; otherwise a missing or unreadable file gives `production.invalid`, so that
 * `stop` still runs.
 * @param {{ cacheDir: string, required: boolean }} options
 * @returns {{ webName: string }}
 */
export function productionSettings({ cacheDir, required }) {
  const file = productionSettingsFile(cacheDir);
  try {
    const values = existsSync(file) ? parseProductionSettings(readFileSync(file, 'utf8')) : {};
    const webName = values.WEB_NAME ?? '';
    if (webName === '') {
      if (required) {
        throw new Error(
          `The production stack's public name is missing: ${file} with the line WEB_NAME=<the ` +
            'public name> (docs/testing.md, "Production stack"). Nothing has been changed.',
        );
      }
      return { webName: NO_PRODUCTION_WEB_NAME };
    }
    if (!isDnsName(webName)) {
      throw new Error(`The production stack's WEB_NAME is no DNS name: ${webName}`);
    }
    return { webName };
  } catch (error) {
    if (required) {
      throw error;
    }
    console.warn(
      `${file} could not be read (${error instanceof Error ? error.message : String(error)}); ` +
        "the production stack's settings stay empty for this action",
    );
    return { webName: NO_PRODUCTION_WEB_NAME };
  }
}
