// The oracle of the 401/403 matrix (ADR-0016; docs/end-user-authentication-plan.md, sections 2.2
// and 2.8): what a role must get on a route with a declaration `x-access`, from the declaration
// and the role alone, and the IDs of the matrix in the place of a path's parameters. Pure, so that
// the smoke suite's matrix (tests/integration/access-matrix.mjs) rests on a unit-tested table.

/** @type {Readonly<Record<string, number>>} */
const ROLE_RANK = { reader: 1, editor: 2, owner: 3 };
const GRANT_ADMINISTRATORS = new Set(['modeladmin', 'admin']);

/**
 * The grant of a role on the matrix model, as the suite set it up.
 * @type {Readonly<Record<string, string>>}
 */
const GRANT_OF = { reader: 'reader', editor: 'editor', owner: 'owner' };

/**
 * What a role must get on a route with the declaration: 401, 403, or 'ok' (anything else).
 * @param {Record<string, unknown>} declaration
 * @param {string} role
 */
export function expectedAnswer(declaration, role) {
  if (role === 'anonymous') {
    return 'public' in declaration ? 'ok' : 401;
  }
  if ('public' in declaration || 'signedIn' in declaration) {
    return 'ok';
  }
  if ('level' in declaration) {
    if (declaration.level === 'admin') {
      return role === 'admin' ? 'ok' : 403;
    }
    return GRANT_ADMINISTRATORS.has(role) ? 'ok' : 403;
  }
  if ('model' in declaration) {
    const rank = ROLE_RANK[GRANT_OF[role] ?? ''] ?? 0;
    if (declaration.model === 'manage') {
      return rank === ROLE_RANK.owner || GRANT_ADMINISTRATORS.has(role) ? 'ok' : 403;
    }
    const required = ROLE_RANK[String(declaration.model)];
    return required !== undefined && rank >= required ? 'ok' : 403;
  }
  if ('template' in declaration) {
    if (declaration.template === 'reader') {
      return 'ok';
    }
    if (declaration.template === 'owner') {
      return role === 'owner' ? 'ok' : 403;
    }
    return role === 'owner' || GRANT_ADMINISTRATORS.has(role) ? 'ok' : 403;
  }
  throw new Error(`unknown declaration ${JSON.stringify(declaration)}`);
}

/**
 * The path of an operation with the matrix's IDs in place of its parameters.
 * @param {string} template
 * @param {Record<string, string>} ids
 */
export function pathWithIds(template, ids) {
  return template.replace(/\{(\w+)\}/g, (_match, name) => {
    if (name in ids) {
      return encodeURIComponent(/** @type {string} */ (ids[name]));
    }
    return name === 'number' ? '1' : 'none';
  });
}
