// The audit of the dependencies (#320): what `pnpm audit --json` reports is read here and judged.
// An advisory against a production dependency fails the audit from the level `moderate`; advisories
// against development dependencies, and lower ones, are reported and fail nothing. A report that
// cannot be read fails the audit of the production dependencies: no answer is not a clean answer.

/** The severities of an advisory, from the lowest. */
export const SEVERITIES = /** @type {const} */ (['info', 'low', 'moderate', 'high', 'critical']);
/** From this severity, an advisory against a production dependency fails the audit. */
export const PRODUCTION_LEVEL = 'moderate';

/**
 * @typedef {(typeof SEVERITIES)[number]} Severity
 * @typedef {{ id: string, severity: Severity, module: string, title: string, url: string,
 *   vulnerable: string, patched: string, paths: string[] }} Advisory
 * @typedef {{ advisories: Advisory[] }} Report
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function text(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/**
 * Reads the output of `pnpm audit --json`. Throws when it is no report: no JSON, an error of the
 * registry, or an advisory without a known severity.
 * @param {string} output
 * @returns {Report}
 */
export function readReport(output) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new Error(`no JSON: ${output.trim().slice(0, 200) || 'no output'}`);
  }
  if (!isRecord(parsed) || !isRecord(parsed.advisories) || !isRecord(parsed.metadata)) {
    throw new Error(`no audit report: ${JSON.stringify(parsed).slice(0, 200)}`);
  }
  /** @type {Advisory[]} */
  const advisories = [];
  for (const [id, advisory] of Object.entries(parsed.advisories)) {
    if (!isRecord(advisory)) {
      throw new Error(`advisory ${id} is no object`);
    }
    const severity = SEVERITIES.find((known) => known === advisory.severity);
    if (severity === undefined) {
      throw new Error(
        `advisory ${id} has the unknown severity ${JSON.stringify(advisory.severity)}`,
      );
    }
    const findings = Array.isArray(advisory.findings) ? advisory.findings : [];
    advisories.push({
      id,
      severity,
      module: text(advisory.module_name),
      title: text(advisory.title),
      url: text(advisory.url),
      vulnerable: text(advisory.vulnerable_versions),
      patched: text(advisory.patched_versions),
      paths: findings.flatMap((finding) =>
        isRecord(finding) && Array.isArray(finding.paths) ? finding.paths.map(text) : [],
      ),
    });
  }
  return { advisories };
}

/**
 * @param {Severity} severity
 * @param {Severity} level
 */
export function reaches(severity, level) {
  return SEVERITIES.indexOf(severity) >= SEVERITIES.indexOf(level);
}

/**
 * One advisory on one line.
 * @param {Advisory} advisory
 */
export function describeAdvisory(advisory) {
  const [first, ...others] = advisory.paths;
  const path =
    first === undefined ? '' : `; ${first}${others.length > 0 ? ` and ${others.length} more` : ''}`;
  return (
    `${advisory.severity}: ${advisory.module} ${advisory.vulnerable}, fixed in ` +
    `${advisory.patched || 'no version yet'}: ${advisory.title} (${advisory.url})${path}`
  );
}

/**
 * The judgement of the two audits. `production` and `development` are the outputs of
 * `pnpm audit --prod --json` and `pnpm audit --dev --json`.
 * @param {{ production: string, development: string, level?: Severity }} outputs
 * @returns {{ failed: boolean, errors: string[], warnings: string[], notes: string[] }}
 */
export function judgeAudits({ production, development, level = PRODUCTION_LEVEL }) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const notes = [];
  try {
    const report = readReport(production);
    const failing = report.advisories.filter((advisory) => reaches(advisory.severity, level));
    const lower = report.advisories.filter((advisory) => !reaches(advisory.severity, level));
    errors.push(
      ...failing.map((advisory) => `production dependency, ${describeAdvisory(advisory)}`),
    );
    warnings.push(
      ...lower.map((advisory) => `production dependency, ${describeAdvisory(advisory)}`),
    );
    notes.push(
      `production dependencies: ${failing.length} advisories from ${level}, ${lower.length} below it`,
    );
  } catch (error) {
    errors.push(
      'the audit of the production dependencies gave no report, so nothing is known about them ' +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
  }
  try {
    const report = readReport(development);
    warnings.push(
      ...report.advisories.map(
        (advisory) => `development dependency, ${describeAdvisory(advisory)}`,
      ),
    );
    notes.push(`development dependencies: ${report.advisories.length} advisories, reported only`);
  } catch (error) {
    warnings.push(
      'the audit of the development dependencies gave no report ' +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
  }
  return { failed: errors.length > 0, errors, warnings, notes };
}
