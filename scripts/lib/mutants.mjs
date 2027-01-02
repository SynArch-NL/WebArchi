// The one-line changes that the tests must notice (issue #325): the list of the quality review of
// 2026-12 as data, and the rules to apply one. `scripts/mutants.mjs` (`pnpm mutants`) makes each
// change in a disposable copy of the tree, runs the tests named with it there, and reports whether
// they failed (killed) or passed (survived). Node built-ins only.
//
// A mutant names:
// - `id`: a short name, to run it alone (`pnpm mutants <id>`);
// - `rule`: the rule that the change breaks, as the report prints it;
// - `file`: the source file, relative to the repository;
// - `find` and `replace`: the text to find in the file and what takes its place. The text is found
//   exactly once, or exactly `of` times with `occurrence` (counted from 1) naming the one to
//   replace; anything else is an error, so that a list that no longer fits the code is noticed
//   (`scripts/lib/mutants.test.mjs` holds every mutant of the list to this, in `pnpm check`);
// - `tests`: the test files that must fail under the change;
// - `packages`: the test folders of the packages that use the rule, which `--packages` runs in
//   place of `tests`, to find out whether anything else notices.

/**
 * @typedef {object} Mutant
 * @property {string} id
 * @property {string} rule
 * @property {string} file
 * @property {string} find
 * @property {string} replace
 * @property {number} [of]
 * @property {number} [occurrence]
 * @property {string[]} tests
 * @property {string[]} packages
 */

/**
 * How one run of the tests under a mutant ended (see `judged`).
 * @typedef {object} TestRun
 * @property {boolean | undefined} [interrupted]
 * @property {string | undefined} [startError]
 * @property {boolean | undefined} [timedOut]
 * @property {string | null | undefined} [signal]
 * @property {number | null | undefined} [status]
 * @property {number | undefined} [tests]
 * @property {string[] | undefined} [failed]
 */

/** @typedef {'killed' | 'survived' | 'error' | 'interrupted'} Verdict */

const OPERATIONS = 'apps/app-api/src/models/operations.ts';
/**
 * What the parts of the editor share: the places in lists, the context, the edit of one object, and
 * the stored images.
 */
const LIST_PLACES = 'apps/app-api/src/models/editor/list-places.ts';
const EDITOR_CONTEXT = 'apps/app-api/src/models/editor/context.ts';
const OBJECT_EDIT = 'apps/app-api/src/models/editor/object-edit.ts';
const STORED_IMAGES = 'apps/app-api/src/models/editor/stored-images.ts';
/** The parts of the editor. */
const FORMAT_PART = 'apps/app-api/src/models/editor/parts/format.ts';
const IMAGES_PART = 'apps/app-api/src/models/editor/parts/images.ts';
const PROFILES_PART = 'apps/app-api/src/models/editor/parts/profiles.ts';
const PROPERTIES_PART = 'apps/app-api/src/models/editor/parts/properties.ts';
/** The context of a part over the storage, where the builders of a compound have its overlay. */
const STORAGE_CONTEXT =
  'editorContext(healthyData, { baseIri: options.baseIri, actor: actorNow, ' +
  'rules: options.rules, viewpoints: options.viewpoints })';
const READER = 'apps/app-api/src/models/reader.ts';
const MODEL_QUERIES = 'apps/app-api/src/models/model-queries.ts';
const FROM_TRIPLES = 'packages/model-rdf/src/from-triples.ts';
/** The tests of the queries that answer objects of their own model only (#315). */
const TWO_MODELS_TESTS = 'apps/app-api/test/two-models.test.ts';
/** The tests of the edits of images, of specializations, and of several property lists (#315). */
const SEVERAL_EDITS_TESTS = 'apps/app-api/test/image-profile-property-edits.test.ts';
/** The round trip, which holds the last change after an operation of every type (#315). */
const ROUND_TRIP_TESTS = 'apps/app-api/test/round-trip.test.ts';
/** The tests of the order of what HealthyData reads (#324). */
const READ_ORDER_TESTS = 'apps/app-api/test/read-order.test.ts';
const APP_API_TESTS = ['apps/app-api/test'];
const EXCHANGE_IMPORT = 'packages/exchange/src/exchange/import.ts';
const EXCHANGE_TESTS = ['packages/exchange/test'];
const DIAGRAM = 'packages/diagram/src/dom.ts';
const VIEWPORT_PRESENTER = 'packages/diagram/src/viewportPresenter.ts';
const WHEEL = 'packages/diagram/src/wheel.ts';
/** When the main button moves the view (#686). */
const MOUSE_MOVES =
  'spaceDown || (viewer() && targetAt({ x: event.clientX, y: event.clientY }) === undefined)';
/** The tests of which part of the view the screen shows (#317). */
const VIEWPORT_TESTS = 'packages/diagram/test/viewport-presenter.test.ts';
/** The tests of what keeps its size on the screen at every scale of the view (#317). */
const SCALE_TESTS = 'packages/diagram/test/scale.test.ts';
/** The tests of the rules that hold for every gesture of the diagram engine (#317). */
const ONE_GESTURE_TESTS = 'packages/diagram/test/one-gesture.test.ts';
const DIAGRAM_TESTS = ['packages/diagram/test'];
const COMMAND_STACK = 'packages/editing/src/command-stack.ts';
const EDITING_TESTS = ['packages/editing/test'];
/** Everything that reads the table of what an edit can have changed: the package, the app-api, the web. */
const READS_OF_TESTS = [
  'packages/editing/test',
  'apps/app-api/test/reads-of.test.ts',
  'apps/web/test',
];

/**
 * The list. Keep the rule of each mutant in the words of the issue that asked for its test.
 * @type {Mutant[]}
 */
export const MUTANTS = [
  // The installer's verdict.
  {
    id: 'installer-current-either',
    rule: 'An installation is current only when nothing is missing and nothing is stale',
    file: 'packages/semantic-install/src/install.ts',
    find: 'part.missing.length === 0 && part.stale.length === 0',
    replace: 'part.missing.length === 0 || part.stale.length === 0',
    tests: ['packages/semantic-install/test/is-current.test.ts'],
    packages: ['packages/semantic-install/test'],
  },
  {
    id: 'installer-current-some-part',
    rule: 'An installation is current only when every part of the profile is',
    file: 'packages/semantic-install/src/install.ts',
    find: 'return partsOf(state).every(',
    replace: 'return partsOf(state).some(',
    tests: ['packages/semantic-install/test/is-current.test.ts'],
    packages: ['packages/semantic-install/test'],
  },

  // What an edit makes the screen read again.
  {
    id: 'reads-of-reconnect-own-view',
    rule: 'A reconnected connection is read again in every view, not only the one it was made in',
    file: 'packages/editing/src/reads-of.ts',
    find: "  reconnect: 'everything but images',",
    replace: '  reconnect: OWN_VIEW,',
    tests: ['packages/editing/test/reads-of-table.test.ts'],
    packages: READS_OF_TESTS,
  },
  {
    id: 'reads-of-rename-own-view',
    rule: 'A rename is read again everywhere but in the images',
    file: 'packages/editing/src/reads-of.ts',
    find: "  rename: 'everything but images',",
    replace: '  rename: OWN_VIEW,',
    tests: ['packages/editing/test/reads-of-table.test.ts'],
    packages: READS_OF_TESTS,
  },
  {
    id: 'reads-of-delete-image-no-images',
    rule: 'A deleted image is read again in the images too',
    file: 'packages/editing/src/reads-of.ts',
    find: "  deleteImage: 'everything',",
    replace: "  deleteImage: 'everything but images',",
    tests: ['packages/editing/test/reads-of-table.test.ts'],
    packages: READS_OF_TESTS,
  },
  {
    id: 'reads-of-reorder-confirms-gesture',
    rule: 'A change of the order of components confirms no gesture, so its read does not wait',
    file: 'packages/editing/src/reads-of.ts',
    find: '  reorderComponents: OWN_VIEW,',
    replace: '  reorderComponents: GESTURE,',
    tests: ['packages/editing/test/reads-of-table.test.ts'],
    packages: READS_OF_TESTS,
  },

  // Positions: a new place is the highest place plus one, not the number of places taken.
  {
    id: 'position-create-count',
    rule: 'A created object takes the place after the highest one of its folder',
    file: OPERATIONS,
    find: 'position: positions.length === 0 ? 0 : Math.max(...positions) + 1,',
    replace: 'position: positions.length,',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-profile-count',
    rule: 'A created specialization takes the place after the highest one of the model',
    file: PROFILES_PART,
    find: 'operation.position ?? Math.max(-1, ...others.map((profile) => profile.position)) + 1;',
    replace: 'operation.position ?? others.length;',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-list-end-count',
    rule:
      'An object placed at the end of a list goes after the highest place there: a restored ' +
      'object or connection whose place is taken, a duplicate, a move, a reparent, and a ' +
      'connection that takes new ends (ListPlaces, issues #359 and #426)',
    file: LIST_PLACES,
    find: 'return (heap[0] ?? -1) + 1;',
    replace: 'return used.size;',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-list-end-after-release',
    rule:
      'An object placed at the end of a list after a release of its highest place goes after the ' +
      'highest place that remains: a reparent within its own container (ListPlaces, issue #426)',
    file: LIST_PLACES,
    find: 'while (heap.length > 0 && !used.has(heap[0] ?? 0)) {',
    replace: 'while (heap.length > 0 && heap.length < 0) {',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-move-count',
    rule: 'A moved object takes the place after the highest one of its new folder',
    file: OPERATIONS,
    find: 'await takenPositions([...destinations.values()].map((folder) => folder.subject)),',
    replace: 'new Map<string, Set<number>>(),',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-reparent-count',
    rule: 'A diagram object moved into a container takes the place after the highest one there',
    file: OPERATIONS,
    find: 'const places = new ListPlaces(taken);',
    occurrence: 2,
    of: 2,
    replace: 'const places = new ListPlaces();',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-connection-ends-count',
    rule: 'A connection that takes new ends goes after the highest place among those of its ends',
    file: OPERATIONS,
    find: 'const inSources = new ListPlaces(takenInSources);',
    replace: 'const inSources = new ListPlaces();',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-connection-target-count',
    rule: 'A connection that takes a new target goes after the highest place among those that end there',
    file: OPERATIONS,
    find: 'const atTargets = new ListPlaces(takenAtTargets);',
    replace: 'const atTargets = new ListPlaces();',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-paste-profile-count',
    rule: 'A specialization that a paste brings takes the place after the highest one of the model',
    file: OPERATIONS,
    find: '          Math.max(\n            -1,\n            ...profiles.map((graph) => Number(valueOf(graph.triples, RDF_TERMS.position) ?? -1)),\n          ) + 1;',
    replace: '          profiles.length;',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },

  // Positions: a given place is taken only when it is free.
  {
    id: 'position-move-taken-place',
    rule: 'A moved object takes a given place only when it is free in its new folder',
    file: OPERATIONS,
    find: 'const position = places.claim(\n          `${destination.subject} ${listOf(object.eClass)}`,\n          move.position,\n        );',
    replace:
      'const position =\n          move.position ?? places.claim(`${destination.subject} ${listOf(object.eClass)}`);',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'position-reparent-taken-place',
    rule: 'A diagram object moved into a container takes a given place only when it is free there',
    file: OPERATIONS,
    find: 'const position = places.claim(key, move.position);',
    replace: 'const position = move.position ?? places.claim(key);',
    tests: ['apps/app-api/test/positions-after-gap.test.ts'],
    packages: APP_API_TESTS,
  },

  // A moved relationship is judged without itself at its old ends.
  {
    id: 'moved-relationship-at-old-ends',
    rule: 'The relationship rules judge a relationship that moves without it at its old ends',
    file: OPERATIONS,
    find: 'createRelationshipGraph(refs.filter((ref) => ref.id !== moving))',
    replace: 'createRelationshipGraph(refs)',
    tests: ['apps/app-api/test/moved-relationship.test.ts'],
    packages: APP_API_TESTS,
  },

  // An inverse puts back what was stored, also in a model that already breaks a rule (#386).
  {
    id: 'restore-connection-ends-asks-rules',
    rule:
      'The restore form of setConnectionEnds, which every inverse of it is, puts stored ends ' +
      'back without asking the relationship rules',
    file: OPERATIONS,
    find: 'if (restore) {\n        // Ends that were stored',
    replace: 'if (false) {\n        // Ends that were stored',
    tests: [
      'apps/app-api/test/inverse-restore.test.ts',
      'apps/app-api/test/operations-undo.property.test.ts',
    ],
    packages: APP_API_TESTS,
  },

  // Deletion impact.
  {
    id: 'impact-components-of-deleted-views',
    rule: 'The impact of a delete lists no component of a view that is deleted itself',
    file: 'apps/app-api/src/models/deletion.ts',
    find: "mapping.iriKind === 'component' && !inDeletedView(subject)",
    replace: "mapping.iriKind === 'component'",
    tests: ['apps/app-api/test/deletion-impact.test.ts'],
    packages: APP_API_TESTS,
  },

  // The order of the tree.
  {
    id: 'tree-order-tie-by-id-reversed',
    rule: 'Nodes that the order of the tree finds equal are ordered by their ID, ascending',
    file: 'apps/app-api/src/models/reader.ts',
    find: '(nodeA.node.id < nodeB.node.id ? -1 : nodeA.node.id > nodeB.node.id ? 1 : 0)',
    replace: '(nodeA.node.id < nodeB.node.id ? 1 : nodeA.node.id > nodeB.node.id ? -1 : 0)',
    tests: ['apps/app-api/test/tree-order-tie.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'tree-order-id-first',
    rule: 'The nodes of a folder are ordered by label and place before their ID',
    file: 'apps/app-api/src/models/reader.ts',
    find: 'compareTreeNodes(nodeA.key, nodeB.key) ||',
    replace: '0 ||',
    tests: ['apps/app-api/test/tree-order-tie.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'tree-order-place-before-label',
    rule: 'The nodes of a folder are ordered by label before their place',
    file: 'packages/core/src/tree.ts',
    find: 'return byLabel !== 0 ? byLabel : a.position - b.position;',
    replace: 'return a.position !== b.position ? a.position - b.position : byLabel;',
    tests: ['apps/app-api/test/tree-order-tie.test.ts'],
    packages: ['packages/core/test', 'apps/app-api/test'],
  },

  // Exchange and CSV.
  {
    id: 'exchange-nested-connection-twice',
    rule: 'A relationship to a nested element that the view draws gets no second connection',
    file: EXCHANGE_IMPORT,
    find: 'relationship.target === childElement && !hasConnection(parent, child, relationship)',
    replace: 'relationship.target === childElement',
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-nested-connection-twice-reverse',
    rule: 'A relationship from a nested element that the view draws gets no second connection',
    file: EXCHANGE_IMPORT,
    find: 'relationship.target === parentElement &&\n            !hasConnection(child, parent, relationship)',
    replace: 'relationship.target === parentElement',
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-property-key-defined-twice',
    rule: 'A property key that the model uses twice has one definition in the exchange file',
    file: 'packages/exchange/src/exchange/export.ts',
    find: 'if (!keys.has(object.key)) {',
    replace: 'if (object.key !== undefined) {',
    tests: ['packages/exchange/test/export-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'csv-property-key-added-twice',
    rule: 'A CSV property whose key the object has sets its value and adds no second one',
    file: 'packages/exchange/src/csv/import.ts',
    find: 'if (existing !== undefined) {',
    replace: 'if (existing !== undefined && existing.key !== key) {',
    tests: ['packages/exchange/test/csv-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'csv-element-name-not-normalised',
    rule: 'The name of an element from a CSV file has its line breaks and tabs as spaces',
    file: 'packages/exchange/src/csv/import.ts',
    find: 'element.name = normaliseCsvText(value(record, 2));',
    replace: 'element.name = value(record, 2);',
    tests: ['packages/exchange/test/csv-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'csv-relationship-name-not-normalised',
    rule: 'The name of a relationship from a CSV file has its line breaks and tabs as spaces',
    file: 'packages/exchange/src/csv/import.ts',
    find: 'relationship.name = normaliseCsvText(value(record, 2));',
    replace: 'relationship.name = value(record, 2);',
    tests: ['packages/exchange/test/csv-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-element-name-not-normalised',
    rule: 'The name of an element from an exchange file is normalised',
    file: EXCHANGE_IMPORT,
    find: "const name = this.#text(child, 'name', true);",
    occurrence: 1,
    of: 2,
    replace: "const name = this.#text(child, 'name', false);",
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-relationship-name-not-normalised',
    rule: 'The name of a relationship from an exchange file is normalised',
    file: EXCHANGE_IMPORT,
    find: "const name = this.#text(child, 'name', true);",
    occurrence: 2,
    of: 2,
    replace: "const name = this.#text(child, 'name', false);",
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-model-name-not-normalised',
    rule: 'The name of the model from an exchange file is normalised',
    file: EXCHANGE_IMPORT,
    find: "const name = this.#text(root, 'name', true);",
    replace: "const name = this.#text(root, 'name', false);",
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-view-name-not-normalised',
    rule: 'The name of a view from an exchange file is normalised',
    file: EXCHANGE_IMPORT,
    find: "const name = this.#text(viewElement, 'name', true);",
    replace: "const name = this.#text(viewElement, 'name', false);",
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-line-width-lower-bound',
    rule: 'A line width below zero in an exchange file becomes 1',
    file: EXCHANGE_IMPORT,
    find: 'if (width < 0) {',
    replace: 'if (width < -1) {',
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-line-width-zero-kept',
    rule: 'A line width of zero in an exchange file stays zero',
    file: EXCHANGE_IMPORT,
    find: 'if (width < 0) {',
    replace: 'if (width <= 0) {',
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-line-width-upper-bound',
    rule: 'A line width above 3 in an exchange file becomes 3',
    file: EXCHANGE_IMPORT,
    find: 'if (width > 3) {',
    replace: 'if (width > 4) {',
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },
  {
    id: 'exchange-line-width-upper-value',
    rule: 'A line width above 3 in an exchange file becomes 3, not more',
    file: EXCHANGE_IMPORT,
    find: '        width = 3;',
    replace: '        width = 4;',
    tests: ['packages/exchange/test/import-rules.test.ts'],
    packages: EXCHANGE_TESTS,
  },

  // The command stack's hooks, and the arguments handed to its executor.
  {
    id: 'command-stack-hooks-swapped',
    rule: 'An undo calls the hook of the undo, a redo that of the redo',
    file: COMMAND_STACK,
    find: "step === 'undo' ? entry.hooks?.undone : entry.hooks?.redone",
    replace: "step === 'undo' ? entry.hooks?.redone : entry.hooks?.undone",
    tests: ['packages/editing/test/command-stack-hooks.test.ts'],
    packages: EDITING_TESTS,
  },
  {
    id: 'command-stack-hooks-lost',
    rule: 'A command keeps its hooks through every undo and redo',
    file: COMMAND_STACK,
    find: '      hooks: entry.hooks,\n    });',
    replace: '      hooks: undefined,\n    });',
    tests: ['packages/editing/test/command-stack-hooks.test.ts'],
    packages: EDITING_TESTS,
  },
  {
    id: 'command-stack-hook-failure-thrown',
    rule: 'A hook that fails does not take back the undo or redo',
    file: COMMAND_STACK,
    find: '    } catch {\n      // What the screen does afterwards does not take back the step.\n    }',
    replace:
      '    } finally {\n      // What the screen does afterwards does not take back the step.\n    }',
    tests: ['packages/editing/test/command-stack-hooks.test.ts'],
    packages: EDITING_TESTS,
  },
  {
    id: 'command-stack-run-step',
    rule: 'The executor is told that a new edit is a run',
    file: COMMAND_STACK,
    find: "await this.execute(operation, 'run', group, edit);",
    replace: "await this.execute(operation, 'redo', group, edit);",
    tests: ['packages/editing/test/command-stack-hooks.test.ts'],
    packages: EDITING_TESTS,
  },
  {
    id: 'command-stack-run-group',
    rule: 'The executor is handed the group of a new edit',
    file: COMMAND_STACK,
    find: "await this.execute(operation, 'run', group, edit);",
    replace: "await this.execute(operation, 'run', undefined, edit);",
    tests: ['packages/editing/test/command-stack-hooks.test.ts'],
    packages: EDITING_TESTS,
  },
  {
    id: 'command-stack-history-step',
    rule: 'The executor is told whether a step of the history is an undo or a redo',
    file: COMMAND_STACK,
    find: 'await this.execute(entry.reverse, step, undefined, entry.edit);',
    replace: "await this.execute(entry.reverse, 'run', undefined, entry.edit);",
    tests: ['packages/editing/test/command-stack-hooks.test.ts'],
    packages: EDITING_TESTS,
  },
  {
    id: 'command-stack-history-operation',
    rule: 'A redo sends the inverse that the undo answered, an undo the one that the edit answered',
    file: COMMAND_STACK,
    find: '      reverse: result.inverse,\n      hooks: entry.hooks,',
    replace: '      reverse: entry.reverse,\n      hooks: entry.hooks,',
    tests: ['packages/editing/test/command-stack-hooks.test.ts'],
    packages: EDITING_TESTS,
  },

  // The undo of the view operations: an inverse that restores less than the operation changed.
  {
    id: 'undo-set-bounds-keeps-new-bounds',
    rule: 'The inverse of a move or resize of a diagram object sets its earlier bounds',
    file: OPERATIONS,
    find: "back.push({ target: change.target, expected: '', bounds: boundsOf(object) });",
    replace: "back.push({ target: change.target, expected: '', bounds: change.bounds });",
    tests: ['apps/app-api/test/operations-undo.property.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'undo-reorder-keeps-new-place',
    rule: 'The inverse of a change of the order of diagram objects sets their earlier places',
    file: OPERATIONS,
    find: "              expected: '',\n              position: currentPosition[index] ?? 0,\n            });\n          });\n          inverse = { type: 'reorderComponents', changes: back };",
    replace:
      "              expected: '',\n              position: change.position,\n            });\n          });\n          inverse = { type: 'reorderComponents', changes: back };",
    tests: ['apps/app-api/test/operations-undo.property.test.ts'],
    packages: APP_API_TESTS,
  },

  // A reference to a resource of another model.
  {
    id: 'reference-into-another-model',
    rule: 'A reference to a resource of another model is refused, as one to a missing resource is',
    file: 'packages/model-rdf/src/from-triples.ts',
    find: "object.termType === 'iri' && this.#belongsToModel(object.value)",
    replace: "object.termType === 'iri'",
    tests: ['packages/model-rdf/test/reference-outside-model.test.ts'],
    packages: ['packages/model-rdf/test', 'apps/app-api/test'],
  },

  // The order of what HealthyData reads, which its contract does not promise (#324): what has a
  // place is put in the order of its positions after the read.
  {
    id: 'read-order-label-expression',
    rule: 'The label expression of a folder is the first of its features by position',
    file: READER,
    find: '[...features].sort((a, b) => positionOf(a) - positionOf(b))',
    replace: '[...features]',
    tests: [READ_ORDER_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'read-order-object-properties',
    rule: 'The properties of a concept, view, or component are read in the order of their positions',
    file: READER,
    find: '.sort((a, b) => positionOf(a) - positionOf(b))',
    of: 3,
    occurrence: 2,
    replace: '.slice()',
    tests: [READ_ORDER_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'read-order-folder-properties',
    rule: 'The properties of a folder are read in the order of their positions',
    file: READER,
    find: '.sort((a, b) => a.position - b.position)',
    of: 2,
    occurrence: 1,
    replace: '.slice()',
    tests: [READ_ORDER_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'read-order-profiles',
    rule: 'The specializations of a model are read in the order of their positions',
    file: READER,
    find: '.sort((a, b) => positionOf(a) - positionOf(b))',
    of: 3,
    occurrence: 3,
    replace: '.slice()',
    tests: [READ_ORDER_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'read-order-search-properties',
    rule: 'The properties of a match of a search are in the order of their positions',
    file: READER,
    find: 'list.sort((a, b) => a.position - b.position);',
    replace: 'list.slice();',
    tests: [READ_ORDER_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'read-order-property-owners',
    rule: 'The properties that an edit of property keys reads are in the order of their positions',
    file: PROPERTIES_PART,
    find: '.sort((a, b) => a.position - b.position)',
    replace: '.slice()',
    tests: [READ_ORDER_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'read-order-members',
    rule: 'The members of a folder, view, or component are read in the order of their positions',
    file: FROM_TRIPLES,
    find: 'positioned.sort((a, b) => a.position - b.position);',
    replace: 'positioned.slice();',
    tests: [READ_ORDER_TESTS],
    packages: ['packages/model-rdf/test', 'apps/app-api/test'],
  },
  {
    id: 'read-order-connections',
    rule: 'The connections of a component are read in the order of their positions',
    file: FROM_TRIPLES,
    find: 'connections.sort((a, b) => a.position - b.position);',
    replace: 'connections.slice();',
    tests: [READ_ORDER_TESTS],
    packages: ['packages/model-rdf/test', 'apps/app-api/test'],
  },

  // A delete takes along the relationships that start or end at a deleted relationship (#324).
  {
    id: 'delete-relationships-at-relationships-source',
    rule: 'A delete takes along every relationship that starts at a deleted relationship',
    file: 'apps/app-api/src/models/deletion.ts',
    find: 'byObjects(PREDICATES.source, concepts),',
    replace: 'byObjects(PREDICATES.source, elements),',
    tests: ['apps/app-api/test/operations-shacl.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'delete-relationships-at-relationships-target',
    rule: 'A delete takes along every relationship that ends at a deleted relationship',
    file: 'apps/app-api/src/models/deletion.ts',
    find: 'byObjects(PREDICATES.target, concepts),',
    replace: 'byObjects(PREDICATES.target, elements),',
    tests: ['apps/app-api/test/operations-shacl.test.ts'],
    packages: APP_API_TESTS,
  },

  // The queries that the reader, the editor, and the deletion share, and what goes with them (#315).
  {
    id: 'queries-one-search',
    rule: 'A large set of objects is searched a chunk at a time, not in one search',
    file: MODEL_QUERIES,
    find: 'chunks.push(items.slice(start, start + CHUNK));',
    replace: 'chunks.push(items.slice(start)); break;',
    tests: ['apps/app-api/test/model-queries.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'queries-subject-twice',
    rule: 'A subject that the chunks of several of its objects find is answered once',
    file: MODEL_QUERIES,
    find: '[...new Map(found.flat().map((graph) => [graph.subject, graph])).values()]',
    replace: 'found.flat()',
    tests: ['apps/app-api/test/model-queries.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'one-state-failure-stands',
    rule: 'A read that failed on what it read, after a write came in between, is repeated',
    file: 'apps/app-api/src/models/one-state.ts',
    find: 'if (settled || attempt === READ_ATTEMPTS) {',
    replace: 'if (!result.ok || settled || attempt === READ_ATTEMPTS) {',
    tests: ['apps/app-api/test/one-state.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'storage-failure-takes-defects',
    rule: 'Only a failure of the storage is answered as one: a defect of the app-api stays a defect',
    file: 'apps/app-api/src/models/storage-failure.ts',
    find: 'if (error instanceof HealthyDataError) {',
    replace: 'if (error instanceof Error) {',
    tests: ['apps/app-api/test/storage-failure.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'one-state-storage-checked',
    rule: 'A failure of the storage ends a read at once, without the check of its state and without a repeat',
    file: 'apps/app-api/src/models/one-state.ts',
    find: 'if (error instanceof HealthyDataError) {',
    replace: 'if (error === undefined) {',
    tests: ['apps/app-api/test/one-state.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'one-state-order',
    rule: 'The state of a model does not depend on the order of its triples',
    file: 'apps/app-api/src/models/one-state.ts',
    find: '    .sort()\n',
    replace: '',
    tests: ['apps/app-api/test/one-state.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'storage-failure-no-cause',
    rule: "The error of a domain has the storage's failure as its cause, so that the log names the call and its read",
    file: 'apps/app-api/src/models/storage-failure.ts',
    find: '      cause: error,\n',
    replace: '      cause: undefined,\n',
    tests: ['apps/app-api/test/storage-failure.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'store-failure-no-cause',
    rule: "The error of the store has the storage's failure as its cause, so that the log names the call and its read",
    file: 'apps/app-api/src/models/model-store.ts',
    find: 'new ModelStoreError(code, error.message, [], { cause: error })',
    replace: 'new ModelStoreError(code, error.message)',
    tests: ['apps/app-api/test/one-state.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'unsettled-read-etag',
    rule: 'A read that writes interrupted at both attempts answers no ETag',
    file: READER,
    find: 'settled(settled ? stateOf(own) : undefined)',
    replace: 'settled(stateOf(own))',
    tests: ['apps/app-api/test/conditional-reads.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'own-model-images-used',
    rule: 'A query of a model answers objects of that model only: the images in use, of the list of the images',
    file: READER,
    find: '[inModel(model), ofClasses(IMAGE_USER_CLASSES)],',
    replace: '[ofClasses(IMAGE_USER_CLASSES)],',
    tests: [TWO_MODELS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'own-model-image-users',
    rule: 'A query of a model answers objects of that model only: those that show an image to delete',
    file: IMAGES_PART,
    find: '      inModel(model),\n      { predicate: RDF_TERMS.imagePath, objects: [textObject(operation.path)] },\n      ofClasses(IMAGE_USER_CLASSES),',
    replace:
      '      { predicate: RDF_TERMS.imagePath, objects: [textObject(operation.path)] },\n      ofClasses(IMAGE_USER_CLASSES),',
    tests: [TWO_MODELS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'own-model-svg-source',
    rule: 'A query of a model answers objects of that model only: the images with the source of a new SVG',
    file: STORED_IMAGES,
    find: '          inModel(model),\n          { predicate: RDF_TERMS.imageSvg',
    replace: '          { predicate: RDF_TERMS.imageSvg',
    tests: [TWO_MODELS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'own-model-image-bytes',
    rule: 'A query of a model answers objects of that model only: the images with the bytes of a new one',
    file: STORED_IMAGES,
    find: '      inModel(model),\n      {\n        predicate: RDF_TERMS.imageData,',
    replace: '      {\n        predicate: RDF_TERMS.imageData,',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'own-model-property-keys',
    rule: 'A query of a model answers objects of that model only: the properties with a key to rename or delete',
    file: PROPERTIES_PART,
    find: 'const properties = [inModel(model), ofClasses([RDF_CLASSES.Property.iri])];',
    replace: 'const properties = [ofClasses([RDF_CLASSES.Property.iri])];',
    tests: [TWO_MODELS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'own-model-profiles',
    rule: 'A query of a model answers objects of that model only: the specializations that a new one must differ from',
    file: PROFILES_PART,
    find: 'return client.subjectGraphsMatching([inModel(model), ofClasses([RDF_CLASSES.Profile.iri])]);',
    replace: 'return client.subjectGraphsMatching([ofClasses([RDF_CLASSES.Profile.iri])]);',
    tests: [TWO_MODELS_TESTS],
    packages: APP_API_TESTS,
  },
  // What every part of the editor goes through (#315).
  {
    id: 'editor-gone-model',
    rule:
      'An operation on a model that is not stored answers that there is no such model, unless it ' +
      'looks for a folder, a view, or an element of it first',
    file: EDITOR_CONTEXT,
    find: 'if (!isModel(own)) {',
    replace: 'if (false) {',
    tests: ['apps/app-api/test/model-gone.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'editor-last-change-kept',
    rule: 'An edit replaces the whole last change of the model: its time, its actor, and its operation',
    file: EDITOR_CONTEXT,
    find: '(LAST_CHANGE as readonly string[]).includes(triple.predicate),',
    replace: 'triple.predicate === RDF_TERMS.lastChangedAt,',
    tests: ['apps/app-api/test/editor-context.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'editor-version-with-metadata',
    rule: 'The version of an edited model holds its metadata, as the version that a client reads does',
    file: EDITOR_CONTEXT,
    find: 'queries.ownedBy([subject, metadataIri(subject)]),',
    replace: 'queries.ownedBy([subject]),',
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-connection-target-place',
    rule: 'An edited connection keeps its place among the connections that end at its target',
    file: OBJECT_EDIT,
    find: "targetPosition === undefined || target.kind === 'model'",
    replace: 'true',
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-inverse-stored-odd-value',
    rule: 'The inverse of a format gives the default for a stored value that the format does not take',
    file: FORMAT_PART,
    find: 'formatValueProblem(kind, name, value) === undefined\n',
    replace: 'true\n',
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'editor-attributes-read-storage',
    rule: 'An edit of an attribute in a compound meets what the edits before it left',
    file: OPERATIONS,
    find: 'attributeEdits(context)',
    replace: `attributeEdits(${STORAGE_CONTEXT})`,
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'editor-properties-read-storage',
    rule: 'An edit of the properties in a compound meets what the edits before it left',
    file: OPERATIONS,
    find: 'propertyEdits(context)',
    replace: `propertyEdits(${STORAGE_CONTEXT})`,
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-label-other-features',
    rule: 'A label expression keeps the other features of its object, such as a gradient',
    file: FORMAT_PART,
    find: 'putFeature(features,',
    replace: 'putFeature([],',
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-appearance-other-features',
    rule: 'The appearance defaults keep the other features of the model',
    file: FORMAT_PART,
    find: 'withAppearanceDefaults(features,',
    replace: 'withAppearanceDefaults([],',
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-arm-other-features',
    rule: 'The settings of the relationship manager keep the other features of the model',
    file: 'apps/app-api/src/models/editor/parts/attributes.ts',
    find: 'withArmSettings(features,',
    replace: 'withArmSettings([],',
    tests: ['apps/app-api/test/one-object-edits.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'version-follows-feature-order',
    rule: 'The version of an object does not depend on the order of its features',
    file: 'apps/app-api/src/models/versions.ts',
    find: 'withFeaturesByName(triples).map(versionKey)',
    replace: '[...triples].map(versionKey)',
    tests: ['apps/app-api/test/undo-versions.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'editor-images-read-storage',
    rule: 'An edit of an image in a compound meets what the edits before it left',
    file: OPERATIONS,
    find: 'imageEdits(context)',
    replace: `imageEdits(${STORAGE_CONTEXT})`,
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'editor-profiles-read-storage',
    rule: 'An edit of a specialization in a compound meets what the edits before it left',
    file: OPERATIONS,
    find: 'profileEdits(context)',
    replace: `profileEdits(${STORAGE_CONTEXT})`,
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-image-svg-inverse',
    rule: 'The delete of an SVG image can be undone: its bytes are read from its source',
    file: STORED_IMAGES,
    find: 'return source === undefined ? undefined : svgBytes(source);',
    replace: 'return undefined;',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-image-first-path',
    rule: 'Of several stored images with the same bytes, a new one takes the first path',
    file: STORED_IMAGES,
    find: '    .sort();',
    replace: '    .sort()\n    .reverse();',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-property-lists-metadata',
    rule: 'The version of a model whose property keys change holds its metadata',
    file: PROPERTIES_PART,
    find: 'subject === model ? [subject, metadataIri(model)] : [subject],',
    replace: '[subject],',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-property-keys-unchanged',
    rule: 'A change of property keys leaves out an object whose properties stay as they are',
    file: PROPERTIES_PART,
    find: 'if (items === undefined) {\n      continue;',
    replace: "if (items === undefined) {\n      throw new Error('unchanged');",
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-property-keys-reads',
    rule: 'A change of the empty key reads no objects but those with a changed key',
    file: PROPERTIES_PART,
    find: 'container === metadata || !keys.includes(key)',
    replace: 'container === metadata',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-property-lists-twice',
    rule: 'An operation with two lists of properties for one object is refused',
    file: PROPERTIES_PART,
    find: 'if (new Set(subjects).size !== subjects.length) {',
    replace: 'if (false) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-property-lists-unchanged',
    rule: 'Property lists that are set as they are stored change nothing',
    file: PROPERTIES_PART,
    find: 'if (deleteIds.length === 0 && insert.length === 0) {',
    replace: 'if (false) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-conflicts',
    rule: 'A specialization that is given to concepts which have changed is refused with each of them',
    file: PROFILES_PART,
    find: 'expected: wanted, version });\n      continue;',
    replace: 'expected: wanted, version });\n      break;',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-kept-name',
    rule: 'A specialization keeps a name that another one has when its name and type stay',
    file: PROFILES_PART,
    find: 'if (!restore && (next.name !== current.name || next.conceptType !== current.conceptType)) {',
    replace: 'if (!restore) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-kept-image',
    rule: 'A specialization keeps an image that the model lacks when its image stays',
    file: PROFILES_PART,
    find: 'if (next.imagePath !== current.imagePath) {',
    replace: 'if (next.imagePath !== undefined) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-restored-type',
    rule: 'The undo of a delete gives a specialization back to a concept of another type',
    file: PROFILES_PART,
    find: 'if (!restore && className !== operation.conceptType) {',
    replace: 'if (className !== operation.conceptType) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-undo-id',
    rule: 'The undo of a delete stores no second object under an ID that is taken',
    file: PROFILES_PART,
    find: 'if (taken.size > 0) {',
    replace: 'if (taken.size > 0 && !restore) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-undo-place',
    rule: 'The undo of a delete stores no second specialization at a place',
    file: PROFILES_PART,
    find: 'operation.position !== undefined &&',
    replace: 'operation.position !== undefined &&\n    !restore &&',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-undo-type',
    rule: 'The undo of another concept type is refused while concepts have the specialization',
    file: PROFILES_PART,
    find: 'if (users.length > 0) {',
    replace: 'if (users.length > 0 && !restore) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-same-type',
    rule: 'A specialization that concepts have may be given the concept type that it has',
    file: PROFILES_PART,
    find: 'if (next.conceptType !== current.conceptType) {',
    replace: 'if (operation.conceptType !== undefined) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-property-keys-same',
    rule: 'A change of property keys that changes none reads nothing but the model',
    file: PROPERTIES_PART,
    find: 'if (!changesPropertyKeys(change)) {',
    replace:
      'await client.subjectGraphsMatching([inModel(model)]);\n  if (!changesPropertyKeys(change)) {',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-image-actor',
    rule: 'The last change of a model names the signed-in user: after a new image',
    file: IMAGES_PART,
    find: 'by: context.actor(), at,',
    replace: 'by: context.baseIri, at,',
    of: 2,
    occurrence: 1,
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-profile-time',
    rule: 'The last change of a model has the time of the request: after a new specialization',
    file: PROFILES_PART,
    find: 'by: context.actor(), at,',
    replace: 'by: context.actor(), at: new Date(0).toISOString(),',
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-property-lists-actor',
    rule: 'The last change of a model names the signed-in user: after a change of several property lists',
    file: PROPERTIES_PART,
    find: 'by: context.actor(), at,',
    replace: 'by: context.baseIri, at,',
    of: 2,
    occurrence: 2,
    tests: [SEVERAL_EDITS_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'edit-object-actor',
    rule: 'The last change of a model names the signed-in user: after an edit of one object',
    file: OBJECT_EDIT,
    find: 'by: context.actor(),',
    replace: 'by: context.baseIri,',
    tests: [ROUND_TRIP_TESTS],
    packages: APP_API_TESTS,
  },
  {
    id: 'template-violations',
    rule: 'A template that the shapes refuse answers the violations',
    file: 'apps/app-api/src/models/templates.ts',
    find: 'new TemplateError(code, message, { violations, cause })',
    replace: 'new TemplateError(code, message, { cause })',
    tests: ['apps/app-api/test/failure-answers.test.ts'],
    packages: APP_API_TESTS,
  },
  {
    id: 'template-model-check-message',
    rule: 'A template file whose model Archi would not save is refused in the words for a template',
    file: 'apps/app-api/src/models/uploads.ts',
    find: 'refuseProblems(file.model, file.modelCheck, TEMPLATE_MODEL_CHECK_MESSAGE);',
    replace: 'refuseProblems(file.model, file.modelCheck, MODEL_CHECK_MESSAGE);',
    tests: ['apps/app-api/test/templates.test.ts'],
    packages: APP_API_TESTS,
  },

  // The diagram engine: at most one gesture, nothing left of it after a cancel, and the waiting
  // moves first (#317).
  {
    id: 'gesture-cancel-keeps-tap',
    rule: 'A press that was cancelled is no tap',
    file: DIAGRAM,
    find: '    press = undefined;\n    const ended = gesture;\n',
    replace: '    const ended = gesture;\n',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-cancel-keeps-long-press',
    rule: 'A press that was cancelled is no long press',
    file: DIAGRAM,
    find: '    clearLongPress();\n    press = undefined;\n    const ended = gesture;\n',
    replace: '    press = undefined;\n    const ended = gesture;\n',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-bend-and-another',
    rule: 'A press on a bendpoint handle begins the drag of the bendpoint and nothing else',
    file: DIAGRAM,
    find: 'original, moved: false },\n        event,\n      );\n      return true;',
    replace: 'original, moved: false },\n        event,\n      );',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-reconnect-and-another',
    rule: "A press on a connection's end handle begins the move of the end and nothing else",
    file: DIAGRAM,
    find: 'lineReach, moved: false },\n          event,\n        );\n        return true;',
    replace: 'lineReach, moved: false },\n          event,\n        );',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-frozen-pan-selects',
    rule: 'A finger that moves the view of a frozen diagram selects nothing',
    file: DIAGRAM,
    find: '      } else if (target !== undefined) {\n        // A press selects, as in read-only mode',
    replace:
      '      }\n      if (target !== undefined) {\n        // A press selects, as in read-only mode',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-press-of-another-pointer',
    rule: 'A press ends the gesture that another pointer began',
    file: DIAGRAM,
    find: "if (gesture !== undefined && gesture.kind !== 'connect') {",
    replace: "if (gesture?.kind === 'pinch') {",
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-moves-of-another-pointer',
    rule: 'A gesture takes the moves and the release of its own pointer only',
    file: DIAGRAM,
    find: ': of.pointerId === undefined || of.pointerId === pointerId;',
    replace: ': true;',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-line-stays',
    rule: 'The line of a connection being drawn starts where its source is after a read',
    file: DIAGRAM,
    find: '    drawing.line = { ...drawing.line, from };\n',
    replace: '',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-connect-waiting-released',
    rule: 'A connection between its two clicks ends at a press, not at a release',
    file: DIAGRAM,
    find: 'if (connect.pointerId !== undefined && beyond(',
    replace: 'if (beyond(',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-pan-back-is-tap',
    rule: 'A finger that moved the view and came back before its frame is no tap',
    file: DIAGRAM,
    find: '      gesture.moved ||= !withinTap(gesture.press, client);\n',
    replace: '',
    tests: ['packages/diagram/test/frames.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-connect-handle-double-tap',
    rule: 'A tap on the connect handle is no tap of a double tap',
    file: DIAGRAM,
    find: "      withinTap(press.client, client) &&\n      gesture?.kind !== 'connectHandle';",
    replace: '      withinTap(press.client, client);',
    tests: ['packages/diagram/test/touch.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-click-without-release',
    rule: 'A click whose release never came is forgotten at the next press of its pointer',
    file: DIAGRAM,
    find: "    if ((gesture?.kind === 'click' || gesture?.kind === 'background') && follows(gesture, event)) {\n      gesture = undefined;\n    }\n",
    replace: '',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-capture',
    rule: 'A gesture captures its pointer, whose moves and release come from anywhere then',
    file: DIAGRAM,
    find: '      beginGesture();\n    }\n    capture(event);\n',
    replace: '      beginGesture();\n    }\n',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-long-press-keeps',
    rule: 'A long press ends the gesture that its press began',
    file: DIAGRAM,
    find: '      cancelGesture();\n      longPressed = pointerId;',
    replace: '      longPressed = pointerId;',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-gone-keeps-long-press',
    rule: 'A pointer that the browser takes away leaves no long press, whatever another one does',
    file: DIAGRAM,
    find: '    if (longPress?.pointerId === event.pointerId) {\n      clearLongPress();\n    }\n    if (press?.pointerId === event.pointerId) {\n      press = undefined;\n    }\n    if (gesture !== undefined',
    replace:
      '    if (press?.pointerId === event.pointerId) {\n      press = undefined;\n    }\n    if (gesture !== undefined',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-older-scene',
    rule: 'A scene that waited does not take the place of a newer one from the callback of a release',
    file: DIAGRAM,
    find: '      heldScene = undefined;\n      takeScene(nextScene);',
    replace: '      takeScene(nextScene);',
    tests: ['packages/diagram/test/dom.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'gesture-destroyed-listens',
    rule: 'A destroyed diagram hears no key, no wheel, and no pointer any more',
    file: DIAGRAM,
    find: '{ ...how, signal }',
    replace: 'how',
    tests: ['packages/diagram/test/dom.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'moves-first-events',
    rule: 'Every event that is registered with `listen` handles the waiting moves first',
    file: DIAGRAM,
    find: '        handleMoves();\n        handler(event);',
    replace: '        handler(event);',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'moves-first-calls',
    rule: 'Every call of the host that changes the diagram handles the waiting moves first',
    file: DIAGRAM,
    find: '...eachAfter(handleMoves, changes)',
    replace: '...changes',
    tests: [ONE_GESTURE_TESTS],
    packages: DIAGRAM_TESTS,
  },

  // The viewport of the diagram engine: which part of the view the screen shows (#317).
  {
    id: 'viewport-told-by-side',
    rule: 'The host hears of a viewport that differs in its vertical place alone',
    file: VIEWPORT_PRESENTER,
    find: 'reported.y === next.y && ',
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-told-by-scale',
    rule: 'The host hears of a viewport that differs in its scale alone',
    file: VIEWPORT_PRESENTER,
    find: ' && reported.k === next.k) {',
    replace: ') {',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-told-before-drawn',
    rule: 'The host hears of a viewport after it was drawn for',
    file: VIEWPORT_PRESENTER,
    find: '    redraw(scaled);\n    report(viewport);\n',
    replace: '    report(viewport);\n    redraw(scaled);\n',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-wheel-limits',
    rule: 'A scroll zooms within the limits of the scale',
    file: 'packages/diagram/src/viewport.ts',
    find: 'const k = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));',
    replace: 'const k = scale;',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-wheel-twice',
    rule: "A scroll is the presenter's, not d3-zoom's as well",
    file: VIEWPORT_PRESENTER,
    find: "  selection.on('wheel.zoom', null);\n",
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-wheel-notch',
    rule: 'A notch of a wheel with Ctrl zooms no further than one with Cmd, whatever a pinch gives',
    file: WHEEL,
    find: 'Math.max(-PINCH_PIXELS, Math.min(PINCH_PIXELS, pixels))',
    replace: 'pixels',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-wheel-shift',
    rule: 'A scroll with Shift moves the view sideways',
    file: WHEEL,
    find: 'wheel.shiftKey && x === 0 ? { x: y, y: 0 } : { x, y }',
    replace: '{ x, y }',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-wheel-page',
    rule: 'A scroll over a view neither scrolls the page nor zooms it',
    file: DIAGRAM,
    find: '    event.preventDefault();\n    presenter.scroll(',
    replace: '    presenter.scroll(',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-wheel-area',
    rule: 'A scroll over what the host page shows over the drawing moves the view too',
    file: DIAGRAM,
    find: 'const area = options.area ?? svg;',
    replace: 'const area = svg;',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-wheel-own-scroll',
    rule: 'A scroll over a bar that scrolls itself is left to the bar',
    file: DIAGRAM,
    find: 'if (!zooms(event) && scrollsItself(event)) {',
    replace: 'if (false) {',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scroll-drag',
    rule: 'What a pointer drags stays under it while the view scrolls',
    file: DIAGRAM,
    find: '      awaitFrame(lastPlace);\n',
    replace: '',
    tests: ['packages/diagram/test/frames.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scroll-in-pinch',
    rule: 'The fingers of a pinch that rest are not weighed again by a scroll',
    file: DIAGRAM,
    find: "gesture?.kind !== 'pan' && gesture?.kind !== 'pinch') {",
    replace: "gesture?.kind !== 'pan') {",
    tests: ['packages/diagram/test/frames.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-zoom-in-pinch',
    rule: 'A scroll that zooms while a pinch shows its view starts from the view on the screen',
    file: VIEWPORT_PRESENTER,
    find: '    settleShown();\n    setViewport(zoomedAround(',
    replace: '    setViewport(zoomedAround(',
    tests: ['packages/diagram/test/frames.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-gone-pointer',
    rule: 'What a scroll brings under the place of a pointer that left is nothing to that pointer',
    file: DIAGRAM,
    find: '    if (lastPlace?.pointerId === event.pointerId) {\n      lastPlace = undefined;\n    }\n',
    replace: '',
    tests: ['packages/diagram/test/frames.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-touch-events',
    rule: "The touches of fingers are the engine's, not d3-zoom's",
    file: VIEWPORT_PRESENTER,
    find: 'event instanceof MouseEvent && mouseMoves(event)',
    replace: '!(event instanceof MouseEvent) || mouseMoves(event)',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-middle-in-viewer',
    rule: 'The middle button moves no view of a viewer',
    file: DIAGRAM,
    find: '      return !viewer();\n',
    replace: '      return true;\n',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-other-button',
    rule: 'The right button moves no view, whatever else is held',
    file: DIAGRAM,
    find: '    if (event.button !== 0) {\n      return false;\n    }\n    return (\n      spaceDown ||',
    replace: '    return (\n      spaceDown ||',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-viewer-drag',
    rule: 'A drag on the background of a viewer moves its view',
    file: DIAGRAM,
    find: MOUSE_MOVES,
    replace: 'spaceDown',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-space-on-object',
    rule: 'With the space bar held, a drag that begins on an object moves the view',
    file: DIAGRAM,
    find: MOUSE_MOVES,
    replace:
      '((spaceDown || viewer()) && targetAt({ x: event.clientX, y: event.clientY }) === undefined)',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-drag-on-object',
    rule: 'A drag of the main button that begins on an object moves no view of a viewer',
    file: DIAGRAM,
    find: MOUSE_MOVES,
    replace: 'spaceDown || viewer()',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-space-press',
    rule: 'With the space bar held, a press selects nothing, also in a viewer',
    file: DIAGRAM,
    find: "(spaceDown && !(viewer() && event.pointerType === 'touch'))",
    replace: '(spaceDown && !viewer())',
    tests: ['packages/diagram/test/dom.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-space-double-click',
    rule: 'With the space bar held, a double click opens nothing',
    file: DIAGRAM,
    find: '    if (spaceDown) {\n      return;\n    }\n',
    replace: '',
    tests: ['packages/diagram/test/dom.test.ts'],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-handles-scale',
    rule: 'The handles are drawn again for a new scale',
    file: DIAGRAM,
    find: '      if (scaled) {\n        showSelection();\n      }\n',
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-handles-place',
    rule: 'A move of the view draws no handle again',
    file: DIAGRAM,
    find: '      if (scaled) {\n        showSelection();\n      }\n',
    replace: '      showSelection();\n',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-destroyed-zooms',
    rule: 'A destroyed diagram moves by no drag of the mouse any more',
    file: VIEWPORT_PRESENTER,
    find: '      stopZoom();\n',
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-box',
    rule: 'A pinch gives the SVG element its own place back',
    file: VIEWPORT_PRESENTER,
    find: "  svg.style.left = '';\n",
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-no-size',
    rule: 'A pinch in a host without a size draws nothing beyond it',
    file: VIEWPORT_PRESENTER,
    find: '  if (width <= 0 || height <= 0) {\n    return NO_MARGIN;\n  }\n',
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-shown-since',
    rule: 'A pinch shows its picture for a while, counted from its first frame',
    file: VIEWPORT_PRESENTER,
    find: '      shownSince = performance.now();\n',
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-from-set',
    rule: 'A pinch moves the drawing from the viewport that is set',
    file: VIEWPORT_PRESENTER,
    find: 'next.x - scale * viewport.x)}px',
    replace: 'next.x)}px',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-bare-side',
    rule: 'A pinch sets the viewport once the picture leaves a side of the screen bare',
    file: VIEWPORT_PRESENTER,
    find: '      x + scale * (width + margin.x) >= width &&\n',
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-rest-at-finger',
    rule: 'The rest of the fingers is judged at the point between them',
    file: VIEWPORT_PRESENTER,
    find: 'x: (localA.x + localB.x) / 2,',
    replace: 'x: localA.x,',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-rest-at-height',
    rule: 'The rest of fingers above each other is judged at the point between them',
    file: VIEWPORT_PRESENTER,
    find: 'y: (localA.y + localB.y) / 2 }',
    replace: 'y: localA.y }',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-pinch-rest-stays',
    rule: 'After a viewport that the host sets during a pinch, the wait for the rest of the fingers begins anew',
    file: VIEWPORT_PRESENTER,
    find: '      clearTimeout(rest.timer);\n      rest = undefined;\n    }\n    picture',
    replace: '      clearTimeout(rest.timer);\n    }\n    picture',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-reveal-side',
    rule: 'An object that is cut off at the right is revealed',
    file: VIEWPORT_PRESENTER,
    find: '        bounds.x + bounds.width <= bottomRight.x &&\n',
    replace: '',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-smallest-scale',
    rule: 'The host zooms no further out than the smallest scale',
    file: VIEWPORT_PRESENTER,
    find: 'Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))',
    replace: 'Math.min(MAX_SCALE, scale)',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-fit-width',
    rule: 'The whole view fits into the width of the host',
    file: VIEWPORT_PRESENTER,
    find: 'fitViewport(extent, host.clientWidth, host.clientHeight)',
    replace: 'fitViewport(extent, host.clientHeight, host.clientHeight)',
    tests: [VIEWPORT_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scale-border',
    rule: 'The border of what takes a drop or a connection is as wide at every scale',
    file: DIAGRAM,
    find: "'stroke-width': 2 / presenter.viewport.k,",
    replace: "'stroke-width': 2,",
    tests: [SCALE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scale-dashes',
    rule: 'The dashes of a marquee are as long at every scale',
    file: DIAGRAM,
    find: '${String(3 / presenter.viewport.k)} ${String(2 / presenter.viewport.k)}',
    replace: '3 2',
    tests: [SCALE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scale-click',
    rule: 'How far a press may move and still be a click is as many pixels at every scale',
    file: DIAGRAM,
    find: 'Math.hypot(width, height) * presenter.viewport.k <= CLICK_TOLERANCE',
    replace: 'Math.hypot(width, height) <= CLICK_TOLERANCE',
    tests: [SCALE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scale-guide',
    rule: 'A drag snaps to a guide from as many pixels at every scale',
    file: DIAGRAM,
    find: 'GUIDE_THRESHOLD / presenter.viewport.k',
    replace: 'GUIDE_THRESHOLD',
    tests: [SCALE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scale-connection',
    rule: 'A finger takes a connection from as many pixels at every scale',
    file: DIAGRAM,
    find: 'CONNECTION_REACH / presenter.viewport.k',
    replace: 'CONNECTION_REACH',
    tests: [SCALE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scale-inside',
    rule: 'A finger takes a handle from inside its object as near as the mouse does, at every scale',
    file: DIAGRAM,
    find: 'reach, shows, HANDLE / presenter.viewport.k)',
    replace: 'reach, shows, HANDLE)',
    tests: [SCALE_TESTS],
    packages: DIAGRAM_TESTS,
  },
  {
    id: 'viewport-scale-handles',
    rule: 'With large targets, the size of an object on the screen says which of its handles show',
    file: DIAGRAM,
    find: 'showsHandle(direction, bounds, presenter.viewport.k,',
    replace: 'showsHandle(direction, bounds, 1,',
    tests: [SCALE_TESTS],
    packages: DIAGRAM_TESTS,
  },
];

/**
 * How often `find` is in `text`, counting from the left without overlap.
 * @param {string} text
 * @param {string} find
 */
export function occurrences(text, find) {
  if (find === '') {
    return 0;
  }
  let count = 0;
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) {
    count += 1;
  }
  return count;
}

/**
 * The text of a file with the mutant's change made. Throws when the text to find is not in the
 * file as often as the mutant says (once, or `of` times), or when the change changes nothing:
 * the code moved on, and the mutant has to be brought up to date or taken off the list.
 * @param {string} text
 * @param {Pick<Mutant, 'id' | 'file' | 'find' | 'replace' | 'of' | 'occurrence'>} mutant
 */
export function mutated(text, mutant) {
  const expected = mutant.of ?? 1;
  const which = mutant.occurrence ?? 1;
  const found = occurrences(text, mutant.find);
  if (found !== expected) {
    throw new Error(
      `Mutant ${mutant.id}: ${mutant.file} holds its text ${String(found)} times, not ${String(expected)}. ` +
        'The code has changed: bring the mutant up to date in scripts/lib/mutants.mjs.',
    );
  }
  if (!Number.isInteger(which) || which < 1 || which > expected) {
    throw new Error(
      `Mutant ${mutant.id}: occurrence ${String(which)} of ${String(expected)} does not exist`,
    );
  }
  if (mutant.find === mutant.replace) {
    throw new Error(`Mutant ${mutant.id} changes nothing`);
  }
  let at = -1;
  for (let seen = 0; seen < which; seen++) {
    at = text.indexOf(mutant.find, at < 0 ? 0 : at + mutant.find.length);
  }
  return text.slice(0, at) + mutant.replace + text.slice(at + mutant.find.length);
}

/**
 * What is wrong with the form of the list: a missing field, or an ID used twice. The list is read
 * as it is written, so a field may be missing or of another type.
 * @param {readonly Record<string, unknown>[]} mutants
 */
export function listProblems(mutants) {
  const problems = [];
  const seen = new Set();
  for (const mutant of mutants) {
    const name = typeof mutant.id === 'string' && mutant.id !== '' ? mutant.id : '(no id)';
    if (name === '(no id)') {
      problems.push('A mutant has no id');
    } else if (seen.has(name)) {
      problems.push(`The id ${name} is used twice`);
    }
    seen.add(name);
    for (const field of ['rule', 'file', 'find', 'replace']) {
      if (typeof mutant[field] !== 'string' || (field !== 'replace' && mutant[field] === '')) {
        problems.push(`Mutant ${name} has no ${field}`);
      }
    }
    for (const field of ['tests', 'packages']) {
      const paths = mutant[field];
      if (!Array.isArray(paths) || paths.length === 0 || paths.some((path) => path === '')) {
        problems.push(`Mutant ${name} names no ${field}`);
      }
    }
  }
  return problems;
}

/**
 * The mutants that the arguments name, or all; throws for an ID that the list does not have.
 * @template {{ id: string }} M
 * @param {readonly M[]} mutants
 * @param {readonly string[]} ids
 */
export function selected(mutants, ids) {
  if (ids.length === 0) {
    return [...mutants];
  }
  const unknown = ids.filter((id) => !mutants.some((mutant) => mutant.id === id));
  if (unknown.length > 0) {
    throw new Error(`No mutant ${unknown.join(', ')} in scripts/lib/mutants.mjs`);
  }
  return mutants.filter((mutant) => ids.includes(mutant.id));
}

/**
 * The verdict of one run of the tests under a mutant, from how the run ended:
 * - `interrupted`: whether the whole run was interrupted while the tests ran;
 * - `startError`: why the test command did not start, when it did not;
 * - `timedOut`: whether the tests were ended because they took too long;
 * - `signal`: the signal that ended the test command, when one did;
 * - `status`: its exit code;
 * - `tests`: how many tests ran (passed or failed), or undefined when the run left no report;
 * - `failed`: the names of the tests that failed.
 *
 * A mutant is killed only when tests ran and at least one failed, and survived only when tests ran
 * and the command ended well. Every other end says nothing about the mutant: an interrupted run is
 * `interrupted`, and the rest is an `error` of the run with its reason in `detail`. So a test
 * command that was ended, crashed, or ran nothing never counts as a kill.
 * @param {TestRun} run
 * @returns {{ verdict: Verdict, detail: string }}
 */
export function judged(run) {
  /** @param {string} detail @returns {{ verdict: Verdict, detail: string }} */
  const error = (detail) => ({ verdict: 'error', detail });
  if (run.interrupted === true) {
    return { verdict: 'interrupted', detail: 'the run was interrupted' };
  }
  if (run.startError !== undefined) {
    return error(`the tests did not start: ${run.startError}`);
  }
  if (run.timedOut === true) {
    return error('the tests took too long and were ended');
  }
  if (run.signal !== null && run.signal !== undefined) {
    return error(`the tests were ended by ${run.signal}`);
  }
  if (run.tests === undefined) {
    return error(`the tests left no report (exit code ${String(run.status)})`);
  }
  if (run.tests === 0) {
    return error('no test ran');
  }
  const failed = run.failed ?? [];
  if (failed.length > 0) {
    return { verdict: 'killed', detail: '' };
  }
  if (run.status !== 0) {
    return error(`the tests ended with exit code ${String(run.status)} though no test failed`);
  }
  return { verdict: 'survived', detail: '' };
}

/**
 * The lines of the report: the verdict of every mutant, and the count. A mutant whose tests could
 * not run is no verdict, and is named apart, as is one whose tests were interrupted.
 * @param {readonly { mutant: Pick<Mutant, 'id' | 'file' | 'rule'>, verdict: Verdict, seconds: number }[]} results
 */
export function report(results) {
  const lines = results.map(
    ({ mutant, verdict, seconds }) =>
      `${verdict.padEnd(8)} ${mutant.id} (${mutant.file}, ${String(seconds)} s): ${mutant.rule}`,
  );
  /** @param {Verdict} verdict */
  const count = (verdict) => results.filter((result) => result.verdict === verdict).length;
  lines.push(
    `${String(results.length)} mutants: ${String(count('killed'))} killed, ` +
      `${String(count('survived'))} survived, ${String(count('error'))} not run` +
      (count('interrupted') > 0 ? `, ${String(count('interrupted'))} interrupted` : ''),
  );
  return lines;
}
