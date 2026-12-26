// Two settings of the edge of the web that every installation has alike (#303, ADR-0016), beside
// its own of preview-settings.mjs and production-settings.mjs, whose files hold them:
//
//   WEB_FRAME_ANCESTORS  the sites that may show WebArchi in a frame: origins, comma-separated,
//                        such as https://portal.example.org; empty: none. Only sites of the
//                        installation's own domain are supported: the session cookie is
//                        SameSite=Strict, so nobody stays signed in on a site of another domain
//   WEB_SESSION_RATE     how many calls of the session routes one client may make per second, 1 to
//                        1000; empty: 10 (infra/docker/web-config.sh). Ten seconds'
//                        worth may come at once
//
// infra/docker/web-config.sh checks both again at every start of the web and has the last word;
// they are checked here as well, so that a mistake fails before a rebuild. What this module hands on
// is what it checked, entry by entry, and web-config.sh takes all of that, which
// scripts/lib/web-edge-settings.test.mjs holds.

export const WEB_EDGE_SETTINGS_KEYS = Object.freeze(['WEB_FRAME_ANCESTORS', 'WEB_SESSION_RATE']);

/**
 * The entries of a setting with commas between them, without the white space around each and
 * without the empty ones.
 * @param {string} value
 * @returns {readonly string[]}
 */
export function listed(value) {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/** An origin over HTTPS: a name of letters, digits, hyphens, and dots, and an optional port. */
const ORIGIN =
  /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::([1-9]\d{0,4}))?$/;

/**
 * Whether a value is an origin that may stand in the policy as it is.
 * @param {string} value
 */
function isOrigin(value) {
  const match = ORIGIN.exec(value);
  return match !== null && (match[1] === undefined || Number(match[1]) <= 65_535);
}

/**
 * The sites that may show WebArchi in a frame, as the web takes them: the origins without the white
 * space around them, of which JavaScript knows more than the shell of web-config.sh. Refused is
 * every entry that is no origin: a wildcard, a scheme or a keyword alone, an address with a path or
 * a final slash.
 * @param {string} value
 * @param {string} what the owner of the setting, for the message
 * @returns {string}
 */
export function checkFrameAncestors(value, what) {
  const entries = listed(value);
  const refused = entries.find((entry) => !isOrigin(entry));
  if (refused !== undefined) {
    throw new Error(
      `The WEB_FRAME_ANCESTORS of ${what} holds an entry that is no origin such as ` +
        `https://portal.example.org, with nothing after the name or the port: ${refused}`,
    );
  }
  return entries.join(', ');
}

/**
 * The calls of the session routes per second and client; empty for the web's own default.
 * @param {string} value
 * @param {string} what the owner of the setting, for the message
 * @returns {string}
 */
export function checkSessionRate(value, what) {
  const rate = value.trim();
  if (rate !== '' && !/^(?:[1-9]\d{0,2}|1000)$/.test(rate)) {
    throw new Error(
      `The WEB_SESSION_RATE of ${what} is no whole number of calls per second from 1 to 1000: ${rate}`,
    );
  }
  return rate;
}

/**
 * The two settings from the values of a settings file.
 * @param {Readonly<Record<string, string | undefined>>} values
 * @param {string} what the owner of the settings, for a message
 * @returns {{ frameAncestors: string, sessionRate: string }}
 */
export function webEdgeSettings(values, what) {
  return {
    frameAncestors: checkFrameAncestors(values.WEB_FRAME_ANCESTORS ?? '', what),
    sessionRate: checkSessionRate(values.WEB_SESSION_RATE ?? '', what),
  };
}

/** The two settings of an action that starts nothing and could not read them. */
export const NO_WEB_EDGE_SETTINGS = Object.freeze({ frameAncestors: '', sessionRate: '' });

/**
 * The variables that the compose files hand to the web (infra/docker/web-config.sh).
 * @param {{ readonly frameAncestors: string, readonly sessionRate: string }} settings
 */
export function webEdgeEnv({ frameAncestors, sessionRate }) {
  return {
    WEBARCHI_WEB_FRAME_ANCESTORS: frameAncestors,
    WEBARCHI_WEB_SESSION_RATE: sessionRate,
  };
}
