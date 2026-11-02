// The preview's own settings, which differ per installation and stay outside Git (the user's
// request of 2026-11-02: no installation-specific values in the repository): .cache/preview-settings,
// `KEY=VALUE` lines, `#` comments and blank lines ignored, a value optionally in quotes, every key
// once, unknown keys refused.
//
//   WEB_NAME           the preview's DNS name, which its certificate, its HSTS header, and its mail
//                      take; required to start the preview
//   WEB_TRUSTED_PROXY  the proxies in front of its web, addresses or CIDR ranges, comma-separated,
//                      whose X-Forwarded-For nginx takes (infra/docker/web-config.sh); empty: none.
//                      For a proxy on the host, such as Caddy, net-web's gateway (infra/docker/README.md,
//                      "The web")
//
// WEBARCHI_PREVIEW_WEB_NAME and WEBARCHI_WEB_TRUSTED_PROXY in the environment win over the file.
// The secrets are elsewhere: .cache/preview-dns-credentials and .cache/preview-mail-credentials.

import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';

import { refuseRepeatedKey } from './secret-file.mjs';

export const PREVIEW_SETTINGS_KEYS = Object.freeze(['WEB_NAME', 'WEB_TRUSTED_PROXY']);
/** The name of an action that does not start the preview (stop, down) and has no name (RFC 6761). */
export const NO_PREVIEW_WEB_NAME = 'preview.invalid';

const DNS_NAME = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
const PROXIES = /^[0-9A-Fa-f.:/, ]*$/;

export function previewSettingsFile(cacheDir) {
  return join(cacheDir, 'preview-settings');
}

export function parsePreviewSettings(text) {
  const values = {};
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return;
    }
    const match = /^([A-Z_]+)=(.*)$/.exec(trimmed);
    if (match === null || !PREVIEW_SETTINGS_KEYS.includes(match[1])) {
      throw new Error(
        `line ${index + 1} of the preview's settings is no KEY=VALUE of ${PREVIEW_SETTINGS_KEYS.join(', ')}`,
      );
    }
    refuseRepeatedKey(values, match[1], index + 1, "preview's settings");
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/**
 * The preview's settings. `required` (an action that starts the preview) refuses without its DNS
 * name; otherwise a missing name is `preview.invalid`, so that stop and down still run.
 * @param {{ cacheDir: string, env?: Record<string, string | undefined>, required: boolean }} options
 * @returns {{ webName: string, trustedProxy: string }}
 */
export function previewSettings({ cacheDir, env = process.env, required }) {
  const file = previewSettingsFile(cacheDir);
  const values = existsSync(file) ? parsePreviewSettings(readFileSync(file, 'utf8')) : {};
  const webName = (env.WEBARCHI_PREVIEW_WEB_NAME ?? '').trim() || (values.WEB_NAME ?? '');
  const trustedProxy =
    (env.WEBARCHI_WEB_TRUSTED_PROXY ?? '').trim() || (values.WEB_TRUSTED_PROXY ?? '');
  if (webName === '') {
    if (required) {
      throw new Error(
        `The preview's DNS name is missing: ${file} with the line WEB_NAME=<the preview's DNS ` +
          'name> (docs/testing.md, "Preview stack"), or WEBARCHI_PREVIEW_WEB_NAME. Nothing has been changed.',
      );
    }
  } else if (!DNS_NAME.test(webName) || isIP(webName) !== 0) {
    throw new Error(`The preview's WEB_NAME is no DNS name: ${webName}`);
  }
  if (!PROXIES.test(trustedProxy)) {
    throw new Error(
      `The preview's WEB_TRUSTED_PROXY holds more than addresses and CIDR ranges: ${trustedProxy}`,
    );
  }
  return { webName: webName || NO_PREVIEW_WEB_NAME, trustedProxy };
}
