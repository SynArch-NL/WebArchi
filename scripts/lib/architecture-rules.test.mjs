// The architecture rules that the development agreements cite as their checks, run as the
// repository configures them: dependency-cruiser's rules for the HealthyData client, for the web
// app's shared folders (§2, §5; `.dependency-cruiser.cjs`), and for the parts of the app-api's
// editor (ADR-0014, #315), the lint rule that keeps the
// app-api from slicing or building IRIs by hand (§6; `eslint.config.mjs`), the lint rule that
// keeps the browser's storage to one module of the web (§2; ADR-0016, #301), and the one that holds
// the specs of the GUI suite to the test that watches the content security policy (#303).

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { cruise } from 'dependency-cruiser';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { eslintDirectives } from './eslint-directives.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const require = createRequire(import.meta.url);
const depcruiseConfig = require(join(REPO_ROOT, '.dependency-cruiser.cjs'));

describe('the rules of dependency-cruiser', () => {
  const RULES = [
    'editor-parts-apart',
    'healthydata-client-server-side-only',
    'shared-web-not-to-shells',
  ];
  /** Files laid out as in the repository, each importing the files it names, or a type of them. */
  const files = {
    'packages/healthydata-client/src/index.ts': [],
    'apps/app-api/src/client.ts': ['../../../packages/healthydata-client/src/index.ts'],
    'apps/app-api/src/models/model-queries.ts': [],
    'apps/app-api/src/models/editor/context.ts': ['../model-queries.ts', './parts/text.ts'],
    // What the parts share may take a type of the import into a model, whose problems its error has.
    'apps/app-api/src/models/editor/errors.ts': ['../operations.ts', 'type ../model-import.ts'],
    'apps/app-api/src/models/editor/parts/attributes.ts': ['type ./text.ts', '../../change-id.ts'],
    'apps/app-api/src/models/editor/parts/format.ts': ['../errors.ts', './text.ts'],
    'apps/app-api/src/models/editor/parts/properties.ts': [
      '../../operations.ts',
      'type ../../model-import.ts',
    ],
    'apps/app-api/src/models/editor/parts/text.ts': ['../../model-queries.ts'],
    'apps/app-api/src/models/change-id.ts': [],
    'apps/app-api/src/models/model-import.ts': ['type ./editor/errors.ts'],
    'apps/app-api/src/models/operations.ts': [
      './editor/context.ts',
      './editor/parts/format.ts',
      './change-id.ts',
    ],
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
  const importOf = (target) =>
    target.startsWith('type ')
      ? `import type { Example } from '${target.slice('type '.length)}';`
      : `import '${target}';`;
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
          : `${imports.map(importOf).join('\n')}\nexport {};\n`,
      );
    }
    const result = await cruise(
      ['apps', 'packages', 'scripts', 'tests'],
      {
        baseDir: dir,
        validate: true,
        ruleSet: { forbidden: depcruiseConfig.forbidden },
        // As configured: without it, an import of a type alone is not seen.
        tsPreCompilationDeps: depcruiseConfig.options.tsPreCompilationDeps,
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
    ).toEqual(RULES.map(() => 'error'));
  });

  it('keep the HealthyData client to the app-api, the installation, the scripts, and the tests', () => {
    expect(violations.filter((line) => line.startsWith('healthydata'))).toEqual([
      'healthydata-client-server-side-only: apps/web/src/api/store.ts -> packages/healthydata-client/src/index.ts',
      'healthydata-client-server-side-only: packages/core/src/store.ts -> packages/healthydata-client/src/index.ts',
      'healthydata-client-server-side-only: packages/editing/src/store.ts -> packages/healthydata-client/src/index.ts',
    ]);
  });

  it("keep the parts of the app-api's editor, and what they share, from the parts and the editor, types included", () => {
    expect(violations.filter((line) => line.startsWith('editor'))).toEqual([
      'editor-parts-apart: apps/app-api/src/models/editor/context.ts -> apps/app-api/src/models/editor/parts/text.ts',
      'editor-parts-apart: apps/app-api/src/models/editor/errors.ts -> apps/app-api/src/models/operations.ts',
      'editor-parts-apart: apps/app-api/src/models/editor/parts/attributes.ts -> apps/app-api/src/models/change-id.ts',
      'editor-parts-apart: apps/app-api/src/models/editor/parts/attributes.ts -> apps/app-api/src/models/editor/parts/text.ts',
      'editor-parts-apart: apps/app-api/src/models/editor/parts/format.ts -> apps/app-api/src/models/editor/parts/text.ts',
      'editor-parts-apart: apps/app-api/src/models/editor/parts/properties.ts -> apps/app-api/src/models/model-import.ts',
      'editor-parts-apart: apps/app-api/src/models/editor/parts/properties.ts -> apps/app-api/src/models/operations.ts',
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

describe("the lint rule that holds the GUI suite's specs to the suite's own test (#303)", () => {
  const RULE = 'no-restricted-imports';

  it('is an error in every spec, of both shells, and refuses the test of Playwright itself', async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    const specs = readdirSync(join(REPO_ROOT, 'tests/gui/specs')).filter((file) =>
      file.endsWith('.spec.ts'),
    );
    expect(specs).not.toEqual([]);
    for (const spec of specs) {
      const config = await eslint.calculateConfigForFile(join(REPO_ROOT, 'tests/gui/specs', spec));
      expect(config.rules[RULE]?.[0], spec).toBe(2);
    }
    const { rules } = await eslint.calculateConfigForFile(
      join(REPO_ROOT, 'tests/gui/specs/views.spec.ts'),
    );
    const refused = (code) =>
      new Linter({ configType: 'flat' })
        .verify(
          code,
          [
            {
              files: ['**/*.ts'],
              languageOptions: { parser: tseslint.parser },
              rules: { [RULE]: rules[RULE] },
            },
          ],
          'tests/gui/specs/example.spec.ts',
        )
        .map(({ ruleId }) => ruleId);
    expect(refused("import { expect, test } from '@playwright/test';")).toEqual([RULE]);
    expect(refused("import { expect, test, type Page } from '../test.ts';")).toEqual([]);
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

  /**
   * The source files of the bundle that are not linted. ESLint's ignores take a file from every
   * rule, so nothing but what is generated may be among them.
   */
  const NOT_LINTED = 'packages/app-api-client/src/generated/';
  /**
   * The source files that may switch the rule off by a comment, for a line that the rule refuses
   * and that touches no store (`eslint.config.mjs` says when); none so far.
   */
  const MAY_SWITCH_OFF = [];

  /**
   * The comments of a source text that switch the rule off, which the configuration does not
   * show, as ESLint reads them (`eslint-directives.mjs`): a disable comment that names the rule,
   * or names no rule and so means every rule, for a line, for the next line, or from there on; and
   * a comment that configures the rule.
   */
  function switchingOff(text, file) {
    return eslintDirectives(text, file).filter(
      ({ kind, rules }) => rules.includes(RULE) || (kind !== 'configure' && rules.length === 0),
    );
  }

  let linter;
  let config;
  /** Every source file of the bundle, by its path. */
  let sources;
  /** Those of them that ESLint ignores. */
  let ignored;
  /** The rule as configured for each source file of the bundle that is linted, by its path. */
  let configured;

  beforeAll(async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    sources = bundle().flatMap(sourcesOf);
    ignored = [];
    configured = new Map();
    for (const file of sources) {
      if (await eslint.isPathIgnored(join(REPO_ROOT, file))) {
        ignored.push(file);
      } else {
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

  it('leaves no source file of them out of the lint but the generated API client', () => {
    // An ignored folder of the web or of a package would take its files from the rule unseen.
    expect(ignored.filter((file) => !file.startsWith(NOT_LINTED))).toEqual([]);
    expect(sources).toHaveLength(configured.size + ignored.length);
  });

  // Its first file that holds a directive loads the TypeScript parser, which took seconds on a
  // loaded machine; the timeout guards only against a reading that never ends (issue #460).
  it('is switched off by no comment in any of them', { timeout: 30_000 }, () => {
    const switching = sources
      .filter((file) => !ignored.includes(file))
      .filter((file) => switchingOff(readFileSync(join(REPO_ROOT, file), 'utf8'), file).length > 0);
    expect(switching).toEqual(MAY_SWITCH_OFF);
  });

  it('knows the comments that switch the rule off from those that do not', () => {
    for (const code of [
      '/* eslint-disable no-restricted-syntax */',
      '/* eslint-disable */',
      '// eslint-disable-next-line no-restricted-syntax -- a call that names something else',
      '// eslint-disable-next-line',
      'const copy = window.localStorage.getItem(key); // eslint-disable-line no-restricted-syntax',
      'store(); // eslint-disable-line',
      '// eslint-disable-next-line react-hooks/exhaustive-deps, no-restricted-syntax',
      '/* eslint-disable\n  no-restricted-syntax */',
      '/* eslint no-restricted-syntax: "off" */',
      "/* eslint no-console: 'off', no-restricted-syntax: 0 */",
      // As ESLint reads the names: in quotes, and with an escape in a configuration.
      "/* eslint-disable 'no-restricted-syntax' */",
      '// eslint-disable-next-line "no-restricted-syntax" -- a reason',
      '/* eslint "no-restricted\\u002Dsyntax": "off" */',
    ]) {
      expect(switchingOff(code), code).not.toEqual([]);
    }
    for (const code of [
      '// eslint-disable-next-line react-hooks/exhaustive-deps',
      '// eslint-disable-next-line no-control-regex -- control characters are what it removes',
      '/* eslint-disable @typescript-eslint/no-dynamic-delete */',
      '/* eslint-enable */',
      "/* eslint no-console: 'off' */",
      '// The rule no-restricted-syntax refuses the stores (eslint.config.mjs).',
      "const text = '/* eslint-disable no-restricted-syntax */';",
      // A line comment is a directive for its line or the next alone: ESLint does not read these.
      '// eslint-disable no-restricted-syntax',
      // ESLint reads a directive's label as written, so a text without `eslint` is not parsed.
      '/* ESLint-disable no-restricted-syntax */',
    ]) {
      expect(switchingOff(code), code).toEqual([]);
    }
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
      "window.addEventListener('storage' as const, listener);",
      'window.onstorage = listener;',
      'onstorage = listener;',
      "window['onstorage'] = listener;",
      "window.dispatchEvent(new StorageEvent('storage', { key }));",
      'window.dispatchEvent(new StorageEvent(`storage`, { key }));',
    ]) {
      expect(refused(code), code).toBeGreaterThan(0);
    }
  });

  it('refuses the other stores of the browser', () => {
    for (const code of [
      "indexedDB.open('webarchi');",
      "window.indexedDB.open('webarchi');",
      'const store = window[`indexedDB`];',
      "void caches.open('webarchi');",
      'void caches.match(request);',
      "void self.caches.open('webarchi');",
      'const store = window.caches;',
      "const store = globalThis['caches'];",
      'const { caches } = window;',
      "function keep(w: Window) { return w.caches.open('webarchi'); }",
      "document.cookie = 'shell=classic';",
      'const { cookie } = document;',
      "const all = document['cookie'];",
      'const all = document[`cookie`];',
      "void cookieStore.set('shell', 'classic');",
      'void navigator.storage.getDirectory();',
      'void window.navigator.storage.persist();',
      'void navigator?.storage.estimate();',
      "void navigator['storage'].getDirectory();",
      'void navigator[`storage`].getDirectory();',
      "void window['navigator'].storage.getDirectory();",
      'const { storage } = navigator;',
      'const { storage: files } = window.navigator;',
      'const { navigator: { storage } } = window;',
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
      'const { storage } = layout;',
      'const cached = new Map<string, string>();',
      // What a module calls the caches it keeps in its own memory.
      'const caches = new Map<string, number>(); caches.set(key, 1); caches.delete(key);',
      'const size = layout.caches.size;',
      'interface Kept { readonly caches: readonly string[] }',
      "const text = t('session.cookie');",
      'const languages = navigator.languages;',
    ]) {
      expect(refused(code), code).toBe(0);
    }
  });

  it('refuses by the name alone, also where no store is touched', () => {
    // The price of reading names; `eslint.config.mjs` says what to do with such a line.
    for (const code of [
      'const header = request.headers.cookie;',
      "const headers = { cookie: 'a=b' };",
      "type Kept = 'localStorage' | 'memory';",
      "const title = t('storage');",
      "emitter.on('storage', listener);",
    ]) {
      expect(refused(code), code).toBeGreaterThan(0);
    }
  });

  it('passes what a rule of syntax cannot tell, as `docs/testing.md` says', () => {
    for (const code of [
      // The event's type in a variable, or not as the first argument.
      "const type = 'storage'; window.addEventListener(type, listener);",
      "addEventListener.call(window, 'storage', listener);",
      // A store under another name, or under a name that is computed.
      "const store = caches; void store.open('webarchi');",
      "const name = 'local' + 'Storage'; const store = window[name];",
      'const { storage } = browser;',
      'void (navigator as Navigator).storage.getDirectory();',
    ]) {
      expect(refused(code), code).toBe(0);
    }
  });
});

describe('the rule that code outside a package reaches it through its entries (#332)', () => {
  /** Files laid out as in the repository, each importing the files it names. */
  const files = {
    'packages/core/package.json': null,
    'packages/core/src/index.ts': ['./model.ts'],
    'packages/core/src/model.ts': [],
    'packages/core/src/namespaces.ts': [],
    'packages/core/testing/index.ts': ['../src/model.ts'],
    'packages/core/test/model.test.ts': ['../src/model.ts', '../testing/index.ts'],
    'packages/editing/src/index.ts': ['../../core/src/index.ts'],
    'packages/editing/src/stack.ts': ['../../core/src/model.ts'],
    'packages/editing/test/stack.test.ts': ['../src/stack.ts', '../../core/testing/index.ts'],
    'packages/oidc-mock/src/index.ts': [],
    'apps/app-api/src/app.ts': ['../../../packages/core/src/index.ts'],
    'apps/app-api/src/sso.ts': ['../../../packages/oidc-mock/src/index.ts'],
    'apps/app-api/test/sso.test.ts': ['../../../packages/oidc-mock/src/index.ts'],
    'apps/web/src/api.ts': ['../../../packages/editing/src/stack.ts'],
    'apps/web/test/api.test.ts': ['../../../packages/core/src/model.ts'],
    // A generator of core's modules reads its namespaces, and nothing else of core's own.
    'scripts/lib/metamodel-turtle.mjs': [
      '../../packages/core/src/namespaces.ts',
      '../../packages/core/src/model.ts',
    ],
    'scripts/lib/other.mjs': ['../../packages/core/src/namespaces.ts'],
    'scripts/lib/archi-hints.test.mjs': [
      '../../packages/core/src/generated/metamodel.ts',
      '../../packages/core/src/model.ts',
    ],
    'packages/core/src/generated/metamodel.ts': [],
    'tests/integration/smoke.mjs': [
      '../../packages/core/src/index.ts',
      '../../packages/core/testing/index.ts',
      '../../packages/core/src/model.ts',
      '../../packages/oidc-mock/src/index.ts',
    ],
  };
  let dir;
  let violations;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-depcruise-entries-'));
    for (const [path, imports] of Object.entries(files)) {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(
        join(dir, path),
        imports === null
          ? '{}\n'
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
      { extensions: ['.ts', '.tsx', '.mjs', '.json'] },
    );
    violations = result.output.summary.violations
      .filter(
        (violation) =>
          ['packages-through-entries', 'oidc-mock-tests-only'].includes(violation.rule.name) &&
          violation.rule.severity === 'error',
      )
      .map((violation) => `${violation.rule.name}: ${violation.from} -> ${violation.to}`)
      .sort();
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses an import of another package's own files, from anywhere but the listed ones", () => {
    expect(violations).toEqual([
      'oidc-mock-tests-only: apps/app-api/src/sso.ts -> packages/oidc-mock/src/index.ts',
      'oidc-mock-tests-only: tests/integration/smoke.mjs -> packages/oidc-mock/src/index.ts',
      'packages-through-entries: apps/web/src/api.ts -> packages/editing/src/stack.ts',
      'packages-through-entries: apps/web/test/api.test.ts -> packages/core/src/model.ts',
      'packages-through-entries: packages/editing/src/stack.ts -> packages/core/src/model.ts',
      'packages-through-entries: scripts/lib/archi-hints.test.mjs -> packages/core/src/model.ts',
      'packages-through-entries: scripts/lib/metamodel-turtle.mjs -> packages/core/src/model.ts',
      'packages-through-entries: scripts/lib/other.mjs -> packages/core/src/namespaces.ts',
      'packages-through-entries: tests/integration/smoke.mjs -> packages/core/src/model.ts',
    ]);
  });

  it('reads the entries of the packages only, not of a folder that another branch left', () => {
    const root = mkdtempSync(join(tmpdir(), 'webarchi-depcruise-packages-'));
    try {
      mkdirSync(join(root, 'packages/core'), { recursive: true });
      writeFileSync(
        join(root, 'packages/core/package.json'),
        JSON.stringify({ exports: { '.': './src/index.ts', './testing': './testing/index.ts' } }),
      );
      mkdirSync(join(root, 'packages/old-package/node_modules'), { recursive: true });
      writeFileSync(join(root, 'packages/README.md'), '# Packages\n');
      expect(depcruiseConfig.packageEntries(root)).toEqual([
        '^packages/core/src/index\\.ts$',
        '^packages/core/testing/index\\.ts$',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lists imports that the repository still has, so that the list only shrinks', async () => {
    const listed = depcruiseConfig.THROUGH_ENTRIES_LISTED;
    expect(listed.length).toBe(3);
    const result = await cruise(
      [...new Set(listed.map(([from]) => from))],
      {
        baseDir: REPO_ROOT,
        maxDepth: 1,
        tsPreCompilationDeps: true,
        doNotFollow: { path: 'node_modules' },
      },
      { extensions: ['.ts', '.tsx', '.mjs'] },
    );
    for (const [from, to] of listed) {
      const module = result.output.modules.find((found) => found.source === from);
      expect(
        module?.dependencies.map((dependency) => dependency.resolved),
        `${from} -> ${to}`,
      ).toContain(to);
    }
  });
});
