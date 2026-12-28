// The operations smoke (ADR-0014): edits of an imported model through the operations route of the
// app-api, as the editor, against a stack with HealthyData's real transaction and validation. It
// never edits the demo model, whose steps expect it as installed. Runs after the read smoke, outside
// its window of a dataset fingerprint.

import { readFileSync } from 'node:fs';

import { loadArchimateFile, writeArchimateFile } from '../../../packages/archimate-io/src/index.ts';
import { MAX_IMAGE_BYTES } from '../../../packages/core/src/index.ts';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { ARCHI_TESTS, MODEL_FILES } from './models.mjs';
import { reportedCalls } from './read-smoke.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/** The SVG image of the image steps. */
const SVG_TEXT =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' +
  '<circle cx="12" cy="12" r="10" fill="#ffb000"/></svg>\n';

const base64 = (/** @type {Uint8Array} */ bytes) => Buffer.from(bytes).toString('base64');
const load = (/** @type {Uint8Array} */ bytes) => loadArchimateFile(bytes).model;

/**
 * What a step edits: the imported Archisurance, what its file holds, its first business actor, and the
 * calls of the editor on it. Each step asks for it anew, so that it says when no import gave the model.
 * @param {SmokeContext} context
 */
function editedModel({ appApiUrl, writeBudgetMs, clients: { editor }, models, shared }) {
  const base = `${appApiUrl}/api/models/${shared.need('archisurance').id}`;
  const model = load(readFileSync(MODEL_FILES.archisurance.path));
  const find = (/** @type {string} */ className) => {
    /** @type {any[]} */
    const found = [];
    const visit = (/** @type {any} */ object) => {
      if (object?.eClass === className) {
        found.push(object);
      }
      for (const value of Object.values(object ?? {})) {
        if (Array.isArray(value)) {
          value.forEach(visit);
        } else if (value !== null && typeof value === 'object' && 'eClass' in value) {
          visit(value);
        }
      }
    };
    visit(model);
    return found;
  };
  const [actor] = find('BusinessActor');
  const actorTarget = { kind: 'concept', id: actor.id };

  /**
   * The export of an edited model imports again (#235): the app-api reads and maps it, and
   * HealthyData's shapes accept it. This is where the tests take an edited model's export back; the
   * GUI flows check theirs with Archi's checker only. The suite deletes the copy with its other
   * models.
   * @param {ArrayBuffer} exported
   * @param {string} what
   */
  async function importsAgain(exported, what) {
    const again = await models.importModel(editor, new Uint8Array(exported), 'Edited.archimate');
    assert(
      again.response.status === 201,
      `the export ${what} imports again with HTTP ${again.response.status}: ${again.json.code ?? ''}`,
    );
  }

  /**
   * @param {string} url
   * @returns {Promise<any>}
   */
  async function readJson(url) {
    const response = await editor.fetch(url, { signal: AbortSignal.timeout(writeBudgetMs) });
    assert(response.ok, `GET ${url} answered HTTP ${response.status}`);
    return response.json();
  }

  /**
   * @param {any} operation
   * @param {boolean} [dryRun]
   * @param {string} [modelBase] the address of another model than the edited one
   */
  async function operate(operation, dryRun, modelBase = base) {
    const started = performance.now();
    const response = await editor.fetch(`${modelBase}/operations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ operation, ...(dryRun === undefined ? {} : { dryRun }) }),
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    const json = /** @type {any} */ (await response.json());
    return { response, json, durationMs: performance.now() - started };
  }

  const concept = () => readJson(`${base}/concepts/${encodeURIComponent(actor.id)}`);
  return { base, model, find, actor, actorTarget, concept, importsAgain, readJson, operate };
}

/**
 * The steps of the operations smoke, as the editor.
 * @param {SmokeContext} context
 */
export async function operationsSmokeSteps(context) {
  const {
    step,
    appApiUrl,
    writeBudgetMs,
    clients: { editor },
    models,
    shared,
  } = context;

  await step('app-api renames a concept, with its new version and inverse', async () => {
    const { base, actorTarget, concept, readJson, operate } = editedModel(context);
    const before = (await concept()).version;
    const { response, json, durationMs } = await operate({
      type: 'rename',
      target: actorTarget,
      name: 'Renamed by the smoke suite',
      expected: before,
    });
    assert(response.status === 200, `rename answered HTTP ${response.status}: ${json.code ?? ''}`);
    assert(json.changed === true && json.dryRun === false, 'the rename changed nothing');
    const after = await concept();
    assert(after.name === 'Renamed by the smoke suite', `the concept is named ${after.name}`);
    assert(after.version === json.versions[0]?.version, 'the read gives another version');
    assert(after.version !== before, 'the version did not change');
    const details = await readJson(base);
    assert(details.lastChange?.operation === 'rename', 'the model has no last change');
    shared.give('rename', { before, version: after.version, inverse: json.inverse });
    return `${Math.round(durationMs)} ms`;
  });

  await step('app-api answers 409 to an edit that expects an outdated version', async () => {
    const { actorTarget, concept, operate } = editedModel(context);
    const { before, version } = shared.need('rename');
    const { response, json } = await operate({
      type: 'setDocumentation',
      target: actorTarget,
      documentation: 'Lost update',
      expected: before,
    });
    assert(response.status === 409, `answered HTTP ${response.status}`);
    assert(json.code === 'ConflictingChange', `answered ${json.code}`);
    assert(json.conflicts?.[0]?.version === version, 'the conflict lacks the version');
    assert((await concept()).documentation !== 'Lost update', 'the outdated edit was written');
  });

  await step('a dry run of an operation writes nothing', async () => {
    const { actorTarget, concept, operate } = editedModel(context);
    const { version } = shared.need('rename');
    const { response, json } = await operate(
      { type: 'rename', target: actorTarget, name: 'Dry run', expected: version },
      true,
    );
    assert(response.status === 200 && json.dryRun === true, `answered HTTP ${response.status}`);
    assert(json.valid === true, `the dry run found ${JSON.stringify(json.violations)}`);
    const current = await concept();
    assert(current.name === 'Renamed by the smoke suite', 'the dry run wrote the name');
    assert(current.version === version, 'the dry run changed the version');
  });

  await step('the inverse of an operation undoes it, with the earlier version', async () => {
    const { actor, concept, operate } = editedModel(context);
    const { before, inverse } = shared.need('rename');
    const { response, json } = await operate(inverse);
    assert(
      response.status === 200,
      `the undo answered HTTP ${response.status}: ${json.code ?? ''}`,
    );
    const current = await concept();
    assert(current.name === actor.name, `the concept is named ${current.name}`);
    assert(current.version === before, 'the undo did not give the earlier version back');
  });

  await step('app-api refuses to rename a top-level folder, and an unknown object', async () => {
    const { base, readJson, operate } = editedModel(context);
    const tree = await readJson(`${base}/tree`);
    const [top] = tree.items;
    const folder = await readJson(`${base}/tree/${encodeURIComponent(top.id)}`);
    const fixed = await operate({
      type: 'rename',
      target: { kind: 'folder', id: top.id },
      name: 'Other',
      expected: folder.version,
    });
    assert(fixed.response.status === 400, `the folder answered HTTP ${fixed.response.status}`);
    assert(fixed.json.code === 'FixedFolder', `the folder answered ${fixed.json.code}`);
    const missing = await operate({
      type: 'rename',
      target: { kind: 'concept', id: 'no-such-concept' },
      name: 'X',
      expected: 'none',
    });
    assert(missing.response.status === 404, `answered HTTP ${missing.response.status}`);
    assert(missing.json.code === 'ObjectNotFound', `answered ${missing.json.code}`);
  });

  await step('the edited model exports with the edit', async () => {
    const { base, readJson, operate } = editedModel(context);
    const details = await readJson(base);
    const { response, json } = await operate({
      type: 'setPurpose',
      purpose: 'Edited by the smoke suite',
      expected: details.version,
    });
    assert(
      response.status === 200,
      `setPurpose answered HTTP ${response.status}: ${json.code ?? ''}`,
    );
    const exported = await editor.fetch(`${base}/export`, {
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    assert(exported.ok, `the export answered HTTP ${exported.status}`);
    const file = load(new Uint8Array(await exported.arrayBuffer()));
    assert(
      file.purpose === 'Edited by the smoke suite',
      `the export has the purpose ${file.purpose}`,
    );
  });

  await step('a dry run of a delete reports what it takes along, and writes nothing', async () => {
    const { actor, actorTarget, concept, operate } = editedModel(context);
    const current = await concept();
    const { response, json } = await operate(
      { type: 'delete', targets: [{ target: actorTarget, expected: current.version }] },
      true,
    );
    assert(
      response.status === 200,
      `the dry run answered HTTP ${response.status}: ${json.code ?? ''}`,
    );
    assert(json.valid === true, `the dry run found ${JSON.stringify(json.violations)}`);
    assert(
      json.impact?.concepts.some((/** @type {any} */ item) => item.id === actor.id) === true,
      'the impact lacks the concept',
    );
    assert((await concept()).version === current.version, 'the dry run deleted');
    return `${json.impact.concepts.length} concepts, ${json.impact.components.length} diagram components`;
  });

  await step(
    'app-api deletes a concept with what shows it, and the restore brings it back',
    async () => {
      const { base, actor, actorTarget, concept, importsAgain, operate } = editedModel(context);
      const current = await concept();
      const deleted = await operate({
        type: 'delete',
        targets: [{ target: actorTarget, expected: current.version }],
      });
      assert(
        deleted.response.status === 200,
        `the delete answered HTTP ${deleted.response.status}: ${deleted.json.code ?? ''}`,
      );
      const gone = await editor.fetch(`${base}/concepts/${encodeURIComponent(actor.id)}`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(gone.status === 404, `the deleted concept answered HTTP ${gone.status}`);
      const exported = await editor.fetch(`${base}/export`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(exported.ok, `the export after the delete answered HTTP ${exported.status}`);
      await importsAgain(await exported.arrayBuffer(), 'after the delete');
      const restored = await operate(deleted.json.inverse);
      assert(
        restored.response.status === 200,
        `the restore answered HTTP ${restored.response.status}: ${restored.json.code ?? ''}`,
      );
      const back = await concept();
      assert(
        back.version === current.version,
        'the restore did not give the concept back as it was',
      );
      return `delete ${Math.round(deleted.durationMs)} ms, restore ${Math.round(restored.durationMs)} ms`;
    },
  );

  await step(
    'app-api creates an element at the end of its folder, and its inverse deletes it',
    async () => {
      const { base, readJson, operate } = editedModel(context);
      const tree = await readJson(`${base}/tree`);
      const business = tree.items.find((/** @type {any} */ item) => item.folderType === 'business');
      assert(business !== undefined, 'the model has no Business folder');
      const { response, json, durationMs } = await operate({
        type: 'createElement',
        folder: business.id,
        elementType: 'BusinessActor',
      });
      assert(
        response.status === 200,
        `the create answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      const id = json.versions[0]?.target.id;
      const created = await readJson(`${base}/concepts/${encodeURIComponent(id)}`);
      assert(created.name === 'Business Actor', `the new element is named ${created.name}`);
      assert(created.folderId === business.id, 'the new element is in another folder');
      const undone = await operate(json.inverse);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      const gone = await editor.fetch(`${base}/concepts/${encodeURIComponent(id)}`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(gone.status === 404, `the undone element answered HTTP ${gone.status}`);
      return `create ${Math.round(durationMs)} ms`;
    },
  );

  await step('app-api adds a property to a concept, and its inverse removes it', async () => {
    const { actorTarget, concept, operate } = editedModel(context);
    const before = await concept();
    const { response, json, durationMs } = await operate({
      type: 'addProperty',
      target: actorTarget,
      key: 'smoke',
      value: 'added',
      expected: before.version,
    });
    assert(response.status === 200, `the add answered HTTP ${response.status}: ${json.code ?? ''}`);
    const after = await concept();
    const last = after.properties.at(-1);
    assert(last?.key === 'smoke' && last.value === 'added', 'the property is not at the end');
    const undone = await operate(json.inverse);
    assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
    assert((await concept()).version === before.version, 'the undo did not give the version back');
    return `add ${Math.round(durationMs)} ms`;
  });

  await step(
    'app-api moves a concept to another folder, and its inverse moves it back',
    async () => {
      const { base, actorTarget, concept, readJson, operate } = editedModel(context);
      const before = await concept();
      const tree = await readJson(`${base}/tree`);
      const business = tree.items.find((/** @type {any} */ item) => item.folderType === 'business');
      assert(business !== undefined, 'the model has no Business folder');
      const folder = await operate({ type: 'createFolder', parent: business.id, name: 'Smoke' });
      assert(
        folder.response.status === 200,
        `the folder create answered HTTP ${folder.response.status}`,
      );
      const folderId = folder.json.versions[0]?.target.id;
      const { response, json, durationMs } = await operate({
        type: 'move',
        moves: [{ target: actorTarget, expected: before.version, folder: folderId }],
      });
      assert(
        response.status === 200,
        `the move answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      assert((await concept()).folderId === folderId, 'the concept is not in the new folder');
      const undone = await operate(json.inverse);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      const after = await concept();
      assert(after.folderId === before.folderId, 'the undo did not move the concept back');
      assert(after.version === before.version, 'the undo did not give the version back');
      const removed = await operate(folder.json.inverse);
      assert(
        removed.response.status === 200,
        `the folder delete answered HTTP ${removed.response.status}`,
      );
      return `move ${Math.round(durationMs)} ms`;
    },
  );

  await step('app-api undoes and redoes a reversal of nested folders', async () => {
    const { base, readJson, operate } = editedModel(context);
    const tree = await readJson(`${base}/tree`);
    const business = tree.items.find(
      (/** @type {any} */ item) => item.folderType === 'business',
    )?.id;
    const apply = async (/** @type {any} */ operation) => {
      const result = await operate(operation);
      assert(
        result.response.status === 200,
        `${operation.type}: HTTP ${result.response.status}, ${result.json.code ?? ''}`,
      );
      return result.json;
    };
    await apply({ type: 'createFolder', parent: business, id: 'smoke-parent' });
    await apply({ type: 'createFolder', parent: 'smoke-parent', id: 'smoke-child' });
    const parent = { kind: 'folder', id: 'smoke-parent' };
    const child = { kind: 'folder', id: 'smoke-child' };
    const details = (/** @type {string} */ id) => readJson(`${base}/tree/${id}`);
    const before = [(await details(parent.id)).version, (await details(child.id)).version];
    const moved = await apply({
      type: 'move',
      moves: [
        { target: child, expected: before[1], folder: business },
        { target: parent, expected: before[0], folder: child.id },
      ],
    });
    const undone = await apply(moved.inverse);
    assert(
      (await details(parent.id)).version === before[0] &&
        (await details(child.id)).version === before[1],
      'undo did not restore the folder versions',
    );
    await apply(undone.inverse);
    assert(
      (await details(child.id)).items.some((/** @type {any} */ item) => item.id === parent.id),
      'redo did not reverse the nesting',
    );
    await apply({
      type: 'delete',
      targets: [{ target: child, expected: (await details(child.id)).version }],
    });
  });

  await step('app-api refuses an undo whose relationship endpoint was deleted', async () => {
    const { base, readJson, operate } = editedModel(context);
    const tree = await readJson(`${base}/tree`);
    const business = tree.items.find(
      (/** @type {any} */ item) => item.folderType === 'business',
    )?.id;
    const apply = async (/** @type {any} */ operation) => {
      const result = await operate(operation);
      assert(
        result.response.status === 200,
        `${operation.type}: HTTP ${result.response.status}, ${result.json.code ?? ''}`,
      );
      return result.json;
    };
    const first = { kind: 'concept', id: 'smoke-undo-actor' };
    const second = { kind: 'concept', id: 'smoke-undo-role' };
    const details = (/** @type {any} */ target) => readJson(`${base}/concepts/${target.id}`);
    const remove = async (/** @type {any} */ target) =>
      apply({ type: 'delete', targets: [{ target, expected: (await details(target)).version }] });
    await apply({
      type: 'createElement',
      folder: business,
      id: first.id,
      elementType: 'BusinessActor',
    });
    await apply({
      type: 'createElement',
      folder: business,
      id: second.id,
      elementType: 'BusinessRole',
    });
    await apply({
      type: 'createRelationship',
      id: 'smoke-undo-assignment',
      relationshipType: 'AssignmentRelationship',
      source: first.id,
      target: second.id,
    });
    const deletedFirst = await remove(first);
    const deletedSecond = await remove(second);
    for (const operation of [
      deletedFirst.inverse,
      { type: 'compound', operations: [deletedFirst.inverse] },
    ]) {
      const refused = await operate(operation);
      assert(
        refused.response.status === 409 && refused.json.code === 'ConflictingChange',
        `restore: HTTP ${refused.response.status}, ${refused.json.code ?? ''}`,
      );
    }
    const exported = await editor.fetch(`${base}/export`, {
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    assert(exported.ok, `export after the refused undo: HTTP ${exported.status}`);
    await apply(deletedSecond.inverse);
    await apply(deletedFirst.inverse);
    await remove(first);
    await remove(second);
  });

  await step(
    'app-api creates a relationship under the installed rules, edits it, and undoes both',
    async () => {
      const { base, find, actor, readJson, operate } = editedModel(context);
      const [role] = find('BusinessRole');
      assert(role !== undefined, 'the model has no business role');
      const refused = await operate({
        type: 'createRelationship',
        relationshipType: 'CompositionRelationship',
        source: actor.id,
        target: role.id,
      });
      assert(
        refused.response.status === 400 && refused.json.code === 'InvalidRelationship',
        `a composition from an actor to a role answered HTTP ${refused.response.status}`,
      );
      const { response, json, durationMs } = await operate({
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: actor.id,
        target: role.id,
      });
      assert(
        response.status === 200,
        `the create answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      const target = json.versions[0]?.target;
      const url = `${base}/concepts/${encodeURIComponent(target.id)}`;
      const created = await readJson(url);
      assert(
        created.source?.id === actor.id && created.target?.id === role.id,
        'the relationship has other ends',
      );
      const directed = await operate({
        type: 'setDirected',
        target,
        directed: true,
        expected: created.version,
      });
      assert(
        directed.response.status === 200,
        `the edit answered HTTP ${directed.response.status}`,
      );
      assert((await readJson(url)).directed === true, 'the association is not directed');
      const undone = await operate(directed.json.inverse);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      assert(
        (await readJson(url)).version === created.version,
        'the undo did not give the version back',
      );
      const removed = await operate(json.inverse);
      assert(
        removed.response.status === 200,
        `the delete answered HTTP ${removed.response.status}`,
      );
      const gone = await editor.fetch(url, { signal: AbortSignal.timeout(writeBudgetMs) });
      assert(gone.status === 404, `the deleted relationship answered HTTP ${gone.status}`);
      return `create ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    'app-api gives a concept a specialization, creates an element of it, and their inverses undo them',
    async () => {
      const { model, actor, actorTarget, readJson, operate } = editedModel(context);
      // No reference model that Archi's checker accepts has a profile, and profiles are managed in
      // iteration 15: the step imports Archisurance with one.
      const profiled = /** @type {any} */ ({
        ...model,
        profiles: [
          { eClass: 'Profile', id: 'smoke-profile', name: 'Smoke', conceptType: 'BusinessActor' },
        ],
      });
      const imported = await models.importModel(
        editor,
        writeArchimateFile(profiled),
        'specializations.archimate',
      );
      assert(
        imported.response.status === 201,
        `the import answered HTTP ${imported.response.status}: ${imported.json.code ?? ''}`,
      );
      const modelBase = `${appApiUrl}/api/models/${imported.json.id}`;
      const url = `${modelBase}/concepts/${encodeURIComponent(actor.id)}`;
      const before = await readJson(url);
      assert(before.specializations.length === 0, 'the actor has a specialization already');
      const { response, json, durationMs } = await operate(
        {
          type: 'setSpecialization',
          target: actorTarget,
          profile: 'smoke-profile',
          expected: before.version,
        },
        undefined,
        modelBase,
      );
      assert(
        response.status === 200,
        `the change answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      assert(
        (await readJson(url)).specializations[0]?.id === 'smoke-profile',
        'the actor has no specialization',
      );
      const undone = await operate(json.inverse, undefined, modelBase);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      const after = await readJson(url);
      assert(after.specializations.length === 0, 'the undo left the specialization');
      assert(after.version === before.version, 'the undo did not give the version back');

      // Archi's New menu offers the specializations of the layer: the new element is named after
      // the profile and has it.
      const tree = await readJson(`${modelBase}/tree`);
      const business = tree.items.find(
        (/** @type {any} */ item) => item.folderType === 'business',
      )?.id;
      const created = await operate(
        {
          type: 'createElement',
          folder: business,
          elementType: 'BusinessActor',
          id: 'smoke-specialized',
          profile: 'smoke-profile',
        },
        undefined,
        modelBase,
      );
      assert(
        created.response.status === 200,
        `the create answered HTTP ${created.response.status}: ${created.json.code ?? ''}`,
      );
      const element = await readJson(`${modelBase}/concepts/smoke-specialized`);
      assert(element.name === 'Smoke', `the new element is named ${element.name}`);
      assert(
        element.specializations[0]?.id === 'smoke-profile',
        'the new element has no specialization',
      );
      const wrong = await operate(
        {
          type: 'createElement',
          folder: business,
          elementType: 'BusinessRole',
          id: 'smoke-wrong-specialization',
          profile: 'smoke-profile',
        },
        undefined,
        modelBase,
      );
      assert(
        wrong.response.status === 400 && wrong.json.code === 'NotApplicable',
        `a profile of another class answered HTTP ${wrong.response.status}: ${wrong.json.code ?? ''}`,
      );
      const removed = await operate(created.json.inverse, undefined, modelBase);
      assert(
        removed.response.status === 200,
        `the undo of the create answered HTTP ${removed.response.status}`,
      );
      return `change ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    'app-api duplicates a view with its contents, and its inverse deletes the copy',
    async () => {
      const { base, find, readJson, operate } = editedModel(context);
      const [view] = find('ArchimateDiagramModel').filter((candidate) =>
        JSON.stringify(candidate).includes('DiagramModelArchimateConnection'),
      );
      assert(view !== undefined, 'the model has no view with connections');
      const original = await readJson(`${base}/views/${encodeURIComponent(view.id)}`);
      const { response, json, durationMs } = await operate({
        type: 'duplicate',
        targets: [{ target: { kind: 'view', id: view.id } }],
      });
      assert(
        response.status === 200,
        `the duplicate answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      const copyId = json.versions[0]?.target.id;
      const url = `${base}/views/${encodeURIComponent(copyId)}`;
      const copy = await readJson(url);
      assert(
        copy.view.name === `${original.view.name ?? ''} (copy)`,
        `the copy is named ${copy.view.name}`,
      );
      assert(
        copy.concepts.length === original.concepts.length,
        `the copy shows ${copy.concepts.length} concepts, the original ${original.concepts.length}`,
      );
      const removed = await operate(json.inverse);
      assert(
        removed.response.status === 200,
        `the delete answered HTTP ${removed.response.status}`,
      );
      const gone = await editor.fetch(url, { signal: AbortSignal.timeout(writeBudgetMs) });
      assert(gone.status === 404, `the deleted copy answered HTTP ${gone.status}`);
      return `duplicate ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    'app-api copies the components of a view, pastes them into a new view and another model, and undoes it',
    async () => {
      const { base, model, find, readJson, operate } = editedModel(context);
      const [view] = find('ArchimateDiagramModel').filter((candidate) =>
        JSON.stringify(candidate).includes('DiagramModelArchimateConnection'),
      );
      assert(view !== undefined, 'the model has no view with connections');
      const original = await readJson(`${base}/views/${encodeURIComponent(view.id)}`);
      const count = (/** @type {any} */ container) => {
        let total = 0;
        const visit = (/** @type {any} */ item) => {
          total++;
          (item.sourceConnections ?? []).forEach(visit);
          (item.children ?? []).forEach(visit);
        };
        (container.children ?? []).forEach(visit);
        return total;
      };
      const snapshotResponse = await editor.fetch(
        `${base}/views/${encodeURIComponent(view.id)}/snapshot`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            components: original.view.children.map((/** @type {any} */ child) => child.id),
          }),
          signal: AbortSignal.timeout(writeBudgetMs),
        },
      );
      assert(snapshotResponse.ok, `the snapshot answered HTTP ${snapshotResponse.status}`);
      const snapshot = await snapshotResponse.json();
      // The bound of ADR-0011: the reads of the view, plus one for what the concepts hold.
      const viewRead = await editor.fetch(`${base}/views/${encodeURIComponent(view.id)}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      await viewRead.arrayBuffer();
      const snapshotCalls = reportedCalls(snapshotResponse);
      assert(
        snapshotCalls <= reportedCalls(viewRead) + 1,
        `the snapshot took ${snapshotCalls} calls, more than the view read and one`,
      );
      const views = /** @type {any} */ (model.folders.find((folder) => folder.type === 'diagrams'));

      /**
       * Pastes into a new view of a model, and answers the view read after it.
       * @param {string} modelBase
       * @param {string} folder
       */
      async function pasteInto(modelBase, folder) {
        const created = await operate(
          { type: 'createView', folder, viewType: 'ArchimateDiagramModel', name: 'Smoke paste' },
          undefined,
          modelBase,
        );
        assert(
          created.response.status === 200,
          `the new view answered HTTP ${created.response.status}`,
        );
        const target = created.json.versions[0]?.target.id;
        const pasted = await operate(
          { type: 'paste', view: target, snapshot, offset: { x: 10, y: 10 } },
          undefined,
          modelBase,
        );
        assert(
          pasted.response.status === 200,
          `the paste answered HTTP ${pasted.response.status}: ${pasted.json.code ?? ''}`,
        );
        const after = await readJson(`${modelBase}/views/${encodeURIComponent(target)}`);
        assert(
          count(after.view) === count(original.view),
          `the paste added ${count(after.view)} components, the original has ${count(original.view)}`,
        );
        assert(
          pasted.json.pasted?.length === original.view.children.length,
          `the paste names ${pasted.json.pasted?.length ?? 0} top-level objects`,
        );
        return { target, after, pasted, created };
      }

      // Into a new view of the model: references to the same concepts.
      const same = await pasteInto(base, views.id);
      const shown = new Set(original.concepts.map((/** @type {any} */ item) => item.id));
      assert(
        same.after.concepts.every((/** @type {any} */ item) => shown.has(item.id)),
        'a paste into a new view of the model copied concepts',
      );
      const undone = await operate(same.pasted.json.inverse);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      const emptied = await readJson(`${base}/views/${encodeURIComponent(same.target)}`);
      assert(count(emptied.view) === 0, 'the undo of the paste left components');
      await operate(same.created.json.inverse);

      // Into another model: copies with new IDs.
      const imported = await models.importModel(
        editor,
        writeArchimateFile(model),
        'paste-target.archimate',
      );
      assert(
        imported.response.status === 201,
        `the import answered HTTP ${imported.response.status}`,
      );
      // The suite deletes the imported model at its end.
      const otherBase = `${appApiUrl}/api/models/${imported.json.id}`;
      const other = await pasteInto(otherBase, views.id);
      assert(
        other.after.concepts.every((/** @type {any} */ item) => !shown.has(item.id)),
        'a paste into another model kept the IDs of the concepts',
      );
      return `paste ${Math.round(same.pasted.durationMs)} ms, into another model ${Math.round(other.pasted.durationMs)} ms`;
    },
  );

  await step(
    'app-api generates a view for an element, laid out without overlap, and its inverse deletes it',
    async () => {
      const { base, actor, readJson, operate } = editedModel(context);
      const { response, json, durationMs } = await operate({
        type: 'generateView',
        elements: [actor.id],
        viewpoint: '',
        name: 'Smoke generated view',
        allConnections: true,
      });
      assert(
        response.status === 200,
        `the generated view answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      const viewId = json.versions[0]?.target.id;
      const url = `${base}/views/${encodeURIComponent(viewId)}`;
      const generated = await readJson(url);
      const objects = generated.view.children ?? [];
      assert(objects.length > 1, `the generated view shows ${objects.length} objects`);
      for (const [index, a] of objects.entries()) {
        for (const b of objects.slice(index + 1)) {
          const [p, q] = [a.bounds, b.bounds];
          const overlap =
            p.x < q.x + q.width &&
            q.x < p.x + p.width &&
            p.y < q.y + q.height &&
            q.y < p.y + p.height;
          assert(!overlap, `${a.id} and ${b.id} overlap`);
        }
      }
      const removed = await operate(json.inverse);
      assert(removed.response.status === 200, `the undo answered HTTP ${removed.response.status}`);
      const gone = await editor.fetch(url, { signal: AbortSignal.timeout(writeBudgetMs) });
      assert(gone.status === 404, `the deleted view answered HTTP ${gone.status}`);
      return `generateView of ${objects.length} objects ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    'app-api applies a compound of renames in one edit, and its inverse undoes it',
    async () => {
      const { base, find, readJson, operate } = editedModel(context);
      const targets = find('BusinessActor')
        .slice(0, 3)
        .map((item) => ({ kind: 'concept', id: item.id }));
      const urls = targets.map((target) => `${base}/concepts/${encodeURIComponent(target.id)}`);
      const before = await Promise.all(urls.map((url) => readJson(url)));
      const { response, json, durationMs } = await operate({
        type: 'compound',
        operations: targets.map((target, index) => ({
          type: 'rename',
          target,
          name: `Compound ${index}`,
          expected: before[index].version,
        })),
      });
      assert(
        response.status === 200,
        `the compound answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      assert(
        json.lastChange?.operation === 'compound',
        'the last change does not name the compound',
      );
      const renamed = await Promise.all(urls.map((url) => readJson(url)));
      assert(
        renamed.every((item, index) => item.name === `Compound ${index}`),
        'not every concept is renamed',
      );
      const undone = await operate(json.inverse);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      const after = await Promise.all(urls.map((url) => readJson(url)));
      assert(
        after.every((item, index) => item.version === before[index].version),
        'the undo did not give every version back',
      );
      return `${targets.length} renames in ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    'two edits at the same moment: one of the same version wins, the other gets 409',
    async () => {
      const { base, find, actorTarget, concept, readJson, operate } = editedModel(context);
      const before = await concept();
      const responses = await Promise.all(
        ['Left', 'Right'].map((name) =>
          operate({ type: 'rename', target: actorTarget, name, expected: before.version }),
        ),
      );
      const statuses = responses.map(({ response }) => response.status).sort();
      assert(
        statuses[0] === 200 && statuses[1] === 409,
        `the two edits answered HTTP ${statuses.join(' and ')}`,
      );
      const winner = responses.find(({ response }) => response.status === 200);
      const loser = responses.find(({ response }) => response.status === 409);
      assert(
        loser?.json.code === 'ConflictingChange',
        `the other edit answered ${loser?.json.code}`,
      );
      const undone = await operate(winner?.json.inverse);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      assert(
        (await concept()).version === before.version,
        'the undo did not give the version back',
      );

      // Edits of different objects both go through, although both replace the model's last change.
      const [other] = find('BusinessRole');
      const otherUrl = `${base}/concepts/${encodeURIComponent(other.id)}`;
      const otherBefore = await readJson(otherUrl);
      const both = await Promise.all([
        operate({ type: 'rename', target: actorTarget, name: 'At once', expected: before.version }),
        operate({
          type: 'rename',
          target: { kind: 'concept', id: other.id },
          name: 'At once',
          expected: otherBefore.version,
        }),
      ]);
      assert(
        both.every(({ response }) => response.status === 200),
        `edits of two objects answered HTTP ${both.map(({ response }) => response.status).join(' and ')}`,
      );
      for (const { json } of both) {
        const reverted = await operate(json.inverse);
        assert(
          reverted.response.status === 200,
          `an undo answered HTTP ${reverted.response.status}`,
        );
      }
      return `HTTP ${statuses.join(' and ')}; two objects at once both 200`;
    },
  );

  await step(
    'app-api refuses an operation whose objects nest deeper than a model file may, with 400',
    async () => {
      const { base, find } = editedModel(context);
      // A restore of a group with five thousand groups inside one another, some hundred
      // kilobytes: it overflowed the stack of the walks over the model and answered 500 (issue
      // #294). As text, since a serialiser may refuse to write what nests this deep.
      const [view] = find('ArchimateDiagramModel');
      assert(view !== undefined, 'the model has no ArchiMate view');
      const depth = 5000;
      let object = '';
      for (let level = 1; level <= depth; level++) {
        object +=
          `{"eClass":"DiagramModelGroup","id":"smoke-nested-${level}","name":"G",` +
          '"bounds":{"eClass":"Bounds","x":1,"y":1,"width":10,"height":10},"children":[';
      }
      object += ']}'.repeat(depth);
      const response = await editor.fetch(`${base}/operations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body:
          '{"dryRun":true,"operation":{"type":"restore",' +
          '"targets":[{"kind":"component","id":"smoke-nested-1"}],' +
          `"objects":[{"container":{"kind":"view","id":${JSON.stringify(view.id)}},` +
          `"object":${object}}],"targetPositions":{}}}`,
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const json = /** @type {any} */ (await response.json());
      assert(
        response.status === 400 && json.code === 'InvalidObject',
        `the operation answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      return json.message;
    },
  );

  await step(
    'app-api sets the viewpoint of a view to an installed one, and refuses one that is not',
    async () => {
      const { base, find, readJson, operate } = editedModel(context);
      const [view] = find('ArchimateDiagramModel');
      assert(view !== undefined, 'the model has no ArchiMate view');
      const target = { kind: 'view', id: view.id };
      const url = `${base}/views/${encodeURIComponent(view.id)}`;
      const before = await readJson(url);
      const unknown = await operate({
        type: 'setViewpoint',
        target,
        viewpoint: 'no-such-viewpoint',
        expected: before.version,
      });
      assert(
        unknown.response.status === 400 && unknown.json.code === 'UnknownViewpoint',
        `an unknown viewpoint answered HTTP ${unknown.response.status}: ${unknown.json.code ?? ''}`,
      );
      const viewpoint = before.view.viewpoint === 'layered' ? 'motivation' : 'layered';
      const { response, json, durationMs } = await operate({
        type: 'setViewpoint',
        target,
        viewpoint,
        expected: before.version,
      });
      assert(response.status === 200, `the change answered HTTP ${response.status}`);
      const changed = await readJson(url);
      assert(changed.view.viewpoint === viewpoint, `the view has ${changed.view.viewpoint}`);
      const undone = await operate(json.inverse);
      assert(undone.response.status === 200, `the undo answered HTTP ${undone.response.status}`);
      const after = await readJson(url);
      assert(after.version === before.version, 'the undo did not give the version back');
      return `change ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    'app-api answers the versions of a selection as the read models do, and the values of a key',
    async () => {
      const { base, find, actor, actorTarget, concept, readJson, operate } = editedModel(context);
      const tree = await readJson(`${base}/tree`);
      const folder = tree.items.find((/** @type {any} */ item) => item.folderType === 'business');
      const [view] = find('ArchimateDiagramModel');
      const expected = new Map([
        [actor.id, (await concept()).version],
        [folder.id, (await readJson(`${base}/tree/${encodeURIComponent(folder.id)}`)).version],
        [view.id, (await readJson(`${base}/views/${encodeURIComponent(view.id)}`)).version],
      ]);
      const ids = [...expected.keys(), 'smoke-missing'];
      const versions = await readJson(
        `${base}/versions?${ids.map((id) => `ids=${encodeURIComponent(id)}`).join('&')}`,
      );
      for (const [id, version] of expected) {
        const item = versions.items.find((/** @type {any} */ each) => each.target.id === id);
        assert(item?.version === version, `the version of ${id} differs from its read model`);
      }
      assert(
        versions.missing.length === 1 && versions.missing[0] === 'smoke-missing',
        `missing: ${JSON.stringify(versions.missing)}`,
      );

      const add = async (/** @type {string} */ value) => {
        const { response } = await operate({
          type: 'addProperty',
          target: actorTarget,
          key: 'smoke-colour',
          value,
          expected: (await concept()).version,
        });
        assert(response.status === 200, `the property answered HTTP ${response.status}`);
      };
      const start = await concept();
      await add('red');
      await add('Blue');
      await add('red');
      const values = await readJson(`${base}/property-values?key=smoke-colour`);
      assert(
        JSON.stringify(values.values) === JSON.stringify(['Blue', 'red']),
        `the values are ${JSON.stringify(values.values)}`,
      );
      const { response } = await operate({
        type: 'setProperties',
        target: actorTarget,
        properties: start.properties,
        expected: (await concept()).version,
      });
      assert(response.status === 200, `the reset answered HTTP ${response.status}`);
      assert((await concept()).version === start.version, 'the reset left the properties');
    },
  );

  await step(
    'app-api versions diagram components, renames a group and edits its properties, and refuses what a concept takes from it',
    async () => {
      const { base, readJson, operate } = editedModel(context);
      // The "Goal and Principle View" of Archisurance: a group with diagram objects in it.
      const viewId = '16fe3cf9';
      const groupTarget = { kind: 'component', id: 'ecc8b6ec' };
      const objectTarget = { kind: 'component', id: '859942c2' };
      const view = () => readJson(`${base}/views/${viewId}`);
      const start = await view();
      const groupVersion = start.versions[groupTarget.id];
      assert(typeof groupVersion === 'string', 'the view read lacks the version of the group');
      assert(
        typeof start.versions[objectTarget.id] === 'string',
        'the view read lacks the version of a diagram object',
      );
      const byId = await readJson(
        `${base}/versions?ids=${groupTarget.id}&ids=${objectTarget.id}&ids=nope`,
      );
      assert(
        byId.items.length === 2 &&
          byId.items[0].target.kind === 'component' &&
          byId.items[0].version === groupVersion &&
          byId.missing.length === 1,
        'the versions route answers components differently from the view read',
      );

      /** @type {any[]} */
      const inverses = [];
      const apply = async (/** @type {any} */ operation) => {
        const { response, json } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
        inverses.unshift(json.inverse);
        return json;
      };
      const renamed = await apply({
        type: 'rename',
        target: groupTarget,
        name: 'Smoke goals',
        expected: groupVersion,
      });
      const afterRename = await view();
      assert(
        afterRename.version === start.version,
        "a rename of a group changed the view's version",
      );
      assert(
        afterRename.versions[groupTarget.id] === renamed.versions[0].version,
        'the view read does not answer the new version of the group',
      );
      await apply({
        type: 'addProperty',
        target: groupTarget,
        key: 'smoke',
        value: 'yes',
        expected: afterRename.versions[groupTarget.id],
      });
      await apply({
        type: 'setDocumentation',
        target: groupTarget,
        documentation: 'Smoke',
        expected: (await view()).versions[groupTarget.id],
      });

      for (const [operation, code] of /** @type {[any, string][]} */ ([
        [
          {
            type: 'rename',
            target: objectTarget,
            name: 'Other',
            expected: start.versions[objectTarget.id],
          },
          'NotApplicable',
        ],
        [
          {
            type: 'addProperty',
            target: objectTarget,
            key: 'smoke',
            value: 'yes',
            expected: start.versions[objectTarget.id],
          },
          'NotApplicable',
        ],
        [
          { type: 'rename', target: groupTarget, name: 'Stale', expected: groupVersion },
          'ConflictingChange',
        ],
      ])) {
        const { response, json } = await operate(operation);
        assert(
          json.code === code,
          `${operation.type} on a component answered ${json.code ?? response.status} instead of ${code}`,
        );
      }

      for (const inverse of inverses) {
        const { response } = await operate(inverse);
        assert(
          response.status === 200,
          `the inverse ${inverse.type} answered HTTP ${response.status}`,
        );
      }
      const end = await view();
      assert(
        end.versions[groupTarget.id] === groupVersion && end.version === start.version,
        'the inverses did not bring the group back to its version',
      );
      return `${inverses.length} operations on a group and their inverses`;
    },
  );

  await step(
    'app-api adds an object to a view, moves, resizes, nests, reorders, and deletes it, and undoes it all',
    async () => {
      const { base, actor, readJson, operate } = editedModel(context);
      // The "Goal and Principle View" of Archisurance, with its first group.
      const viewId = '16fe3cf9';
      const groupId = 'ecc8b6ec';
      const objectTarget = { kind: 'component', id: 'smoke-object' };
      const view = () => readJson(`${base}/views/${viewId}`);
      const start = await view();
      /** @type {string[]} */
      const timings = [];
      /** @type {any[]} */
      const inverses = [];
      const apply = async (/** @type {any} */ operation) => {
        const { response, json, durationMs } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
        timings.push(`${operation.type} ${Math.round(durationMs)} ms`);
        inverses.unshift(json.inverse);
        return json;
      };
      const versionOfObject = async () => (await view()).versions[objectTarget.id];
      const added = await apply({
        type: 'addComponents',
        components: [
          {
            container: { kind: 'view', id: viewId },
            object: {
              eClass: 'DiagramModelArchimateObject',
              id: objectTarget.id,
              archimateElement: actor.id,
              bounds: { x: 500, y: 500, width: 120, height: 55 },
            },
          },
        ],
      });
      assert(
        added.versions.length === 1 && (await versionOfObject()) === added.versions[0].version,
        'the view read does not answer the version of the added object',
      );
      await apply({
        type: 'setBounds',
        changes: [
          {
            target: objectTarget,
            expected: await versionOfObject(),
            bounds: { x: 520, y: 510, width: 160, height: 60 },
          },
        ],
      });
      await apply({
        type: 'reparentComponents',
        moves: [
          {
            target: objectTarget,
            expected: await versionOfObject(),
            container: { kind: 'component', id: groupId },
            bounds: { x: 20, y: 130, width: 160, height: 60 },
          },
        ],
      });
      await apply({
        type: 'reorderComponents',
        changes: [{ target: objectTarget, expected: await versionOfObject(), position: 9 }],
      });
      const nested = await view();
      const group = nested.view.children.find((/** @type {any} */ child) => child.id === groupId);
      assert(
        group?.children?.at(-1)?.id === objectTarget.id,
        'the object is not the last child of the group',
      );
      const { json: dryRun } = await operate(
        { type: 'delete', targets: [{ target: objectTarget, expected: await versionOfObject() }] },
        true,
      );
      assert(
        dryRun.impact?.components?.some(
          (/** @type {any} */ component) => component.id === objectTarget.id,
        ) === true,
        'the dry run of a delete from the view does not report the object',
      );
      await apply({
        type: 'delete',
        targets: [{ target: objectTarget, expected: await versionOfObject() }],
      });
      assert(
        (await versionOfObject()) === undefined,
        'the object is still in the view after its delete',
      );
      for (const inverse of inverses) {
        const { response, json } = await operate(inverse);
        assert(
          response.status === 200,
          `the inverse ${inverse.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
      }
      const end = await view();
      assert(
        end.version === start.version &&
          end.versions[objectTarget.id] === undefined &&
          JSON.stringify(end.view) === JSON.stringify(start.view),
        'the inverses did not bring the view back to what it was',
      );
      return timings.join(', ');
    },
  );

  await step(
    'app-api draws connections: a new relationship with its connection, plain and circular connections, bendpoints, and Manhattan routing, and undoes it all',
    async () => {
      const { base, readJson, operate } = editedModel(context);
      // The "Goal and Principle View" of Archisurance, with two of its goals.
      const viewId = '16fe3cf9';
      const goal = { object: '859942c2', element: 'f5674126' };
      const secondGoal = { object: 'da42643d', element: '3938617c' };
      const view = () => readJson(`${base}/views/${viewId}`);
      const start = await view();
      /** @type {string[]} */
      const timings = [];
      /** @type {any[]} */
      const inverses = [];
      const apply = async (/** @type {any} */ operation) => {
        const { response, json, durationMs } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
        timings.push(`${operation.type} ${Math.round(durationMs)} ms`);
        inverses.unshift(json.inverse);
        return json;
      };
      const versionOf = async (/** @type {string} */ id) => (await view()).versions[id];
      // A new relationship with its connection, as the palette's relationship tools create them.
      await apply({
        type: 'compound',
        operations: [
          {
            type: 'createRelationship',
            relationshipType: 'AssociationRelationship',
            source: goal.element,
            target: secondGoal.element,
            id: 'smoke-relationship',
          },
          {
            type: 'addComponents',
            components: [
              {
                container: { kind: 'component', id: goal.object },
                object: {
                  eClass: 'DiagramModelArchimateConnection',
                  id: 'smoke-connection',
                  archimateRelationship: 'smoke-relationship',
                  source: goal.object,
                  target: secondGoal.object,
                },
              },
            ],
          },
        ],
      });
      // A note with a plain connection to the second goal, after the connection that ends there,
      // and a circular one with the three bendpoints of a new one (185 × 80: 111 and 60).
      await apply({
        type: 'addComponents',
        components: [
          {
            container: { kind: 'view', id: viewId },
            object: {
              eClass: 'DiagramModelNote',
              id: 'smoke-note',
              content: 'Smoke',
              bounds: { x: 700, y: 20, width: 185, height: 80 },
            },
          },
          {
            container: { kind: 'component', id: 'smoke-note' },
            object: {
              eClass: 'DiagramModelConnection',
              id: 'smoke-plain',
              source: 'smoke-note',
              target: secondGoal.object,
            },
          },
          {
            container: { kind: 'component', id: 'smoke-note' },
            object: {
              eClass: 'DiagramModelConnection',
              id: 'smoke-loop',
              source: 'smoke-note',
              target: 'smoke-note',
              bendpoints: [
                [0, 60],
                [111, 60],
                [111, 0],
              ].map(([x, y]) => ({
                eClass: 'DiagramModelBendpoint',
                startX: x,
                startY: y,
                endX: x,
                endY: y,
              })),
            },
          },
        ],
      });
      const drawn = await view();
      const targetOf = drawn.view.children.find(
        (/** @type {any} */ child) => child.id === secondGoal.object,
      );
      const groupOf = drawn.view.children.find((/** @type {any} */ child) =>
        child.children?.some((/** @type {any} */ nested) => nested.id === secondGoal.object),
      );
      const shown =
        targetOf ??
        groupOf?.children.find((/** @type {any} */ child) => child.id === secondGoal.object);
      assert(
        JSON.stringify(shown?.targetConnections) ===
          JSON.stringify(['smoke-connection', 'smoke-plain']),
        `the connections that end at the second goal are ${JSON.stringify(shown?.targetConnections)}`,
      );
      const { response: refused, json: refusal } = await operate({
        type: 'addComponents',
        components: [
          {
            container: { kind: 'component', id: goal.object },
            object: {
              eClass: 'DiagramModelConnection',
              id: 'smoke-refused',
              source: goal.object,
              target: secondGoal.object,
            },
          },
        ],
      });
      assert(
        refused.status === 400 && refusal.code === 'InvalidConnection',
        `a plain connection between two goals answered HTTP ${refused.status}: ${refusal.code ?? ''}`,
      );
      await apply({
        type: 'setBendpoints',
        changes: [
          {
            target: { kind: 'component', id: 'smoke-connection' },
            expected: await versionOf('smoke-connection'),
            bendpoints: [{ startX: 40, startY: -30, endX: -60, endY: 20 }],
          },
        ],
      });
      const { response: stale } = await operate({
        type: 'setBendpoints',
        changes: [
          {
            target: { kind: 'component', id: 'smoke-connection' },
            expected: drawn.versions['smoke-connection'],
            bendpoints: [],
          },
        ],
      });
      assert(stale.status === 409, `a stale bendpoint edit answered HTTP ${stale.status}`);
      await apply({
        type: 'setConnectionRouter',
        target: { kind: 'view', id: viewId },
        connectionRouterType: 2,
        expected: (await view()).version,
      });
      assert((await view()).view.connectionRouterType === 2, 'the view is not routed Manhattan');
      for (const inverse of inverses) {
        const { response, json } = await operate(inverse);
        assert(
          response.status === 200,
          `the inverse ${inverse.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
      }
      const end = await view();
      assert(
        end.version === start.version && JSON.stringify(end.view) === JSON.stringify(start.view),
        'the inverses did not bring the view back to what it was',
      );
      return timings.join(', ');
    },
  );

  await step(
    'app-api reconnects a connection across views, turns a relationship round, sets the ARM settings, and undoes it all',
    async () => {
      const { base, readJson, operate } = editedModel(context);
      // The "Goal and Principle View" of Archisurance, with three of its goals, and a new view
      // that shows the first two only.
      const viewId = '16fe3cf9';
      const goal = { object: '859942c2', element: 'f5674126' };
      const secondGoal = { object: 'da42643d', element: '3938617c' };
      const thirdGoal = { object: '84fa8477' };
      const view = (id = viewId) => readJson(`${base}/views/${id}`);
      const start = await view();
      const startModel = await readJson(base);
      const tree = await readJson(`${base}/tree`);
      const viewsFolder = tree.items.find(
        (/** @type {any} */ item) => item.folderType === 'diagrams',
      )?.id;
      /** @type {string[]} */
      const timings = [];
      /** @type {any[]} */
      const inverses = [];
      const apply = async (/** @type {any} */ operation) => {
        const { response, json, durationMs } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
        timings.push(`${operation.type} ${Math.round(durationMs)} ms`);
        inverses.unshift(json.inverse);
        return json;
      };
      await apply({
        type: 'compound',
        operations: [
          {
            type: 'createRelationship',
            relationshipType: 'AssociationRelationship',
            source: goal.element,
            target: secondGoal.element,
            id: 'smoke-r',
          },
          {
            type: 'addComponents',
            components: [
              {
                container: { kind: 'component', id: goal.object },
                object: {
                  eClass: 'DiagramModelArchimateConnection',
                  id: 'smoke-r-here',
                  archimateRelationship: 'smoke-r',
                  source: goal.object,
                  target: secondGoal.object,
                },
              },
            ],
          },
          {
            type: 'createView',
            folder: viewsFolder,
            viewType: 'ArchimateDiagramModel',
            id: 'smoke-other-view',
          },
          {
            type: 'addComponents',
            components: [
              ['smoke-goal', goal.element, 20],
              ['smoke-second', secondGoal.element, 220],
            ]
              .map(
                ([id, element, x]) =>
                  /** @type {any} */ ({
                    container: { kind: 'view', id: 'smoke-other-view' },
                    object: {
                      eClass: 'DiagramModelArchimateObject',
                      id,
                      archimateElement: element,
                      bounds: { x, y: 20, width: 120, height: 55 },
                    },
                  }),
              )
              .concat([
                {
                  container: { kind: 'component', id: 'smoke-goal' },
                  object: {
                    eClass: 'DiagramModelArchimateConnection',
                    id: 'smoke-r-there',
                    archimateRelationship: 'smoke-r',
                    source: 'smoke-goal',
                    target: 'smoke-second',
                  },
                },
              ]),
          },
        ],
      });
      const reconnect = {
        type: 'reconnect',
        target: { kind: 'component', id: 'smoke-r-here' },
        expected: (await view()).versions['smoke-r-here'],
        end: 'target',
        component: thirdGoal.object,
      };
      const { json: dryRun } = await operate(reconnect, true);
      assert(
        JSON.stringify(dryRun.affectedViews) === JSON.stringify(['smoke-other-view']),
        `the dry run of the reconnect names ${JSON.stringify(dryRun.affectedViews)}`,
      );
      await apply(reconnect);
      const other = await view('smoke-other-view');
      assert(
        !JSON.stringify(other.view).includes('smoke-r-there'),
        'the connection stays in the view that does not show the new end',
      );
      await apply({
        type: 'invertRelationships',
        targets: [
          {
            target: { kind: 'concept', id: 'smoke-r' },
            expected: (await readJson(`${base}/concepts/smoke-r`)).version,
          },
        ],
      });
      const inverted = await readJson(`${base}/concepts/smoke-r`);
      assert(
        inverted.source?.id !== goal.element && inverted.target?.id === goal.element,
        'the relationship is not turned round',
      );
      const model = await readJson(base);
      await apply({
        type: 'setArmSettings',
        settings: { ...model.arm, hiddenRelationsTypes: ['CompositionRelationship'] },
        expected: model.version,
      });
      assert(
        JSON.stringify((await readJson(base)).arm.hiddenRelationsTypes) ===
          JSON.stringify(['CompositionRelationship']),
        'the model does not answer its new ARM settings',
      );
      for (const inverse of inverses) {
        const { response, json } = await operate(inverse);
        assert(
          response.status === 200,
          `the inverse ${inverse.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
      }
      const end = await view();
      const endModel = await readJson(base);
      assert(
        end.version === start.version &&
          JSON.stringify(end.view) === JSON.stringify(start.view) &&
          JSON.stringify(endModel.arm) === JSON.stringify(startModel.arm),
        'the inverses did not bring the view and the model back to what they were',
      );
      return timings.join(', ');
    },
  );

  await step(
    'app-api formats components, sets a label expression and the appearance defaults, and undoes it all',
    async () => {
      const { base, importsAgain, readJson, operate } = editedModel(context);
      // The "Goal and Principle View" of Archisurance, with its first group and two of its goals.
      const viewId = '16fe3cf9';
      const group = 'ecc8b6ec';
      const goal = '859942c2';
      const secondGoal = 'da42643d';
      const view = () => readJson(`${base}/views/${viewId}`);
      const start = await view();
      const startModel = await readJson(base);
      /** @type {string[]} */
      const timings = [];
      /** @type {any[]} */
      const inverses = [];
      const apply = async (/** @type {any} */ operation) => {
        const { response, json, durationMs } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
        timings.push(`${operation.type} ${Math.round(durationMs)} ms`);
        inverses.unshift(json.inverse);
        return json;
      };
      const component = (/** @type {string} */ id) => ({ kind: 'component', id });
      const feature = (/** @type {any} */ object, /** @type {string} */ name) =>
        object.features?.find((/** @type {any} */ candidate) => candidate.name === name)?.value;
      const find = (/** @type {any} */ content, /** @type {string} */ id) => {
        /** @type {any} */
        let found;
        const visit = (/** @type {any} */ object) => {
          for (const child of [...(object.children ?? []), ...(object.sourceConnections ?? [])]) {
            if (child.id === id) {
              found = child;
            }
            visit(child);
          }
        };
        visit(content.view);
        return found;
      };

      await apply({
        type: 'setFormat',
        target: component(goal),
        formats: {
          fillColor: '#ABCDEF',
          gradient: 0,
          deriveElementLineColor: false,
          lineColor: '#123456',
          font: '1|Arial|11.0|1|',
          figure: 1,
          textPosition: 2,
        },
        expected: start.versions[goal],
      });
      const formatted = await view();
      await apply({
        type: 'compound',
        operations: [goal, secondGoal].map((id) => ({
          type: 'setFormat',
          target: component(id),
          formats: { fontColor: '#ff0000' },
          expected: formatted.versions[id],
        })),
      });
      await apply({
        type: 'setLabelExpression',
        target: component(secondGoal),
        expression: '${name} (${type})',
        expected: (await view()).versions[secondGoal],
      });
      const shown = await view();
      const goalObject = find(shown, goal);
      assert(
        goalObject?.fillColor === '#abcdef' &&
          goalObject.type === 1 &&
          goalObject.fontColor === '#ff0000' &&
          feature(goalObject, 'gradient') === '0',
        'the view does not show the new formats',
      );
      assert(
        typeof shown.labels?.[secondGoal] === 'string' && shown.labels[secondGoal].endsWith(')'),
        'the view does not render the new label expression',
      );

      // What the Label and Image tabs read.
      const preview = await readJson(
        `${base}/views/${viewId}/label-preview?component=${goal}&expression=${encodeURIComponent('[${name}]')}`,
      );
      assert(
        typeof preview.text === 'string' && preview.text.startsWith('['),
        `the label preview answered ${JSON.stringify(preview)}`,
      );
      const images = await readJson(`${base}/images`);
      assert(Array.isArray(images.items), 'the images of the model are not a list');
      // A folder's expression, previewed for its first item: the Actors of the Business folder.
      const business = (await readJson(`${base}/tree`)).items.find(
        (/** @type {any} */ item) => item.folderType === 'business',
      );
      const actors = (await readJson(`${base}/tree/${business.id}`)).items.find(
        (/** @type {any} */ item) => item.label === 'Actors',
      );
      const folderPreview = await readJson(
        `${base}/tree/${actors.id}/label-preview?expression=${encodeURIComponent('${name}!')}`,
      );
      assert(
        typeof folderPreview.text === 'string' &&
          folderPreview.text === `${folderPreview.object?.name ?? ''}!`,
        `the folder's label preview answered ${JSON.stringify(folderPreview)}`,
      );

      // What a component does not have, and what a format does not take.
      for (const [formats, id, code] of /** @type {[any, string, string][]} */ ([
        [{ connectionStyle: 2 }, goal, 'NotApplicable'],
        [{ iconColor: null }, group, 'NotApplicable'],
        [{ font: 'Arial' }, goal, 'InvalidFormat'],
        [{ imagePath: 'images/missing.png' }, goal, 'ObjectNotFound'],
      ])) {
        const { response, json } = await operate({
          type: 'setFormat',
          target: component(id),
          formats,
          expected: (await view()).versions[id],
        });
        assert(
          json.code === code,
          `setFormat ${JSON.stringify(formats)} answered HTTP ${response.status} ${json.code ?? ''}`,
        );
      }

      const model = await readJson(base);
      await apply({
        type: 'setAppearanceDefaults',
        defaults: {
          ...model.appearance,
          fillColours: { BusinessActor: '#eeeeee' },
          figures: { Goal: 1 },
          deriveElementLineColours: false,
        },
        expected: model.version,
      });
      const withDefaults = await readJson(base);
      assert(
        withDefaults.appearance.fillColours.BusinessActor === '#eeeeee' &&
          withDefaults.appearance.figures.Goal === 1 &&
          withDefaults.appearance.deriveElementLineColours === false,
        'the model does not answer its new appearance defaults',
      );

      // The model with the formats exports as a file that Archi's checker accepts.
      const exported = await editor.fetch(`${base}/export`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(exported.ok, `the export answered HTTP ${exported.status}`);
      const withFormats = await exported.arrayBuffer();
      load(new Uint8Array(withFormats));
      await importsAgain(withFormats, 'with the formats');

      for (const inverse of inverses) {
        const { response, json } = await operate(inverse);
        assert(
          response.status === 200,
          `the inverse ${inverse.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
      }
      const end = await view();
      const endModel = await readJson(base);
      assert(
        end.version === start.version &&
          JSON.stringify(end.view) === JSON.stringify(start.view) &&
          JSON.stringify(endModel.appearance) === JSON.stringify(startModel.appearance),
        'the inverses did not bring the view and the model back to what they were',
      );
      return timings.join(', ');
    },
  );

  await step(
    'app-api renames and deletes property keys across the model, and the inverse sets the lists back',
    async () => {
      const { base, find, actorTarget, readJson, operate } = editedModel(context);
      /** @type {string[]} */
      const timings = [];
      const ok = async (/** @type {any} */ operation) => {
        const { response, json, durationMs } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''} ${json.message ?? ''}`,
        );
        timings.push(`${operation.type} ${Math.round(durationMs)} ms`);
        return json;
      };
      const usage = async () => (await readJson(`${base}/property-key-usage`)).items;
      const countOf = (/** @type {any} */ items, /** @type {string} */ key) =>
        items.find((/** @type {any} */ item) => item.key === key)?.count ?? 0;
      const [, other] = find('BusinessActor');
      const otherTarget = { kind: 'concept', id: other.id };
      // A compound expects the versions read before it, so each object takes one property.
      const [role] = find('BusinessRole');
      const roleTarget = { kind: 'concept', id: role.id };
      const versionOf = async (/** @type {any} */ target) =>
        (await readJson(`${base}/concepts/${encodeURIComponent(target.id)}`)).version;
      const added = await ok({
        type: 'compound',
        operations: [
          {
            type: 'addProperty',
            target: actorTarget,
            key: 'smoke-owner',
            value: 'one',
            expected: await versionOf(actorTarget),
          },
          {
            type: 'addProperty',
            target: otherTarget,
            key: 'smoke-owner',
            value: 'two',
            expected: await versionOf(otherTarget),
          },
          {
            type: 'addProperty',
            target: roleTarget,
            key: 'smoke-status',
            value: 'draft',
            expected: await versionOf(roleTarget),
          },
        ],
      });
      const renamed = await ok({
        type: 'changePropertyKeys',
        renames: [{ key: 'smoke-owner', newKey: 'smoke-responsible' }],
        deletes: ['smoke-status'],
      });
      const after = await usage();
      assert(
        countOf(after, 'smoke-responsible') === 2 &&
          countOf(after, 'smoke-owner') === 0 &&
          countOf(after, 'smoke-status') === 0 &&
          renamed.versions.length === 3,
        `the change of keys left ${JSON.stringify(after.filter((/** @type {any} */ item) => item.key.startsWith('smoke')))}`,
      );
      await ok(renamed.inverse);
      const back = await usage();
      assert(
        countOf(back, 'smoke-owner') === 2 && countOf(back, 'smoke-status') === 1,
        'the inverse did not set the lists back',
      );
      await ok(added.inverse);
      const left = await usage();
      assert(
        countOf(left, 'smoke-owner') === 0 && countOf(left, 'smoke-status') === 0,
        'the properties of the step are left',
      );
      return timings.join(', ');
    },
  );

  await step(
    'app-api manages specializations: creates one, renames it, gives it to a concept, refuses what Archi refuses, deletes it, and undoes',
    async () => {
      const { base, actor, actorTarget, concept, readJson, operate } = editedModel(context);
      /** @type {string[]} */
      const timings = [];
      const ok = async (/** @type {any} */ operation) => {
        const { response, json, durationMs } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''} ${json.message ?? ''}`,
        );
        timings.push(`${operation.type} ${Math.round(durationMs)} ms`);
        return json;
      };
      const refused = async (/** @type {any} */ operation, /** @type {string} */ code) => {
        const { response, json } = await operate(operation);
        assert(
          response.status === 400 && json.code === code,
          `${operation.type} answered HTTP ${response.status} ${json.code ?? ''}, not 400 ${code}`,
        );
      };
      const profiles = async () => (await readJson(`${base}/profiles`)).items;
      const target = { kind: 'profile', id: 'smoke-profile' };
      const startActor = (await concept()).version;
      const startCount = (await profiles()).length;

      const created = await ok({
        type: 'createProfile',
        id: target.id,
        name: 'Customer',
        conceptType: actor.eClass,
      });
      await refused(
        { type: 'createProfile', id: 'smoke-twin', name: 'CUSTOMER', conceptType: actor.eClass },
        'InvalidName',
      );
      const renamed = await ok({
        type: 'setProfile',
        target,
        name: 'Client',
        expected: created.versions[0].version,
      });
      const given = await ok({
        type: 'setSpecialization',
        target: actorTarget,
        profile: target.id,
        expected: startActor,
      });
      const listed = await profiles();
      const entry = listed.find((/** @type {any} */ item) => item.id === target.id);
      assert(
        listed.length === startCount + 1 &&
          entry?.name === 'Client' &&
          entry.usage === 1 &&
          entry.version === renamed.versions[0].version,
        `the specializations read ${JSON.stringify(entry)}`,
      );
      await refused(
        { type: 'setProfile', target, conceptType: 'BusinessRole', expected: entry.version },
        'ProfileInUse',
      );
      // The delete takes it from the actor; its inverse gives it back, at the actor's version.
      const deleted = await ok({ type: 'deleteProfile', target, expected: entry.version });
      assert(
        (await concept()).specializations.length === 0,
        'the actor kept the deleted specialization',
      );
      const restored = await ok(deleted.inverse);
      const actorAfter = await concept();
      assert(
        actorAfter.specializations.map((/** @type {any} */ item) => item.id).join() === target.id &&
          actorAfter.version === given.versions[0].version,
        'the inverse of the delete did not give the actor its specialization back',
      );
      // Undo in reverse order: the specialization, the rename, and the creation.
      await ok(given.inverse);
      await ok({ ...renamed.inverse, expected: restored.versions[0].version });
      const last = (await profiles()).find((/** @type {any} */ item) => item.id === target.id);
      await ok({ type: 'deleteProfile', target, expected: last.version });
      assert(
        (await profiles()).length === startCount && (await concept()).version === startActor,
        'the model did not come back to where it was',
      );
      return timings.join(', ');
    },
  );

  await step(
    'app-api adds images, keeps their bytes once, shows one on a group, refuses to delete it, exports it, and undoes',
    async () => {
      const { base, importsAgain, readJson, operate } = editedModel(context);
      const pngPath = 'images/_smokeSmokeSmokeSmokeSmo.png';
      const svgPath = 'images/_smokeSmokeSmokeSmokeSvg.svg';
      // An image of Archi's tests (26 KB), and an SVG image.
      const PNG = new Uint8Array(
        readFileSync(`${ARCHI_TESTS}/com.archimatetool.editor.tests/testdata/img/img2.png`),
      );
      const SVG = new TextEncoder().encode(SVG_TEXT);
      const group = { kind: 'component', id: 'ecc8b6ec' };
      /** @type {string[]} */
      const timings = [];
      /** @type {(operation: any, dryRun?: boolean) => Promise<any>} */
      const ok = async (operation, dryRun) => {
        const { response, json, durationMs } = await operate(operation, dryRun);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''} ${json.message ?? ''}`,
        );
        timings.push(`${operation.type} ${Math.round(durationMs)} ms`);
        return json;
      };
      const images = async () => (await readJson(`${base}/images`)).items;

      const added = await ok({ type: 'addImage', path: pngPath, data: base64(PNG) });
      assert(
        added.changed === true && added.image === pngPath && added.inverse.type === 'deleteImage',
        'addImage did not add the image under its path, with deleteImage as its inverse',
      );
      // The same bytes under another name: nothing changes, and the answer names their path.
      const again = await ok(
        { type: 'addImage', path: 'images/_otherOtherOtherOtherOth.png', data: base64(PNG) },
        true,
      );
      assert(
        !again.changed && again.image === pngPath,
        'a dry run of the same bytes did not answer the path they have',
      );
      // Set Image with a new SVG file: one compound of addImage and setFormat.
      const groupVersion = (await readJson(`${base}/versions?ids=${group.id}`)).items[0].version;
      const shown = await ok({
        type: 'compound',
        operations: [
          { type: 'addImage', path: svgPath, data: base64(SVG) },
          {
            type: 'setFormat',
            target: group,
            formats: { imagePath: svgPath },
            expected: groupVersion,
          },
        ],
      });
      const listed = await images();
      assert(
        listed.some((/** @type {any} */ item) => item.path === pngPath && item.used === false) &&
          listed.some((/** @type {any} */ item) => item.path === svgPath && item.used === true),
        `the images read does not tell which image is used: ${JSON.stringify(listed)}`,
      );
      const served = await editor.fetch(`${base}/image?path=${encodeURIComponent(svgPath)}`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const servedBytes = new Uint8Array(await served.arrayBuffer());
      assert(
        served.headers.get('content-type') === 'image/svg+xml' &&
          Buffer.compare(Buffer.from(servedBytes), Buffer.from(SVG)) === 0,
        'the SVG image is not served as it was added',
      );
      const inUse = await operate({ type: 'deleteImage', path: svgPath });
      assert(
        inUse.response.status === 400 && inUse.json.code === 'ImageInUse',
        `deleteImage of a shown image answered HTTP ${inUse.response.status} ${inUse.json.code ?? ''}`,
      );
      // The export is an archive with the image in use, and Archi's checker accepts it.
      const exported = await editor.fetch(`${base}/export`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const archive = await exported.arrayBuffer();
      const file = loadArchimateFile(new Uint8Array(archive));
      assert(
        file.modelCheck.length === 0 &&
          [...file.images.keys()].join() === svgPath &&
          Buffer.compare(Buffer.from(file.images.get(svgPath) ?? []), Buffer.from(SVG)) === 0,
        `the export does not hold the image in use alone: ${[...file.images.keys()].join(', ')}`,
      );
      await importsAgain(archive, 'with the image');
      // The inverse of the compound takes the image away again; the inverse of addImage deletes
      // the other one, and the undo of that delete puts it back as it was (restore).
      await ok(shown.inverse);
      const deleted = await ok(added.inverse);
      const restored = await ok(deleted.inverse);
      const image = await editor.fetch(`${base}/image?path=${encodeURIComponent(pngPath)}`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const etag = image.headers.get('etag');
      assert(
        deleted.inverse.restore === true &&
          restored.changed === true &&
          restored.image === pngPath &&
          Buffer.compare(Buffer.from(await image.arrayBuffer()), Buffer.from(PNG)) === 0,
        'the undo of deleteImage did not put the image back under its path',
      );
      // The image route answers an ETag of the bytes, and 304 when it is asked again with it.
      const unchanged = await editor.fetch(`${base}/image?path=${encodeURIComponent(pngPath)}`, {
        headers: { 'if-none-match': etag ?? '' },
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(
        etag !== null &&
          image.headers.get('cache-control') === 'private, no-cache' &&
          unchanged.status === 304,
        `the image route answered ${unchanged.status} to its ETag ${etag ?? 'none'}`,
      );
      await ok(restored.inverse);
      const left = await images();
      assert(left.length === 0, `images are left after the inverses: ${JSON.stringify(left)}`);
      return timings.join(', ');
    },
  );

  // The largest image that a model stores (decision K): its base64 in the operation, its
  // hexadecimal in HealthyData's transaction and in the search for the same bytes.
  await step(
    'app-api adds an image of the largest size, finds its bytes again, serves them, and deletes it',
    async () => {
      const { base, readJson, operate } = editedModel(context);
      const path = 'images/_smokeLargestSmokeLargestS.png';
      /** @type {string[]} */
      const timings = [];
      const largest = new Uint8Array(MAX_IMAGE_BYTES);
      for (let index = 0; index < largest.length; index++) {
        largest[index] = (index * 131 + 17) & 0xff;
      }
      largest.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      /** @type {(operation: any, dryRun?: boolean) => Promise<any>} */
      const ok = async (operation, dryRun) => {
        const { response, json, durationMs } = await operate(operation, dryRun);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''} ${json.message ?? ''}`,
        );
        timings.push(`${operation.type}${dryRun ? ' (dry run)' : ''} ${Math.round(durationMs)} ms`);
        return json;
      };

      const added = await ok({ type: 'addImage', path, data: base64(largest) });
      assert(added.changed && added.image === path, 'addImage did not add the largest image');
      // The inverse runs after a failed check too, so that the later steps meet the model as it was.
      await withCleanUp(
        async () => {
          const again = await ok(
            {
              type: 'addImage',
              path: 'images/_smokeLargestSmokeLargestT.png',
              data: base64(largest),
            },
            true,
          );
          assert(
            !again.changed && again.image === path,
            'a dry run of the same bytes did not answer the path they have',
          );
          const served = await editor.fetch(`${base}/image?path=${encodeURIComponent(path)}`, {
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          assert(
            served.ok &&
              Buffer.compare(Buffer.from(await served.arrayBuffer()), Buffer.from(largest)) === 0,
            `the largest image is not served as it was added (HTTP ${served.status})`,
          );
          const tooLarge = await operate({
            type: 'addImage',
            path: 'images/_smokeLargestSmokeLargestU.png',
            data: base64(new Uint8Array(MAX_IMAGE_BYTES + 1).fill(0x89)),
          });
          assert(
            tooLarge.response.status === 413 && tooLarge.json.code === 'ImageTooLarge',
            `an image of one byte more answered HTTP ${tooLarge.response.status} ${tooLarge.json.code ?? ''}`,
          );
        },
        async () => {
          const removed = await operate(added.inverse);
          assert(
            removed.response.status === 200,
            `the inverse answered HTTP ${removed.response.status} ${removed.json.code ?? ''}`,
          );
          timings.push(`deleteImage ${Math.round(removed.durationMs)} ms`);
        },
      );
      const left = (await readJson(`${base}/images`)).items;
      assert(left.length === 0, `images are left after the inverse: ${JSON.stringify(left)}`);
      return timings.join(', ');
    },
  );

  await step(
    "app-api imports Archi's importer test model into the model, with its status log, undoes, redoes, and undoes it",
    async () => {
      const { base, importsAgain, operate } = editedModel(context);
      const before = load(
        new Uint8Array(
          await (
            await editor.fetch(`${base}/export`, { signal: AbortSignal.timeout(writeBudgetMs) })
          ).arrayBuffer(),
        ),
      );
      const file = readFileSync(
        `${ARCHI_TESTS}/com.archimatetool.modelimporter.tests/testdata/test.archimate`,
      );
      const dry = await editor.fetch(`${base}/import?dryRun=true`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
        body: file,
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(dry.status === 200, `the dry run answered HTTP ${dry.status}`);
      const dryJson = /** @type {any} */ (await dry.json());
      assert(
        dryJson.importLog?.length === 7,
        `the dry run logs ${dryJson.importLog?.length} lines`,
      );
      const started = performance.now();
      const response = await editor.fetch(`${base}/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
        body: file,
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const durationMs = performance.now() - started;
      assert(response.status === 200, `the import answered HTTP ${response.status}`);
      const json = /** @type {any} */ (await response.json());
      assert(json.changed === true && json.inverse.type === 'replaceModel', 'no change or inverse');
      const exported = await editor.fetch(`${base}/export`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(exported.ok, `the export answered HTTP ${exported.status}`);
      const merged = await exported.arrayBuffer();
      const checked = loadArchimateFile(new Uint8Array(merged));
      assert(checked.modelCheck.length === 0, "the export has problems of Archi's checker");
      await importsAgain(merged, 'with the imported model');
      const exportedModel = async () =>
        load(
          new Uint8Array(
            await (
              await editor.fetch(`${base}/export`, { signal: AbortSignal.timeout(writeBudgetMs) })
            ).arrayBuffer(),
          ),
        );
      // The undo, the redo, and the undo again are replaceModels, which the reading process
      // checks within its budget (issue #470).
      const { response: undo, json: undone } = await operate(json.inverse);
      assert(undo.status === 200, `the undo answered HTTP ${undo.status}`);
      assert(
        JSON.stringify(await exportedModel()) === JSON.stringify(before),
        'the undo does not restore the model',
      );
      const { response: redo, json: redone } = await operate(undone.inverse);
      assert(redo.status === 200, `the redo answered HTTP ${redo.status}`);
      assert(
        JSON.stringify(await exportedModel()) === JSON.stringify(load(new Uint8Array(merged))),
        'the redo does not give the imported model again',
      );
      const { response: again } = await operate(redone.inverse);
      assert(again.status === 200, `the undo of the redo answered HTTP ${again.status}`);
      assert(
        JSON.stringify(await exportedModel()) === JSON.stringify(before),
        'the undo of the redo does not restore the model',
      );
      return `import ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    "app-api imports Archi's CSV test files into the model, undoes, redoes, and undoes it",
    async () => {
      const { operate } = editedModel(context);
      const read = (/** @type {string} */ name) =>
        readFileSync(`${ARCHI_TESTS}/com.archimatetool.csv.tests/testdata/${name}`, 'utf8');
      const { response, json, durationMs } = await operate({
        type: 'importCsv',
        elements: read('test1-elements.csv'),
        relations: read('test1-relations.csv'),
        properties: read('test1-properties.csv'),
      });
      assert(response.status === 200, `the CSV import answered HTTP ${response.status}`);
      assert(
        json.importLog?.some((/** @type {any} */ line) => line.code === 'ElementAdded') === true,
        'the CSV import logs no added element',
      );
      const { response: undo, json: undone } = await operate(json.inverse);
      assert(undo.status === 200, `the undo answered HTTP ${undo.status}`);
      const { response: redo, json: redone } = await operate(undone.inverse);
      assert(redo.status === 200, `the redo answered HTTP ${redo.status}`);
      assert(redone.changed === true, 'the redo changes nothing');
      const { response: again } = await operate(redone.inverse);
      assert(again.status === 200, `the undo of the redo answered HTTP ${again.status}`);
      return `import ${Math.round(durationMs)} ms`;
    },
  );

  await step(
    'the other operations and their inverses, with a valid export of the model between them',
    async () => {
      const { base, find, actorTarget, concept, importsAgain, readJson, operate } =
        editedModel(context);
      const tree = await readJson(`${base}/tree`);
      const top = (/** @type {string} */ type) =>
        tree.items.find((/** @type {any} */ item) => item.folderType === type)?.id;
      const versionOf = async (/** @type {any} */ target) =>
        (
          await readJson(
            `${base}/${target.kind === 'view' ? 'views' : 'concepts'}/${encodeURIComponent(target.id)}`,
          )
        ).version;
      /** @type {any[]} */
      const inverses = [];
      const apply = async (/** @type {any} */ operation) => {
        const { response, json } = await operate(operation);
        assert(
          response.status === 200,
          `${operation.type} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
        inverses.unshift(json.inverse);
        return json;
      };
      const goal = (/** @type {string} */ id) => ({ kind: 'concept', id });
      await apply({
        type: 'createView',
        folder: top('diagrams'),
        viewType: 'ArchimateDiagramModel',
        id: 'smoke-view',
        name: 'Smoke view',
      });
      await apply({
        type: 'createView',
        folder: top('diagrams'),
        viewType: 'SketchModel',
        id: 'smoke-sketch',
        name: 'Smoke sketch',
      });
      await apply({
        type: 'createElement',
        folder: top('motivation'),
        elementType: 'Goal',
        id: 'smoke-goal-1',
      });
      await apply({
        type: 'createElement',
        folder: top('motivation'),
        elementType: 'Goal',
        id: 'smoke-goal-2',
      });
      await apply({
        type: 'createRelationship',
        relationshipType: 'InfluenceRelationship',
        source: 'smoke-goal-1',
        target: 'smoke-goal-2',
        id: 'smoke-influence',
      });
      await apply({
        type: 'setStrength',
        target: goal('smoke-influence'),
        strength: '++',
        expected: await versionOf(goal('smoke-influence')),
      });
      await apply({
        type: 'createElement',
        folder: top('other'),
        elementType: 'Junction',
        id: 'smoke-junction',
      });
      await apply({
        type: 'setJunctionType',
        target: goal('smoke-junction'),
        junctionType: 'or',
        expected: await versionOf(goal('smoke-junction')),
      });
      const [access] = find('AccessRelationship');
      assert(access !== undefined, 'the model has no access relationship');
      const accessTarget = { kind: 'concept', id: access.id };
      await apply({
        type: 'setAccessType',
        target: accessTarget,
        accessType: 'readWrite',
        expected: await versionOf(accessTarget),
      });
      const properties = (await concept()).properties.length;
      await apply({
        type: 'addProperty',
        target: actorTarget,
        key: 'b',
        value: '2',
        expected: (await concept()).version,
      });
      await apply({
        type: 'addProperty',
        target: actorTarget,
        key: 'a',
        value: '1',
        expected: (await concept()).version,
      });
      await apply({
        type: 'setProperty',
        target: actorTarget,
        index: properties,
        value: 'two',
        expected: (await concept()).version,
      });
      await apply({
        type: 'moveProperty',
        target: actorTarget,
        from: properties + 1,
        to: properties,
        expected: (await concept()).version,
      });
      await apply({
        type: 'sortProperties',
        target: actorTarget,
        expected: (await concept()).version,
      });

      // The model with every edit exports as a file that Archi's checker accepts, and imports again.
      const exported = await editor.fetch(`${base}/export`, {
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(exported.ok, `the export answered HTTP ${exported.status}`);
      const edited = await exported.arrayBuffer();
      const file = load(new Uint8Array(edited));
      await importsAgain(edited, 'with the other types');
      /** @type {string[]} */
      const names = [];
      const visit = (/** @type {any} */ object) => {
        if (typeof object?.name === 'string') {
          names.push(object.name);
        }
        for (const value of Object.values(object ?? {})) {
          if (Array.isArray(value)) {
            value.forEach(visit);
          }
        }
      };
      visit(file);
      assert(
        names.includes('Smoke view') && names.includes('Smoke sketch'),
        'the export lacks the new views',
      );

      for (const inverse of inverses) {
        const { response } = await operate(inverse);
        assert(
          response.status === 200,
          `the inverse ${inverse.type} answered HTTP ${response.status}`,
        );
      }
      return `${inverses.length} operations and their inverses`;
    },
  );
}
