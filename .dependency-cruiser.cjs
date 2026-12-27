// Architecture rules from AGENTS.md and docs/development-agreements.md §2, enforced automatically.

const { existsSync, readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

/** A text as a regular expression that matches it alone. */
const exactly = (text) => `^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;

/**
 * The entries of the packages under a root: the files that their package.json exports. A folder
 * without a package.json is no package, such as the `node_modules` that Git leaves of a package
 * that another branch has, and a file is none either.
 * @param {string} root
 */
function packageEntries(root) {
  return readdirSync(join(root, 'packages'))
    .filter((name) => existsSync(join(root, 'packages', name, 'package.json')))
    .flatMap((name) => {
      const { exports: entries = {} } = JSON.parse(
        readFileSync(join(root, 'packages', name, 'package.json'), 'utf8'),
      );
      return Object.values(entries).map((target) =>
        exactly(`packages/${name}/${target.replace(/^\.\//, '')}`),
      );
    });
}

/**
 * The entries of this repository's packages. Code outside a package reaches it only through them
 * (#309, #332), so that what a package keeps to itself can change without its callers.
 */
const PACKAGE_ENTRIES = packageEntries(__dirname);

/**
 * The generators of core's generated modules read core's namespaces without its entry, which
 * loads the modules they write: a generator has to run while those are out of date or broken.
 */
const GENERATORS_OF_CORE = '^scripts/lib/(metamodel|modelling)-turtle\\.mjs$';

/**
 * The imports that reached into a package without its entry when the rule came (#332), each from
 * one file to one file. The list only shrinks: scripts/lib/architecture-rules.test.mjs fails on an
 * import of it that is gone, and nothing is added; #406 removes them.
 */
const THROUGH_ENTRIES_LISTED = [
  ['scripts/lib/archi-hints.test.mjs', 'packages/core/src/generated/metamodel.ts'],
  ['scripts/lib/archi-icons.test.mjs', 'packages/core/src/generated/metamodel.ts'],
  ['tests/integration/smoke/imports.mjs', 'packages/model-rdf/test/reference-models.ts'],
];

const THROUGH_ENTRIES_COMMENT =
  'Code outside a package reaches it through an entry that its package.json exports (#309, #332).';

const EDITOR_PARTS_COMMENT =
  "A part of the app-api's editor imports no other module that builds operations: not another part, not the editor, which gives each operation to its part, and not the import into a model or the change of an ID. What the parts share (models/editor/) imports neither a part nor the editor (#315).";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      // The fetch client that @hey-api/openapi-ts generates has a cycle of its own between its
      // types and utilities (scripts/lib/openapi-client.mjs); it is third-party code.
      severity: 'error',
      from: { pathNot: '^packages/(healthydata|app-api)-client/src/generated/client/' },
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-archi-master',
      comment: 'archi-master/ is a read-only reference, not a build source.',
      severity: 'error',
      from: {},
      to: { path: '^archi-master/' },
    },
    {
      name: 'web-not-to-app-api',
      comment: 'The web app talks to the app-api over HTTP, not through imports.',
      severity: 'error',
      from: { path: '^apps/web/' },
      to: { path: '^apps/app-api/' },
    },
    {
      name: 'healthydata-client-server-side-only',
      comment:
        'HealthyData is reached by server-side code only: the app-api, the semantic installation, the scripts, and the tests; the web and the shared packages talk to the app-api (development agreements §2 and §5).',
      severity: 'error',
      from: {
        pathNot: '^(apps/app-api|packages/(healthydata-client|semantic-install)|scripts|tests)/',
      },
      to: { path: '^packages/healthydata-client/' },
    },
    {
      name: 'app-api-not-to-web',
      severity: 'error',
      from: { path: '^apps/app-api/' },
      to: { path: '^apps/web/' },
    },
    {
      name: 'app-api-no-database-drivers',
      comment: 'The app-api uses only the HealthyData API, never a database directly.',
      severity: 'error',
      from: { path: '^apps/app-api/' },
      to: {
        path: 'node_modules/(pg|pg-pool|postgres|mysql2?|knex|kysely|drizzle-orm|typeorm|sequelize|@prisma/client)/',
      },
    },
    {
      name: 'editor-parts-apart',
      comment: EDITOR_PARTS_COMMENT,
      severity: 'error',
      from: { path: '^apps/app-api/src/models/editor/' },
      to: { path: '^apps/app-api/src/models/(operations\\.ts$|editor/parts/)' },
    },
    {
      name: 'editor-parts-apart',
      comment: EDITOR_PARTS_COMMENT,
      severity: 'error',
      from: { path: '^apps/app-api/src/models/editor/parts/' },
      to: { path: '^apps/app-api/src/models/(model-import|change-id)\\.ts$' },
    },
    {
      name: 'web-no-node-builtins',
      comment:
        'Browser code (the web app, the diagram engine, the editing package, and the app-api client) does not use Node built-ins.',
      severity: 'error',
      from: { path: '^(apps/web|packages/(diagram|editing|app-api-client))/src/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'editing-framework-free',
      comment:
        'The editing package serves any shell: no UI framework, query library, or i18n in it (its shell brings them).',
      severity: 'error',
      from: { path: '^packages/editing/' },
      to: {
        path: 'node_modules/(react|react-dom|react-i18next|i18next|@tanstack|dockview-react)/',
      },
    },
    {
      name: 'touch-shell-not-to-classic-shell',
      comment:
        "The touch shell uses the web app's shared modules, never the classic shell's own screens (ADR-0020).",
      severity: 'error',
      from: { path: '^apps/web/src/touch/' },
      to: { path: '^apps/web/src/(workbench|library|admin)/' },
    },
    {
      name: 'classic-shell-not-to-touch-shell',
      comment:
        'Only the app loads the touch shell; nothing else of the web app imports it (ADR-0020).',
      severity: 'error',
      from: { path: '^apps/web/src/', pathNot: '^apps/web/src/(touch/|App\\.tsx$)' },
      to: { path: '^apps/web/src/touch/' },
    },
    {
      name: 'shared-web-not-to-shells',
      comment:
        "The web app's shared folders serve both shells: they import neither shell's own screens nor their styles; only the app loads a shell (ADR-0020).",
      severity: 'error',
      from: {
        path: '^apps/web/src/',
        pathNot: '^apps/web/src/(workbench/|library/|admin/|touch/|App\\.tsx$)',
      },
      to: { path: '^apps/web/src/(workbench|library|admin|touch)/' },
    },
    {
      name: 'isomorphic-packages-no-node-builtins',
      comment:
        'core, archimate-io, exchange, model-rdf, notation, and texts run in the browser as well as in Node.',
      severity: 'error',
      from: { path: '^packages/(core|archimate-io|exchange|model-rdf|notation|texts)/src/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'packages-not-to-scripts',
      comment: 'Generated code is committed; packages do not import the generators.',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^scripts/' },
    },
    {
      name: 'packages-not-to-apps',
      comment: 'Shared packages do not depend on applications.',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'packages-through-entries',
      comment: THROUGH_ENTRIES_COMMENT,
      severity: 'error',
      from: {
        path: '^(scripts|tests)/',
        pathNot: [GENERATORS_OF_CORE, ...THROUGH_ENTRIES_LISTED.map(([from]) => exactly(from))],
      },
      to: { path: '^packages/', pathNot: PACKAGE_ENTRIES },
    },
    {
      name: 'packages-through-entries',
      comment: THROUGH_ENTRIES_COMMENT,
      severity: 'error',
      from: { path: '^(apps|packages)/([^/]+)/' },
      to: { path: '^packages/', pathNot: ['^packages/$2/', ...PACKAGE_ENTRIES] },
    },
    {
      name: 'packages-through-entries',
      comment: THROUGH_ENTRIES_COMMENT,
      severity: 'error',
      from: { path: GENERATORS_OF_CORE },
      to: {
        path: '^packages/',
        pathNot: [...PACKAGE_ENTRIES, exactly('packages/core/src/namespaces.ts')],
      },
    },
    // Each file of the list reaches into a package by the one import listed, and by no other.
    ...THROUGH_ENTRIES_LISTED.map(([from, to]) => ({
      name: 'packages-through-entries',
      comment: THROUGH_ENTRIES_COMMENT,
      severity: 'error',
      from: { path: exactly(from) },
      to: { path: '^packages/', pathNot: [...PACKAGE_ENTRIES, exactly(to)] },
    })),
    {
      name: 'oidc-mock-tests-only',
      comment:
        "The mock provider of OpenID Connect serves the app-api's tests and, as its own container, the smoke stack; nothing else imports it (#332).",
      severity: 'error',
      from: { pathNot: '^(apps/app-api/test|packages/oidc-mock)/' },
      to: { path: '^packages/oidc-mock/' },
    },
    {
      name: 'src-not-to-dev-deps',
      comment: 'Production code does not import devDependencies.',
      severity: 'error',
      from: { path: '^(apps|packages)/[^/]+/src/' },
      to: { dependencyTypes: ['npm-dev'], dependencyTypesNot: ['type-only'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(archi-master|\\.cache|node_modules|test-results|dist)/' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      // Types-only packages such as @rdfjs/types have no main file, only "types".
      mainFields: ['module', 'main', 'types', 'typings'],
      extensions: ['.ts', '.tsx', '.d.ts', '.mjs', '.js', '.json'],
    },
  },
};

// For the tests of the list and of the entries; not enumerable, as dependency-cruiser refuses a key
// it does not know.
Object.defineProperty(module.exports, 'THROUGH_ENTRIES_LISTED', { value: THROUGH_ENTRIES_LISTED });
Object.defineProperty(module.exports, 'packageEntries', { value: packageEntries });
