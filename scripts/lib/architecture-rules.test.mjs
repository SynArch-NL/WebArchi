// The architecture rules that the development agreements cite as their checks, run as the
// repository configures them: dependency-cruiser's rules for the HealthyData client and for the
// web app's shared folders (§2, §5; `.dependency-cruiser.cjs`), the lint rule that keeps the
// app-api from slicing or building IRIs by hand (§6; `eslint.config.mjs`), and the lint rules that
// keep the browser's storage to one module of the web (ADR-0016, #301).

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
  const RULES = ['healthydata-client-server-side-only', 'shared-web-not-to-shells'];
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
    // Only errors fail `pnpm depcruise`: a rule set to warn or info would refuse nothing.
    violations = result.output.summary.violations
      .filter(
        (violation) => RULES.includes(violation.rule.name) && violation.rule.severity === 'error',
      )
      .map((violation) => `${violation.rule.name}: ${violation.from} -> ${violation.to}`)
      .sort();
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('are errors, which fail the check', () => {
    expect(
      RULES.map((name) => depcruiseConfig.forbidden.find((rule) => rule.name === name)?.severity),
    ).toEqual(['error', 'error']);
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
  /** Files of the app-api at every depth of its source. */
  const SOURCES = [
    'apps/app-api/src/app.ts',
    'apps/app-api/src/models/reader.ts',
    'apps/app-api/src/access/store.ts',
    'apps/app-api/src/routes/models.ts',
  ];
  let rules;
  let linter;
  let config;

  beforeAll(async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    rules = await Promise.all(
      SOURCES.map(
        async (path) =>
          (await eslint.calculateConfigForFile(join(REPO_ROOT, path))).rules[
            'no-restricted-syntax'
          ],
      ),
    );
    linter = new Linter({ configType: 'flat' });
    config = [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        rules: { 'no-restricted-syntax': rules[0] },
      },
    ];
  });

  it('is an error in every file of the app-api, which fails the check', () => {
    // `eslint .` fails on errors only: a rule set to warn would refuse nothing.
    for (const [index, rule] of rules.entries()) {
      expect(rule?.[0], SOURCES[index]).toBe(2);
      expect(rule, SOURCES[index]).toEqual(rules[0]);
    }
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
      'const rest = iri.slice(model.length + 1);',
      'const id = subject.slice(prefix.length);',
      'const id = subject.substring(prefix.length);',
      "const id = subject.replace(prefix, '');",
      "const rest = iri.replaceAll(`${model}/`, '');",
      "const id = subject.replace(options.baseIri, '');",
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
      'const head = value.slice(0, value.length - 1);',
      "const name = raw.replace(DIRECTION_CONTROLS, '');",
      "const name = raw.replace(/\\s+/gu, '');",
    ]) {
      expect(refused(code), code).toBe(0);
    }
  });
});

describe("the lint rules that keep the browser's storage to one module of the web", () => {
  /** Files of the web at every depth of its source, and the module that owns the storage. */
  const SOURCES = [
    'apps/web/src/App.tsx',
    'apps/web/src/session/session.ts',
    'apps/web/src/views/clipboard.ts',
    'apps/web/src/workbench/views/ViewEditor.tsx',
  ];
  const OWNER = 'apps/web/src/browserStorage.ts';
  const RULES = ['no-restricted-globals', 'no-restricted-properties', 'no-restricted-syntax'];
  let configured;
  let owner;
  let linter;
  let config;

  beforeAll(async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    const rulesOf = async (path) => {
      const { rules } = await eslint.calculateConfigForFile(join(REPO_ROOT, path));
      return Object.fromEntries(RULES.map((name) => [name, rules[name]]));
    };
    configured = await Promise.all(SOURCES.map(rulesOf));
    owner = await rulesOf(OWNER);
    linter = new Linter({ configType: 'flat' });
    config = [
      { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, rules: configured[0] },
    ];
  });

  it('are errors in every file of the web, which fail the check, and off in the one module', () => {
    for (const [index, rules] of configured.entries()) {
      for (const name of RULES) {
        expect(rules[name]?.[0], `${SOURCES[index]}: ${name}`).toBe(2);
      }
      expect(rules, SOURCES[index]).toEqual(configured[0]);
    }
    for (const name of RULES) {
      expect(owner[name]?.[0], name).toBe(0);
    }
  });

  const refused = (code) =>
    linter
      .verify(code, config, 'apps/web/src/example.ts')
      .filter((message) => RULES.includes(message.ruleId)).length;

  it('refuse the storage of the browser and the event of its changes', () => {
    for (const code of [
      "const shell = window.localStorage.getItem('webarchi.shell');",
      "localStorage.setItem('webarchi.clipboard', copy);",
      "window.sessionStorage.setItem('copy', copy);",
      'sessionStorage.clear();',
      'const store = globalThis.localStorage;',
      'const store = self.localStorage;',
      'const { localStorage } = window;',
      "window.addEventListener('storage', listener);",
    ]) {
      expect(refused(code), code).toBeGreaterThan(0);
    }
  });

  it('allow the module that owns it, and the other events of the window', () => {
    for (const code of [
      "const shell = readStored('shell');",
      "writeStoredJson('clipboard', copy);",
      "onStoredChange('clipboard', listener);",
      "window.addEventListener('hashchange', listener);",
      'const storage = layout.storage;',
    ]) {
      expect(refused(code), code).toBe(0);
    }
  });
});
