// The architecture rules that the development agreements cite as their checks, run as the
// repository configures them: dependency-cruiser's rules for the HealthyData client and for the
// web app's shared folders (§2, §5; `.dependency-cruiser.cjs`), the lint rule that keeps the
// app-api from slicing or building IRIs by hand (§6; `eslint.config.mjs`), and the lint rule that
// keeps the browser's storage to one module of the web (§2; ADR-0016, #301).

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

describe("the lint rule that keeps the browser's storage to one module of the web", () => {
  const OWNER = 'apps/web/src/browserStorage.ts';
  const RULE = 'no-restricted-syntax';

  /**
   * The folders whose source the browser loads: the web, and the packages of this repository that
   * it depends on, with theirs.
   */
  function bundle() {
    const folders = new Set();
    const queue = ['apps/web'];
    while (queue.length > 0) {
      const folder = queue.pop();
      if (folders.has(folder)) {
        continue;
      }
      folders.add(folder);
      const { dependencies = {} } = JSON.parse(
        readFileSync(join(REPO_ROOT, folder, 'package.json'), 'utf8'),
      );
      for (const [name, range] of Object.entries(dependencies)) {
        if (range.startsWith('workspace:')) {
          queue.push(`packages/${name.slice(name.indexOf('/') + 1)}`);
        }
      }
    }
    return [...folders].sort();
  }

  /** Every source file of a folder, as a path from the repository's root. */
  const sourcesOf = (folder) =>
    readdirSync(join(REPO_ROOT, folder, 'src'), { recursive: true })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => `${folder}/src/${file.replaceAll('\\', '/')}`)
      .sort();

  let eslint;
  let linter;
  let config;
  /** The rule as configured for each source file of the bundle that is linted, by its path. */
  let configured;

  beforeAll(async () => {
    eslint = new ESLint({ cwd: REPO_ROOT });
    const files = bundle().flatMap(sourcesOf);
    configured = new Map();
    for (const file of files) {
      // The API client that is generated from the contracts is not linted (`eslint.config.mjs`).
      if (!(await eslint.isPathIgnored(join(REPO_ROOT, file)))) {
        const { rules } = await eslint.calculateConfigForFile(join(REPO_ROOT, file));
        configured.set(file, rules[RULE]);
      }
    }
    linter = new Linter({ configType: 'flat' });
    config = [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        rules: { [RULE]: configured.get('apps/web/src/main.tsx') },
      },
    ];
  });

  it('reads the web and every package that the web bundles', () => {
    expect(bundle()).toEqual([
      'apps/web',
      'packages/app-api-client',
      'packages/core',
      'packages/diagram',
      'packages/editing',
      'packages/notation',
      'packages/texts',
    ]);
    const folders = new Set([...configured.keys()].map((file) => file.split('/src/')[0]));
    // Each of them has source files that the rule is asked for.
    expect([...folders].sort()).toEqual(bundle());
  });

  it('is an error in every file of them, which fails the check, and off in the one module alone', () => {
    const rule = configured.get('apps/web/src/main.tsx');
    expect(rule?.[0]).toBe(2);
    const others = [...configured].filter(
      ([, each]) => JSON.stringify(each) !== JSON.stringify(rule),
    );
    expect(others.map(([file]) => file)).toEqual([OWNER]);
    expect(configured.get(OWNER)?.[0]).toBe(0);
  });

  const refused = (code) =>
    linter.verify(code, config, 'apps/web/src/example.ts').filter((message) => {
      if (message.ruleId === null) {
        throw new Error(`${code}: ${message.message}`);
      }
      return message.ruleId === RULE;
    }).length;

  it('refuses the storage of the browser, whatever holds it', () => {
    for (const code of [
      "const shell = window.localStorage.getItem('webarchi.shell');",
      "localStorage.setItem('webarchi.clipboard', copy);",
      "window.sessionStorage.setItem('copy', copy);",
      'sessionStorage.clear();',
      'const store = globalThis.localStorage;',
      'const store = self.localStorage;',
      'const { localStorage } = window;',
      'const { sessionStorage: store } = window;',
      "const store = window['localStorage'];",
      'const store = window?.localStorage;',
      'const w = window; w.localStorage.clear();',
      'function clear(w: Window) { w.localStorage.clear(); }',
      'window.window.localStorage.clear();',
      'document.defaultView?.localStorage.clear();',
      '(window as Window).sessionStorage.clear();',
    ]) {
      expect(refused(code), code).toBeGreaterThan(0);
    }
  });

  it('refuses the event of its changes, as a listener and as a property', () => {
    for (const code of [
      "window.addEventListener('storage', listener);",
      "addEventListener('storage', listener);",
      "target.addEventListener('storage', listener, { passive: true });",
      'window.addEventListener(`storage`, listener);',
      'window.onstorage = listener;',
      'onstorage = listener;',
      "window['onstorage'] = listener;",
      "window.dispatchEvent(new StorageEvent('storage', { key }));",
    ]) {
      expect(refused(code), code).toBeGreaterThan(0);
    }
  });

  it('refuses the other stores of the browser', () => {
    for (const code of [
      "indexedDB.open('webarchi');",
      "window.indexedDB.open('webarchi');",
      "void caches.open('webarchi');",
      "void self.caches.open('webarchi');",
      "document.cookie = 'shell=classic';",
      'const { cookie } = document;',
      "const all = document['cookie'];",
      "void cookieStore.set('shell', 'classic');",
      'void navigator.storage.getDirectory();',
      'void window.navigator.storage.persist();',
    ]) {
      expect(refused(code), code).toBeGreaterThan(0);
    }
  });

  it('allows the module that owns it, the other events, and names that are no store', () => {
    for (const code of [
      "const shell = readStored('shell');",
      "writeStoredJson('clipboard', copy);",
      "onStoredChange('clipboard', listener);",
      "window.addEventListener('hashchange', listener);",
      'const storage = layout.storage;',
      'const cached = new Map<string, string>();',
      "const text = t('session.cookie');",
      'const languages = navigator.languages;',
    ]) {
      expect(refused(code), code).toBe(0);
    }
  });
});
