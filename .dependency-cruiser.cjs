// Architecture rules from AGENTS.md and docs/development-agreements.md §2, enforced automatically.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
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
      name: 'web-no-node-builtins',
      comment: 'Browser code does not use Node built-ins.',
      severity: 'error',
      from: { path: '^apps/web/src/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'packages-not-to-apps',
      comment: 'Shared packages do not depend on applications.',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'src-not-to-dev-deps',
      comment: 'Production code does not import devDependencies.',
      severity: 'error',
      from: { path: '^apps/[^/]+/src/' },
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
      extensions: ['.ts', '.tsx', '.mjs', '.js', '.json'],
    },
  },
};
