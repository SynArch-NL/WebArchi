// The keys that sign the session tokens, as the app-api finds them at start (ADR-0016): those of
// WEBARCHI_SESSION_KEY_FILE, or a random one of this process.

import { readFileSync } from 'node:fs';

import type { AppConfig } from '../config.ts';
import {
  hasNotSecretKey,
  parseSessionKeys,
  randomSessionKeys,
  type SessionKeys,
} from './session-token.ts';

/**
 * The keys of WEBARCHI_SESSION_KEY_FILE; without the file a random key, so that a development
 * server works and every restart signs everyone out, which `warn` tells. A key marked `not-secret:`
 * (the smoke stack's documented key) needs WEBARCHI_ALLOW_NOT_SECRET_KEYS, which the preview never
 * sets: without it the app-api does not start.
 */
export function loadSessionKeys(
  config: Pick<AppConfig, 'sessionKeyFile' | 'allowNotSecretKeys'>,
  warn: (message: string) => void,
): SessionKeys {
  if (config.sessionKeyFile === undefined) {
    warn(
      'WEBARCHI_SESSION_KEY_FILE is not set: sessions are signed with a key of this process, and a restart signs everyone out',
    );
    return randomSessionKeys();
  }
  const text = readFileSync(config.sessionKeyFile, 'utf8');
  if (hasNotSecretKey(text) && !config.allowNotSecretKeys) {
    throw new Error(
      `${config.sessionKeyFile} holds a key marked not-secret, which only the smoke stack may use (WEBARCHI_ALLOW_NOT_SECRET_KEYS)`,
    );
  }
  return parseSessionKeys(text);
}
