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
//   WEB_FRAME_ANCESTORS, WEB_SESSION_RATE
//                      the sites that may show the preview in a frame, and the calls of its session
//                      routes per client (scripts/lib/web-edge-settings.mjs)
//   LOG_MAX_SIZE, LOG_MAX_FILES, MAX_PROCESSES, MEMORY_*
//                      what a container may take (scripts/lib/container-limits.mjs)
//
// WEBARCHI_PREVIEW_WEB_NAME, when not empty, and WEBARCHI_WEB_TRUSTED_PROXY,
// WEBARCHI_WEB_FRAME_ANCESTORS, and WEBARCHI_WEB_SESSION_RATE, when set at all, in the environment win
// over the file.
// The secrets are elsewhere: .cache/preview-dns-credentials and .cache/preview-mail-credentials.

import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';

import {
  CONTAINER_LIMIT_KEYS,
  DEFAULT_CONTAINER_LIMITS,
  containerLimits,
} from './container-limits.mjs';
import { refuseRepeatedKey } from './secret-file.mjs';
import {
  NO_WEB_EDGE_SETTINGS,
  WEB_EDGE_SETTINGS_KEYS,
  listed,
  webEdgeSettings,
} from './web-edge-settings.mjs';

export const PREVIEW_SETTINGS_KEYS = Object.freeze([
  'WEB_NAME',
  'WEB_TRUSTED_PROXY',
  ...WEB_EDGE_SETTINGS_KEYS,
  ...CONTAINER_LIMIT_KEYS,
]);
/** The name of an action that does not start the preview (stop, down) and has no name (RFC 6761). */
export const NO_PREVIEW_WEB_NAME = 'preview.invalid';

const DNS_NAME = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

/** A DNS name with at least one dot in lowercase, and no IP address, as a certificate takes it. */
export function isDnsName(name) {
  return DNS_NAME.test(name) && isIP(name) === 0;
}

/**
 * The proxies, comma-separated: each an IP address, or a CIDR range of at least /8 (IPv4) or /16
 * (IPv6), as infra/docker/web-config.sh takes them, so that a mistake fails before a rebuild. An
 * entry with a space inside, a comma forgotten, is refused rather than joined into another address.
 * Handed on is what was checked: the entries without the white space around them.
 */
export function checkTrustedProxies(value) {
  const entries = listed(value);
  for (const entry of entries) {
    const [address = '', prefix, ...rest] = entry.split('/');
    const family = isIP(address);
    const least = family === 6 ? 16 : 8;
    const most = family === 6 ? 128 : 32;
    const valid =
      family !== 0 &&
      rest.length === 0 &&
      (prefix === undefined ||
        (/^\d{1,3}$/.test(prefix) && Number(prefix) >= least && Number(prefix) <= most));
    if (!valid) {
      throw new Error(
        `The preview's WEB_TRUSTED_PROXY holds an entry that is no address or CIDR range of at least /${String(least)}: ${entry}`,
      );
    }
  }
  return entries.join(', ');
}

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
 * @returns {{ webName: string, trustedProxy: string, frameAncestors: string, sessionRate: string,
 *   limits: Readonly<Record<string, string>> }}
 */
export function previewSettings({ cacheDir, env = process.env, required }) {
  const file = previewSettingsFile(cacheDir);
  try {
    const values = existsSync(file) ? parsePreviewSettings(readFileSync(file, 'utf8')) : {};
    const webName = (env.WEBARCHI_PREVIEW_WEB_NAME ?? '').trim() || (values.WEB_NAME ?? '');
    // A variable that is set wins, empty included: it can turn the file's proxies off for once.
    const trustedProxy = checkTrustedProxies(
      env.WEBARCHI_WEB_TRUSTED_PROXY ?? values.WEB_TRUSTED_PROXY ?? '',
    );
    const edge = webEdgeSettings(
      {
        WEB_FRAME_ANCESTORS: env.WEBARCHI_WEB_FRAME_ANCESTORS ?? values.WEB_FRAME_ANCESTORS,
        WEB_SESSION_RATE: env.WEBARCHI_WEB_SESSION_RATE ?? values.WEB_SESSION_RATE,
      },
      'the preview',
    );
    const limits = containerLimits(values, 'the preview');
    if (webName === '') {
      if (required) {
        throw new Error(
          `The preview's DNS name is missing: ${file} with the line WEB_NAME=<the preview's DNS ` +
            'name> (docs/testing.md, "Preview stack"), or WEBARCHI_PREVIEW_WEB_NAME. Nothing has been changed.',
        );
      }
    } else if (!isDnsName(webName)) {
      throw new Error(`The preview's WEB_NAME is no DNS name: ${webName}`);
    }
    return { webName: webName || NO_PREVIEW_WEB_NAME, trustedProxy, ...edge, limits };
  } catch (error) {
    if (required) {
      throw error;
    }
    // An action that does not start the preview (stop, down) runs with a broken settings file too.
    console.warn(
      `${file} could not be read (${error instanceof Error ? error.message : String(error)}); ` +
        "the preview's settings stay empty for this action",
    );
    return {
      webName: NO_PREVIEW_WEB_NAME,
      trustedProxy: '',
      ...NO_WEB_EDGE_SETTINGS,
      limits: DEFAULT_CONTAINER_LIMITS,
    };
  }
}
