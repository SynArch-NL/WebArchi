// The own settings of the stacks behind the reverse proxy on a host (scripts/lib/hosted-stacks.mjs):
// the production stack's (issue #137) and the demo's (issue #286), which differ per installation
// and stay outside Git, as the preview's do (scripts/lib/preview-settings.mjs):
// .cache/production-settings and .cache/demo-settings, `KEY=VALUE` lines, `#` comments and blank
// lines ignored, a value optionally in quotes, every key once, unknown keys refused.
//
//   WEB_NAME   the public name that the reverse proxy on the host serves over HTTPS on 443; the
//              web's Strict-Transport-Security header and the mail's links take it; required to
//              start the stack
//   WEB_FRAME_ANCESTORS, WEB_SESSION_RATE
//              the sites that may show the stack's web in a frame, and the calls of its session
//              routes per client (scripts/lib/web-edge-settings.mjs)
//   LOG_MAX_SIZE, LOG_MAX_FILES, MAX_PROCESSES, MEMORY_*
//              what a container may take (scripts/lib/container-limits.mjs)
//
// The proxies in front of the web are no setting: the web publishes on the host's loopback
// interface only, so every connection comes from a process on the host, through net-web's gateway,
// which the compose file trusts (infra/docker/README.md, "The production stack"). The secrets are
// elsewhere: the generated .cache/<stack>-* files and the user's .cache/<stack>-mail-credentials
// (scripts/lib/preview-mail.mjs).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CONTAINER_LIMIT_KEYS,
  DEFAULT_CONTAINER_LIMITS,
  containerLimits,
} from './container-limits.mjs';
import { hostedStack } from './hosted-stacks.mjs';
import { isDnsName } from './preview-settings.mjs';
import { refuseRepeatedKey } from './secret-file.mjs';
import {
  NO_WEB_EDGE_SETTINGS,
  WEB_EDGE_SETTINGS_KEYS,
  webEdgeSettings,
} from './web-edge-settings.mjs';

export const PRODUCTION_SETTINGS_KEYS = Object.freeze([
  'WEB_NAME',
  ...WEB_EDGE_SETTINGS_KEYS,
  ...CONTAINER_LIMIT_KEYS,
]);

/**
 * The name of an action that does not start the stack (stop) and has no name (RFC 6761):
 * `<stack>.invalid`.
 */
export function noWebName(stackName = 'production') {
  hostedStack(stackName);
  return `${stackName}.invalid`;
}

/** The production stack's {@link noWebName}. */
export const NO_PRODUCTION_WEB_NAME = noWebName('production');

/**
 * The settings file of a hosted stack: `.cache/<stack>-settings`.
 * @param {string} cacheDir
 * @param {string} [stackName]
 */
export function productionSettingsFile(cacheDir, stackName = 'production') {
  hostedStack(stackName);
  return join(cacheDir, `${stackName}-settings`);
}

/**
 * Parses a settings file; `stackName` names the stack in a refusal.
 * @param {string} text
 * @param {string} [stackName]
 * @returns {Record<string, string>}
 */
export function parseProductionSettings(text, stackName = 'production') {
  const what = `${stackName} settings`;
  /** @type {Record<string, string>} */
  const values = {};
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return;
    }
    const match = /^([A-Z_]+)=(.*)$/.exec(trimmed);
    if (match === null || !PRODUCTION_SETTINGS_KEYS.includes(match[1] ?? '')) {
      throw new Error(
        `line ${index + 1} of the ${what} is no KEY=VALUE of ${PRODUCTION_SETTINGS_KEYS.join(', ')}`,
      );
    }
    refuseRepeatedKey(values, match[1] ?? '', index + 1, what);
    values[match[1] ?? ''] = (match[2] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/**
 * The settings of the production stack or the demo. `required` (an action that starts the stack)
 * refuses without its public name; otherwise a missing or unreadable file gives `<stack>.invalid`,
 * so that `stop` still runs.
 * @param {{ cacheDir: string, required: boolean, stackName?: 'production' | 'demo' }} options
 * @returns {{ webName: string, frameAncestors: string, sessionRate: string,
 *   limits: Readonly<Record<string, string>> }}
 */
export function productionSettings({ cacheDir, required, stackName = 'production' }) {
  const { label, section } = hostedStack(stackName);
  const file = productionSettingsFile(cacheDir, stackName);
  try {
    const values = existsSync(file)
      ? parseProductionSettings(readFileSync(file, 'utf8'), stackName)
      : {};
    const edge = webEdgeSettings(values, label);
    const limits = containerLimits(values, label);
    const webName = values.WEB_NAME ?? '';
    if (webName === '') {
      if (required) {
        throw new Error(
          `The public name of ${label} is missing: ${file} with the line WEB_NAME=<the ` +
            `public name> (docs/testing.md, "${section}"). Nothing has been changed.`,
        );
      }
      return { webName: noWebName(stackName), ...edge, limits };
    }
    if (!isDnsName(webName)) {
      throw new Error(`The WEB_NAME of ${label} is no DNS name: ${webName}`);
    }
    return { webName, ...edge, limits };
  } catch (error) {
    if (required) {
      throw error;
    }
    console.warn(
      `${file} could not be read (${error instanceof Error ? error.message : String(error)}); ` +
        `the settings of ${label} stay empty for this action`,
    );
    return {
      webName: noWebName(stackName),
      ...NO_WEB_EDGE_SETTINGS,
      limits: DEFAULT_CONTAINER_LIMITS,
    };
  }
}
