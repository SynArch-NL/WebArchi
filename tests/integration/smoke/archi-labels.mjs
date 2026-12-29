// What Archi shows for the label expressions of the models that the read smoke reads (#322): the
// oracle for the labels of a view. The app-api renders a label with core's port of Archi's renderers
// (packages/core/src/label-expressions.ts), so an oracle that calls the same port agrees with it also
// where the port is wrong. These texts come from Archi: read off the images that Archi 5.12.1 made of
// the views (tests/gui/fixtures/archi-images/kitchen-sink/), and in accordance with its classes in
// com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/:
//   TextRenderer            the expression is the feature `labelExpression` of an object; each renderer
//                           fills in its own part of it, and what is no part of it stays as written
//   AbstractTextRenderer    without a prefix, the parts are those of the concept that the diagram
//                           object or the connection shows
//   NameRenderer            ${name}, its name
//   TypeRenderer            ${type}, the name of its class in Archi's interface, with "relation" and
//                           not "relationship" (ArchiLabelProvider.getDefaultName)
//   SpecializationRenderer  ${specialization}, the name of its first specialization
//   PropertiesRenderer      ${property:Key}, the value of its first property with that key
// Change a text here only for another file or another version of Archi, never to what WebArchi shows.

import { isSubtypeOf } from '../../../packages/core/src/index.ts';
import { assert } from '../../../scripts/lib/smoke-runner.mjs';

/**
 * A label: the view and the component of it that show it, the expression in the file, and the text
 * that Archi shows.
 * @typedef {{ view: string, component: string, expression: string, text: string }} Label
 */

/** The labels of each file, in the order of the file. */
export const ARCHI_LABELS = Object.freeze({
  /** @type {readonly Label[]} */
  archisurance: Object.freeze([]),
  /** @type {readonly Label[]} */
  kitchenSink: Object.freeze([
    // The business object "Business Object", with the property Category "business".
    Object.freeze({
      view: 'id-view-appearance',
      component: 'id-av-label',
      expression: '${name}\n(${type})\n${property:Category}',
      text: 'Business Object\n(Business Object)\nbusiness',
    }),
    // The business actor "Customer", whose specialization is called "Customer" too.
    Object.freeze({
      view: 'id-view-appearance',
      component: 'id-av-specialization',
      expression: '${name}: ${specialization}',
      text: 'Customer: Customer',
    }),
    // The assignment relationship "Shown name", on its connection.
    Object.freeze({
      view: 'id-view-connections',
      component: 'id-cv-assignment',
      expression: '${name} (${type})',
      text: 'Shown name (Assignment relation)',
    }),
  ]),
});

/**
 * Every label expression of a file, wherever it stands: also that of a folder, which the model tree
 * shows for what the folder holds, and which is in no view.
 * @param {unknown} model
 */
function expressionsOf(model) {
  /** @type {{ view?: string, component: string, expression: string }[]} */
  const found = [];
  /** @type {(value: any, view?: string) => void} */
  const visit = (value, view) => {
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, view));
    } else if (value !== null && typeof value === 'object') {
      const own =
        typeof value.eClass === 'string' && isSubtypeOf(value.eClass, 'DiagramModel')
          ? value.id
          : view;
      for (const { name, value: expression } of value.features ?? []) {
        if (name === 'labelExpression') {
          found.push({ view: own, component: value.id, expression });
        }
      }
      Object.values(value).forEach((item) => visit(item, own));
    }
  };
  visit(model);
  return found;
}

/**
 * The texts that Archi shows for the labels of a file: by the ID of the view, those of its components
 * by their ID. Fails when the file has another label than the table, which then says what Archi shows
 * for it first.
 * @param {keyof typeof ARCHI_LABELS} file
 * @param {unknown} model what the file holds
 */
export function expectedLabels(file, model) {
  const labels = ARCHI_LABELS[file];
  const inTable = labels.map(({ view, component, expression }) => ({
    view,
    component,
    expression,
  }));
  const inFile = expressionsOf(model);
  assert(
    JSON.stringify(inFile) === JSON.stringify(inTable),
    `the table of Archi's labels (archi-labels.mjs) has ${JSON.stringify(inTable)} for ${file}, ` +
      `and the file has ${JSON.stringify(inFile)}`,
  );
  /** @type {Map<string, Record<string, string>>} */
  const byView = new Map();
  for (const { view, component, text } of labels) {
    byView.set(view, { ...byView.get(view), [component]: text });
  }
  return byView;
}
