// The check of the GUI flows' exports (`exportPassesTheChecker` in `support.ts`, #232): it reads an
// export as the app-api's import does before it stores, in the test itself. It passes Archisurance
// as Archi saves it; Archi's model checker finds a relationship in the Business folder, and the
// reading refuses a flow whose source is no element, and a file that is no model.

import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { ARCHISURANCE, archiProblemsOf } from '../support.ts';

const encode = (text: string) => new TextEncoder().encode(text);

test("passes a model that Archi opens, and finds what Archi's checker and reader refuse", () => {
  const archisurance = readFileSync(ARCHISURANCE, 'utf8');
  expect(archiProblemsOf(encode(archisurance))).toEqual([]);

  // Archi's model checker: a relationship in the Business folder is in the wrong folder.
  const misplaced = archisurance.replace(
    'type="business">',
    'type="business"><element xsi:type="archimate:AssociationRelationship" id="gui-check" source="471" target="483"/>',
  );
  expect(misplaced).not.toBe(archisurance);
  expect(archiProblemsOf(encode(misplaced))).toEqual([
    expect.stringMatching(/^WrongFolder: .*gui-check/),
  ]);

  // The reading: a flow whose source is no element of the model, and a file that is no model.
  const unresolved = archisurance.replace('id="1756" source="471"', 'id="1756" source="nowhere"');
  expect(archiProblemsOf(encode(unresolved))).toEqual([
    expect.stringContaining("Unresolved reference 'nowhere'"),
  ]);
  expect(archiProblemsOf(encode('not a model'))).toEqual([
    expect.stringContaining('not well-formed XML'),
  ]);
});
