// The architecture rules that the development agreements cite as their checks, run as the
// repository configures them: dependency-cruiser's rules for the HealthyData client and for the
// web app's shared folders (§2, §5; `.dependency-cruiser.cjs`), and the lint rule that keeps the
// app-api from slicing or building IRIs by hand (§6; `eslint.config.mjs`).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { cruise } from 'dependency-cruiser';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';

const require = createRequire(import.meta.url);
const depcruiseConfig = require(join(REPO_ROOT, '.dependency-cruiser.cjs'));

describe('the rules of dependency-cruiser', () => {
  /** Files laid out as in the repository, each importing the files it names. */
  const files = {
    'packages/healthydata-client/src/index.ts': [],
    'apps/app-api/src/client.ts': ['../../../packages/healthydata-client/src/index.ts'],
    'packages/semantic-install/src/install.ts': ['../../healthydata-client/src/index.ts'],
    'scripts/smoke.ts': ['../packages/healthydata-client/src/index.ts'],
    'tests/integration/read.ts': ['../../packages/healthydata-client/src/index.ts'],
    'packages/core/src/store.ts': ['../../healthydata-client/src/index.ts'],
    'packages/editing/src/store.ts': ['../../healthydata-client/src/index.ts'],
    'apps/web/src/api/store.ts': ['../../../../packages/healthydata-client/src/index.ts'],
    'apps/web/src/library/List.module.css': null,
    'apps/web/src/library/List.ts': ['./List.module.css', '../Screen.module.css'],
    'apps/web/src/admin/Users.ts': ['../library/List.module.css', '../users/screen.ts'],
    'apps/web/src/workbench/Workbench.ts': ['../session/login.ts'],
    'apps/web/src/touch/Touch.ts': ['../session/login.ts'],
    'apps/web/src/Screen.module.css': null,
    'apps/web/src/App.tsx': ['./library/List.ts', './touch/Touch.ts', './workbench/Workbench.ts'],
    'apps/web/src/session/login.ts': ['../library/List.module.css', '../Screen.module.css'],
    'apps/web/src/users/screen.ts': ['../admin/Users.ts'],
    'apps/web/src/model/open.ts': ['../workbench/Workbench.ts'],
    'apps/web/src/main.ts': ['./App.tsx'],
  };
  let dir;
  let violations;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-depcruise-'));
    for (const [path, imports] of Object.entries(files)) {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(
        join(dir, path),
        imports === null
          ? '.x { color: red; }\n'
          : `${imports.map((target) => `import '${target}';`).join('\n')}\nexport {};\n`,
      );
    }
    const result = await cruise(
      ['apps', 'packages', 'scripts', 'tests'],
      {
        baseDir: dir,
        validate: true,
        ruleSet: { forbidden: depcruiseConfig.forbidden },
        tsPreCompilationDeps: true,
        doNotFollow: { path: 'node_modules' },
      },
      { extensions: ['.ts', '.tsx', '.css'] },
    );
    violations = result.output.summary.violations
      .filter((violation) =>
        ['healthydata-client-server-side-only', 'shared-web-not-to-shells'].includes(
          violation.rule.name,
        ),
      )
      .map((violation) => `${violation.rule.name}: ${violation.from} -> ${violation.to}`)
      .sort();
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keep the HealthyData client to the app-api, the installation, the scripts, and the tests', () => {
    expect(violations.filter((line) => line.startsWith('healthydata'))).toEqual([
      'healthydata-client-server-side-only: apps/web/src/api/store.ts -> packages/healthydata-client/src/index.ts',
      'healthydata-client-server-side-only: packages/core/src/store.ts -> packages/healthydata-client/src/index.ts',
      'healthydata-client-server-side-only: packages/editing/src/store.ts -> packages/healthydata-client/src/index.ts',
    ]);
  });

  it("keep the web app's shared folders from either shell, its styles included", () => {
    expect(violations.filter((line) => line.startsWith('shared'))).toEqual([
      'shared-web-not-to-shells: apps/web/src/model/open.ts -> apps/web/src/workbench/Workbench.ts',
      'shared-web-not-to-shells: apps/web/src/session/login.ts -> apps/web/src/library/List.module.css',
      'shared-web-not-to-shells: apps/web/src/users/screen.ts -> apps/web/src/admin/Users.ts',
    ]);
  });
});

describe('the lint rule against IRIs by hand in the app-api', () => {
  let linter;
  let config;

  beforeAll(async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    const forAppApi = await eslint.calculateConfigForFile(
      join(REPO_ROOT, 'apps/app-api/src/app.ts'),
    );
    linter = new Linter({ configType: 'flat' });
    config = [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        rules: { 'no-restricted-syntax': forAppApi.rules['no-restricted-syntax'] },
      },
    ];
  });

  const refused = (code) =>
    linter
      .verify(code, config, 'apps/app-api/src/example.ts')
      .filter((message) => message.ruleId === 'no-restricted-syntax').length;

  it('refuses slicing an IRI and building one by hand', () => {
    for (const code of [
      'const metadata = `${model}/metadata`;',
      'const iri = `${owner}/property/${String(index)}`;',
      'const isView = (iri: string) => iri.startsWith(`${model}/view/`);',
      'const iri = `${baseIri}model/${modelId}`;',
      'const prefix = `${baseIri}access/grant/`;',
      "const at = subject.lastIndexOf('/image/');",
      "const owner = subject.slice(0, subject.lastIndexOf('/'));",
      "const [kind, id] = iri.slice(model.length + 1).split('/');",
      'const id = subject.slice(prefix.length);',
      "const iri = model + '/metadata';",
      "const prefix = baseIri + 'user/';",
    ]) {
      expect(refused(code), code).toBeGreaterThan(0);
    }
  });

  it('allows the identity modules, and texts that are no IRIs', () => {
    for (const code of [
      'const metadata = metadataIri(model);',
      'const id = refOf(model, iri)?.id;',
      "const route = '/api/models/:modelId/views/:viewId';",
      'const url = new URL(`users/${encodeURIComponent(sender)}/sendMail`, graph);',
      'const term = `${SKOS}inScheme`;',
      "const payload = value.slice(0, value.indexOf('.'));",
    ]) {
      expect(refused(code), code).toBe(0);
    }
  });
});
