// Architectuurregels uit AGENTS.md en docs/ontwikkelafspraken.md §2, automatisch afgedwongen.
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
      comment: 'archi-master/ is een read-only referentie en geen bouwbron.',
      severity: 'error',
      from: {},
      to: { path: '^archi-master/' },
    },
    {
      name: 'web-not-to-app-api',
      comment: 'De webapp praat met de app-api via HTTP, niet via imports.',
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
      comment:
        'De app-api gebruikt uitsluitend de HealthyData API, nooit rechtstreeks een database.',
      severity: 'error',
      from: { path: '^apps/app-api/' },
      to: {
        path: 'node_modules/(pg|pg-pool|postgres|mysql2?|knex|kysely|drizzle-orm|typeorm|sequelize|@prisma/client)/',
      },
    },
    {
      name: 'web-no-node-builtins',
      comment: 'Browsercode gebruikt geen Node-builtins.',
      severity: 'error',
      from: { path: '^apps/web/src/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'packages-not-to-apps',
      comment: 'Gedeelde packages zijn niet afhankelijk van applicaties.',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'src-not-to-dev-deps',
      comment: 'Productiecode importeert geen devDependencies.',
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
