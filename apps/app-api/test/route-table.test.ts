// The routes of the app-api as its router holds them, not as the OpenAPI document describes them,
// which leaves out a hidden route (#332): every route is under /api, where the app refuses to
// register one that declares no requirement (`x-access`, ADR-0016), and every read route of a
// model's content has its row of HealthyData calls in the route table of ADR-0011. CI counts a
// change of ADR-0011 alone as documentation and does not run this test for it
// (#ISSUE-adr-0011-as-code).

import { readFileSync } from 'node:fs';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operationsApp } from './operations-app.ts';

/** A route of the router: its path and its methods. */
interface Route {
  readonly path: string;
  readonly methods: readonly string[];
}

/**
 * The routes of Fastify's printed tree (`printRoutes({ commonPrefix: false })`): each line is a
 * branch, four characters deep per level, with the part of the path it adds to its parent's and,
 * for a route, its methods in parentheses.
 */
function routesOfTree(tree: string): Route[] {
  const routes: Route[] = [];
  const paths: string[] = [];
  for (const line of tree.split('\n')) {
    const branch = /^((?:[│ ] {3})*)[├└]── (\S+)(?: \(([A-Z, ]+)\))?$/u.exec(line);
    if (branch === null) {
      continue;
    }
    const [, indent = '', part = '', methods] = branch;
    const depth = indent.length / 4;
    const path = (depth === 0 ? '' : (paths[depth - 1] ?? '')) + part;
    paths[depth] = path;
    paths.length = depth + 1;
    if (methods !== undefined) {
      routes.push({ path, methods: methods.split(', ') });
    }
  }
  return routes;
}

/**
 * The GET routes under /api/models that do not read a model's content, so that ADR-0011 has no
 * row for them, each with where its bound is decided.
 */
const NOT_CONTENT_READS: Readonly<Record<string, string>> = {
  '/api/models/:modelId/access': 'the grants of the model, by the access store (ADR-0016)',
  '/api/models/:modelId/events': 'the event stream of the model (ADR-0019)',
};

/**
 * The read routes of a model's content that had no row in ADR-0011 when this check came (#332).
 * The list only shrinks: a route that gets its row, with the unit test that counts its calls,
 * leaves it.
 */
const WITHOUT_ROW_LISTED: readonly string[] = [
  // Argued in ADR-0011 ("The export writes other formats from the same read"), without a row and
  // without a count of its calls; #ISSUE-adr-0011-export-row gives it both.
  '/api/models/:modelId/export',
];

/** The routes of the route table of ADR-0011, as their first cell names them. */
function routesOfAdr0011(): Set<string> {
  const text = readFileSync(
    new URL('../../../docs/adr/0011-read-models-over-healthydata.md', import.meta.url),
    'utf8',
  );
  return new Set(
    [...text.matchAll(/^\| `(GET|POST) (\/api\/[^`?\s]+)[^`]*` \|/gmu)].map(
      ([, method = '', path = '']) => `${method} ${path}`,
    ),
  );
}

let app: AppInstance;
let routes: Route[];

beforeAll(async () => {
  ({ app } = await operationsApp([], { access: {} }));
  routes = routesOfTree(app.printRoutes({ commonPrefix: false }));
});

afterAll(async () => {
  await app.close();
});

describe('the route table of the app-api', () => {
  it('is read from the router, with every level of its tree', () => {
    expect(
      routesOfTree(
        [
          '├── /api/models (GET, HEAD)',
          '│   └── /:modelId (GET, HEAD, DELETE)',
          '│       ├── /tree (GET, HEAD)',
          '│       │   └── -path/:objectId (GET, HEAD)',
          '│       └── /image (GET, HEAD)',
          '│           └── s (GET, HEAD)',
          '└── /api/session',
          '    └── /code (POST)',
        ].join('\n'),
      ),
    ).toEqual([
      { path: '/api/models', methods: ['GET', 'HEAD'] },
      { path: '/api/models/:modelId', methods: ['GET', 'HEAD', 'DELETE'] },
      { path: '/api/models/:modelId/tree', methods: ['GET', 'HEAD'] },
      { path: '/api/models/:modelId/tree-path/:objectId', methods: ['GET', 'HEAD'] },
      { path: '/api/models/:modelId/image', methods: ['GET', 'HEAD'] },
      { path: '/api/models/:modelId/images', methods: ['GET', 'HEAD'] },
      { path: '/api/session/code', methods: ['POST'] },
    ]);
    expect(routes.length).toBeGreaterThan(50);
    expect(routes).toContainEqual({ path: '/api/docs/openapi.json', methods: ['GET', 'HEAD'] });
  });

  it('holds routes under /api alone, where the app refuses one without a declaration', () => {
    expect(routes.filter((route) => !route.path.startsWith('/api/'))).toEqual([]);
    expect(() => app.get('/api/undeclared', () => ({}))).toThrow(
      'The route GET /api/undeclared declares no x-access',
    );
  });

  it("gives every read route of a model's content its row in the route table of ADR-0011", () => {
    const rows = routesOfAdr0011();
    const reads = routes
      .filter((route) => route.path.startsWith('/api/models') && route.methods.includes('GET'))
      .map((route) => route.path)
      .filter((path) => !(path in NOT_CONTENT_READS));
    expect(reads.length).toBeGreaterThan(20);
    expect(reads.filter((path) => !rows.has(`GET ${path}`)).sort()).toEqual(
      [...WITHOUT_ROW_LISTED].sort(),
    );
    // A row names a route that exists.
    const all = new Set(
      routes.flatMap((route) => route.methods.map((method) => `${method} ${route.path}`)),
    );
    expect([...rows].filter((row) => !all.has(row))).toEqual([]);
    expect(Object.keys(NOT_CONTENT_READS).filter((path) => !all.has(`GET ${path}`))).toEqual([]);
  });
});
