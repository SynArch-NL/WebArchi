// Archi's tests of its label expressions, ported from
// archi-master/tests/com.archimatetool.editor.tests/src/com/archimatetool/editor/ui/textrender/
// (TextRendererTests, AbstractTextRendererTests, and the tests of every renderer), on the same two
// models as TextRendererTests.createDiagramModelObject and createDiagramModelConnection.

import { describe, expect, it } from 'vitest';

import {
  LABEL_CUT,
  LABEL_ERROR,
  LABEL_LENGTH,
  LABEL_RECURSION_ERROR,
  LABEL_READ_WORK,
  LABEL_RENDER_LENGTH,
  LABEL_WORK,
  LABEL_WORK_PER_CHARACTER,
  MATCH_WORK,
  PASS_WORK,
  PREFIX_WORK,
  PROPERTY_WORK,
  RELATIONSHIP_WORK,
  ancestorFolderExpression,
  containedObjects,
  createModel,
  createObject,
  indexModel,
  labelContext,
  labelBudget,
  labelExpressionOf,
  renderLabel,
  renderLabelExpression,
  supportsLabelExpression,
  wordWrap,
  type ArchimateModel,
  type Folder,
  type LabelContext,
  type LabelWork,
  type ModelObject,
} from '../src/index.ts';

const property = (key: string, value: string) => createObject('Property', { key, value });
const properties = (prefix: string) => [
  property('k1', `${prefix}_v1`),
  property('k2', `${prefix}_v2`),
  property('k3', `${prefix}_v3`),
  property('k3', `${prefix}_v4`),
];
const expression = (value: string) => [createObject('Feature', { name: 'labelExpression', value })];

/** The model with its top folders filled. */
function modelWith(
  model: ArchimateModel,
  folders: Partial<Record<Folder['type'], Partial<Folder>>>,
): ArchimateModel {
  return {
    ...model,
    folders: model.folders.map((folder) => ({ ...folder, ...folders[folder.type] })),
  };
}

interface ObjectOptions {
  readonly conceptName?: string;
  readonly profiles?: readonly string[];
  readonly conceptProperties?: readonly ReturnType<typeof property>[];
  readonly modelProperties?: readonly ReturnType<typeof property>[];
  readonly documentation?: string;
  /** A group between the object and the view. */
  readonly group?: { readonly name: string; readonly documentation: string };
  readonly viewpoint?: string;
}

/** TextRendererTests.createDiagramModelObject: an actor's object in a view, with a model around. */
function objectFixture(options: ObjectOptions = {}) {
  const concept = createObject('BusinessActor', {
    id: 'concept',
    name: options.conceptName ?? 'Concept Name',
    documentation: options.documentation ?? 'Concept Documentation',
    properties: options.conceptProperties ?? properties('concept'),
    profiles: options.profiles ?? ['profile-1'],
  });
  const dmo = createObject('DiagramModelArchimateObject', {
    id: 'dmo',
    archimateElement: 'concept',
  });
  const children =
    options.group === undefined
      ? [dmo]
      : [createObject('DiagramModelGroup', { id: 'group', ...options.group, children: [dmo] })];
  const view = createObject('ArchimateDiagramModel', {
    id: 'view',
    name: 'View Name',
    documentation: 'View Documentation',
    properties: properties('view'),
    children,
    ...(options.viewpoint === undefined ? {} : { viewpoint: options.viewpoint }),
  });
  const model = modelWith(
    {
      ...createModel('Model Name'),
      id: 'model',
      purpose: 'Model Purpose',
      properties: options.modelProperties ?? properties('model'),
      profiles: [
        createObject('Profile', {
          id: 'profile-1',
          name: 'Profile 1',
          conceptType: 'BusinessActor',
        }),
        createObject('Profile', {
          id: 'profile-2',
          name: 'Profile 2',
          conceptType: 'BusinessActor',
        }),
      ],
    },
    {
      business: {
        documentation: 'Concept Folder Documentation',
        properties: properties('concept_folder'),
        elements: [concept],
      },
      diagrams: {
        documentation: 'View Folder Documentation',
        properties: properties('view_folder'),
        elements: [view],
      },
    },
  );
  const context = labelContext(indexModel(model));
  return { context, dmo: object(context, 'dmo') };
}

/**
 * TextRendererTests.createDiagramModelConnection: an assignment from an actor to a role, and its
 * connection in a view; `disconnected` leaves the connection out of the view.
 */
function connectionFixture(disconnected = false) {
  const relation = createObject('AssignmentRelationship', {
    id: 'relation',
    name: 'Relation Name',
    documentation: 'Relation Documentation',
    source: 'source',
    target: 'target',
  });
  const source = createObject('BusinessActor', {
    id: 'source',
    name: 'Source Concept',
    documentation: 'Source Documentation',
    profiles: ['profile-3'],
    properties: properties('sconcept'),
  });
  const target = createObject('BusinessRole', {
    id: 'target',
    name: 'Target Concept',
    documentation: 'Target Documentation',
    profiles: ['profile-4'],
    properties: properties('tconcept'),
  });
  const dmc = createObject('DiagramModelArchimateConnection', {
    id: 'dmc',
    archimateRelationship: 'relation',
    source: 'dmo1',
    target: 'dmo2',
  });
  const dmo1 = createObject('DiagramModelArchimateObject', {
    id: 'dmo1',
    archimateElement: 'source',
    sourceConnections: disconnected ? [] : [dmc],
  });
  const dmo2 = createObject('DiagramModelArchimateObject', {
    id: 'dmo2',
    archimateElement: 'target',
    targetConnections: disconnected ? [] : ['dmc'],
  });
  const view = createObject('ArchimateDiagramModel', {
    id: 'view',
    name: 'View Name',
    documentation: 'View Documentation',
    children: [dmo1, dmo2],
  });
  const model = modelWith(
    {
      ...createModel('Model Name'),
      id: 'model',
      purpose: 'Model Purpose',
      profiles: [
        createObject('Profile', {
          id: 'profile-3',
          name: 'Profile 3',
          conceptType: 'BusinessActor',
        }),
        createObject('Profile', {
          id: 'profile-4',
          name: 'Profile 4',
          conceptType: 'BusinessRole',
        }),
      ],
    },
    {
      business: { elements: [source, target] },
      relations: { elements: [relation] },
      diagrams: { elements: [view] },
    },
  );
  const context = labelContext(indexModel(model));
  return {
    context,
    dmc: disconnected ? undefined : object(context, 'dmc'),
    dmo1: object(context, 'dmo1'),
    dmo2: object(context, 'dmo2'),
  };
}

function object(context: LabelContext, id: string): ModelObject {
  const found = context.byId(id);
  if (found === undefined) {
    throw new Error(`no ${id}`);
  }
  return found;
}

/** The context of objects outside a model: by ID and by their containment. */
function detached(...roots: ModelObject[]): LabelContext {
  const byId = new Map<string, ModelObject>();
  const parents = new Map<string, ModelObject>();
  const walk = (current: ModelObject, parent: ModelObject | undefined) => {
    const id = (current as { id?: unknown }).id;
    if (typeof id === 'string') {
      byId.set(id, current);
      if (parent !== undefined) {
        parents.set(id, parent);
      }
    }
    for (const child of containedObjects(current)) {
      walk(child, typeof id === 'string' ? current : parent);
    }
  };
  roots.forEach((root) => {
    walk(root, undefined);
  });
  return {
    byId: (id) => byId.get(id),
    parentOf: (current) => parents.get((current as { id?: string }).id ?? ''),
    relationships: () => [],
  };
}

const render = (context: LabelContext, target: ModelObject, value: string) =>
  renderLabelExpression(target, value, context);

describe('TextRenderer', () => {
  const note = createObject('DiagramModelNote', { id: 'note' });

  it('reads the expression of an object, and none by default', () => {
    expect(labelExpressionOf(note)).toBeUndefined();
    expect(labelExpressionOf({ ...note, features: expression('expression') })).toBe('expression');
  });

  it('finds the expression of the nearest folder above a concept that has one', () => {
    const concept = createObject('BusinessActor', { id: 'concept' });
    const build = (business?: string, folder1?: string, folder2?: string) => {
      const withExpression = (value: string | undefined) =>
        value === undefined ? {} : { features: expression(value) };
      const inner = createObject('Folder', {
        id: 'folder2',
        elements: [concept],
        ...withExpression(folder2),
      });
      const outer = createObject('Folder', {
        id: 'folder1',
        folders: [inner],
        ...withExpression(folder1),
      });
      const model = modelWith(createModel('Model'), {
        business: { folders: [outer], ...withExpression(business) },
      });
      return labelContext(indexModel(model));
    };
    const context = build();
    expect(ancestorFolderExpression(object(context, 'concept'), context)).toBeUndefined();
    const withBusiness = build('${name}');
    expect(ancestorFolderExpression(object(withBusiness, 'concept'), withBusiness)).toBe('${name}');
    const withFolder1 = build('${name}', '${doc}');
    expect(ancestorFolderExpression(object(withFolder1, 'concept'), withFolder1)).toBe('${doc}');
    const withFolder2 = build('${name}', '${doc}', '${type}');
    expect(ancestorFolderExpression(object(withFolder2, 'concept'), withFolder2)).toBe('${type}');
  });

  it('supports groups, notes, references, connections, folders, and objects but junctions', () => {
    const actor = createObject('BusinessActor', { id: 'actor' });
    const junction = createObject('Junction', { id: 'junction' });
    const association = createObject('AssociationRelationship', { id: 'association' });
    const context = detached(actor, junction, association);
    const supported = (target: ModelObject) => supportsLabelExpression(target, context);
    expect(supported(createObject('DiagramModelGroup'))).toBe(true);
    expect(supported(createObject('DiagramModelNote'))).toBe(true);
    expect(supported(createObject('DiagramModelReference'))).toBe(true);
    expect(supported(createObject('DiagramModelConnection'))).toBe(true);
    expect(supported(createObject('Folder'))).toBe(true);
    expect(
      supported(createObject('DiagramModelArchimateObject', { archimateElement: 'actor' })),
    ).toBe(true);
    expect(
      supported(createObject('DiagramModelArchimateObject', { archimateElement: 'junction' })),
    ).toBe(false);
    expect(
      supported(
        createObject('DiagramModelArchimateConnection', { archimateRelationship: 'association' }),
      ),
    ).toBe(true);
    expect(supported(actor)).toBe(false);
    expect(supported(association)).toBe(false);
    expect(supported(createObject('DiagramModelImage'))).toBe(false);
    expect(supported(createObject('SketchModelActor'))).toBe(false);
    expect(supported(createObject('SketchModelSticky'))).toBe(false);
  });

  it('renders text without expressions as it is, and nothing without an expression', () => {
    const group = createObject('DiagramModelGroup', { id: 'group' });
    const context = detached(group);
    expect(renderLabelExpression(group, undefined, context)).toBe('');
    expect(render(context, group, 'Just Some Text')).toBe('Just Some Text');
  });

  it('stops a name that renders to more expressions, but not one that renders to itself', () => {
    const looping = createObject('DiagramModelGroup', { id: 'group', name: '${name} Name' });
    expect(render(detached(looping), looping, '${name}')).toBe(LABEL_RECURSION_ERROR);
    const steady = createObject('DiagramModelGroup', { id: 'group', name: '${name}' });
    expect(render(detached(steady), steady, '${name}')).toBe('${name}');
  });

  it("renders an object's own expression, or the default text without one", () => {
    const group = createObject('DiagramModelGroup', { id: 'group', name: 'Group Name' });
    const context = detached(group);
    expect(renderLabel(group, context)).toBe('');
    expect(renderLabel(group, context, 'default')).toBe('default');
    const withExpression = { ...group, features: expression('${name}') };
    expect(renderLabel(withExpression, context)).toBe('Group Name');
    expect(renderLabel(withExpression, context, 'default')).toBe('Group Name');
  });

  it('renders several expressions in one text', () => {
    const { context, dmo } = objectFixture({ conceptProperties: [property('p1', 'v1')] });
    expect(render(context, dmo, '${name} ${documentation} ${property:p1}')).toBe(
      'Concept Name Concept Documentation v1',
    );
  });

  it('renders a property key from another expression', () => {
    for (const [lang, result] of [
      ['en', 'English'],
      ['fr', 'French'],
    ] as const) {
      const { context, dmo } = objectFixture({
        conceptProperties: [property('en', 'English'), property('fr', 'French')],
        modelProperties: [property('lang', lang)],
      });
      expect(render(context, dmo, '${property:$model{property:lang}}')).toBe(result);
    }
    const { context, dmo } = objectFixture({
      conceptProperties: [property('en', 'English'), property('fr', 'French')],
      modelProperties: [property('lang', 'fr')],
    });
    expect(
      render(context, dmo, '${property:$model{property:lang}} ${property:$model{property:lang}}'),
    ).toBe('French French');
  });

  it('renders property values that hold expressions, and stops a circle of them', () => {
    const chain = objectFixture({
      conceptProperties: [
        property('p1', '${property:p2}'),
        property('p2', '${property:p3}'),
        property('p3', 'Result!'),
      ],
    });
    expect(render(chain.context, chain.dmo, '${property:p1}')).toBe('Result!');
    expect(render(chain.context, chain.dmo, '${property:p1} ${property:p1}')).toBe(
      'Result! Result!',
    );
    const modelChain = objectFixture({
      modelProperties: [
        property('p1', '$model{property:p2}'),
        property('p2', '$model{property:p3}'),
        property('p3', 'Result!'),
      ],
    });
    expect(render(modelChain.context, modelChain.dmo, '$model{property:p1}')).toBe('Result!');
    expect(
      render(modelChain.context, modelChain.dmo, '$model{property:p1} $model{property:p1}'),
    ).toBe('Result! Result!');
    const circle = objectFixture({
      conceptProperties: [
        property('p1', '${property:p2}'),
        property('p2', '${property:p3}'),
        property('p3', '${property:p1}'),
      ],
    });
    expect(render(circle.context, circle.dmo, '${property:p1}')).toBe('${property:p1}');
  });

  it('wraps rendered names, documentation, and properties', () => {
    const { context, dmo } = objectFixture({
      conceptProperties: [property('p1', 'This is a Property')],
    });
    expect(render(context, dmo, '${wordwrap:6:${name}}')).toBe('Concept \nName');
    expect(render(context, dmo, '${wordwrap:6:${documentation}}')).toBe('Concept \nDocumentation');
    expect(render(context, dmo, '${wordwrap:6:$model{name}}')).toBe('Model \nName');
    expect(render(context, dmo, '${wordwrap:6:$view{name}}')).toBe('View \nName');
    expect(render(context, dmo, '${wordwrap:6:${property:p1}}')).toBe('This \nis a \nProperty');
    const modelProperty = objectFixture({
      modelProperties: [property('p1', 'This is a Property')],
    });
    expect(
      render(modelProperty.context, modelProperty.dmo, '${wordwrap:6:$model{property:p1}}'),
    ).toBe('This \nis a \nProperty');
  });

  it('reads escaped line breaks, colons, and backslashes', () => {
    const { context, dmo } = objectFixture();
    expect(render(context, dmo, '${name}\\n${type}')).toBe('Concept Name\nBusiness Actor');
    expect(render(context, dmo, 'a\\:b \\\\ c')).toBe('a:b \\ c');
  });

  it('gives the error text for an expression that reaches a missing concept', () => {
    const dmo = createObject('DiagramModelArchimateObject', {
      id: 'dmo',
      archimateElement: 'gone',
    });
    expect(render(detached(dmo), dmo, '$mfolder{name}')).toBe(LABEL_ERROR);
  });
});

describe('the objects that prefixes refer to (AbstractTextRenderer)', () => {
  it('renders the concept of an object or connection, and other objects themselves', () => {
    const actor = createObject('BusinessActor', { id: 'actor', name: 'Actor' });
    const association = createObject('AssociationRelationship', {
      id: 'association',
      name: 'Association',
    });
    const group = createObject('DiagramModelGroup', { id: 'group', name: 'Group' });
    const folder = createObject('Folder', { id: 'folder', name: 'Folder' });
    const context = detached(actor, association, group, folder);
    expect(render(context, group, '${name}')).toBe('Group');
    expect(render(context, folder, '${name}')).toBe('Folder');
    expect(
      render(
        context,
        createObject('DiagramModelArchimateObject', { archimateElement: 'actor' }),
        '${name}',
      ),
    ).toBe('Actor');
    expect(
      render(
        context,
        createObject('DiagramModelArchimateConnection', { archimateRelationship: 'association' }),
        '${name}',
      ),
    ).toBe('Association');
  });

  it('refers to the view, also from a connection', () => {
    const connection = createObject('DiagramModelConnection', {
      id: 'connection',
      source: 'group',
      target: 'group',
    });
    const group = createObject('DiagramModelGroup', {
      id: 'group',
      sourceConnections: [connection],
      targetConnections: ['connection'],
    });
    const view = createObject('ArchimateDiagramModel', {
      id: 'view',
      name: 'The View',
      children: [group],
    });
    const context = detached(view);
    expect(render(context, object(context, 'group'), '$view{name}')).toBe('The View');
    expect(render(context, object(context, 'connection'), '$view{name}')).toBe('The View');
  });

  it('refers to the folder of a view, from the view, an object, and a connection', () => {
    const connection = createObject('DiagramModelConnection', {
      id: 'connection',
      source: 'group',
      target: 'group',
    });
    const group = createObject('DiagramModelGroup', {
      id: 'group',
      sourceConnections: [connection],
      targetConnections: ['connection'],
    });
    const view = createObject('ArchimateDiagramModel', { id: 'view', children: [group] });
    const model = modelWith(createModel('Model'), { diagrams: { elements: [view] } });
    const context = labelContext(indexModel(model));
    for (const id of ['view', 'group', 'connection']) {
      expect(render(context, object(context, id), '$vfolder{name}'), id).toBe('Views');
    }
  });

  it('refers to the source and target of a connection, and to linked objects', () => {
    const { context, dmc, dmo1, dmo2 } = connectionFixture();
    if (dmc === undefined) {
      throw new Error('no connection');
    }
    expect(render(context, dmc, '$source{name}')).toBe('Source Concept');
    expect(render(context, dmc, '$target{name}')).toBe('Target Concept');
    expect(render(context, dmo2, '$assignment:source{name}')).toBe('Source Concept');
    expect(render(context, dmo1, '$assignment:target{name}')).toBe('Target Concept');
  });
});

describe('NameRenderer', () => {
  const { context, dmo } = objectFixture();
  const connection = connectionFixture();

  it('renders the name of the object and of what its prefixes refer to', () => {
    expect(render(context, dmo, '${name}')).toBe('Concept Name');
    expect(render(context, dmo, '$model{name}')).toBe('Model Name');
    expect(render(context, dmo, '$view{name}')).toBe('View Name');
    expect(render(context, dmo, '$mfolder{name}')).toBe('Business');
    expect(render(context, dmo, '$vfolder{name}')).toBe('Views');
    expect(render(context, dmo, '$parent{name}')).toBe('View Name');
    const { dmc, dmo1, dmo2 } = connection;
    if (dmc === undefined) {
      throw new Error('no connection');
    }
    expect(render(connection.context, dmc, '$source{name}')).toBe('Source Concept');
    expect(render(connection.context, dmc, '$target{name}')).toBe('Target Concept');
    expect(render(connection.context, dmo2, '$assignment:source{name}')).toBe('Source Concept');
    expect(render(connection.context, dmo1, '$assignment:target{name}')).toBe('Target Concept');
  });

  it('renders the name of the parent: a group, or the folder of a concept', () => {
    const grouped = objectFixture({ group: { name: 'Nemo', documentation: 'docco' } });
    expect(render(grouped.context, grouped.dmo, '$parent{name}')).toBe('Nemo');
    const child = createObject('BusinessActor', { id: 'child' });
    const folder = createObject('Folder', { id: 'folder', name: 'Folder Name', elements: [child] });
    const inFolder = detached(folder);
    expect(render(inFolder, object(inFolder, 'child'), '$parent{name}')).toBe('Folder Name');
  });

  it('finds linked objects through the model when the view has no connection', () => {
    const { context: model, dmo1, dmo2 } = connectionFixture(true);
    expect(render(model, dmo2, '$assignment:source{name}')).toBe('Source Concept');
    expect(render(model, dmo1, '$assignment:target{name}')).toBe('Target Concept');
  });
});

describe('DocumentationRenderer', () => {
  const { context, dmo } = objectFixture();

  it('renders the documentation of the object and of what its prefixes refer to', () => {
    expect(render(context, dmo, '${documentation}')).toBe('Concept Documentation');
    expect(render(context, dmo, '${doc}')).toBe('Concept Documentation');
    // The purpose of the model.
    expect(render(context, dmo, '$model{documentation}')).toBe('Model Purpose');
    expect(render(context, dmo, '$view{documentation}')).toBe('View Documentation');
    expect(render(context, dmo, '$mfolder{documentation}')).toBe('Concept Folder Documentation');
    expect(render(context, dmo, '$vfolder{documentation}')).toBe('View Folder Documentation');
    expect(render(context, dmo, '$parent{documentation}')).toBe('View Documentation');
    const grouped = objectFixture({ group: { name: 'Nemo', documentation: 'docco' } });
    expect(render(grouped.context, grouped.dmo, '$parent{documentation}')).toBe('docco');
  });

  it('renders the documentation of connected and linked objects', () => {
    const { context: connected, dmc, dmo1, dmo2 } = connectionFixture();
    if (dmc === undefined) {
      throw new Error('no connection');
    }
    expect(render(connected, dmc, '$source{documentation}')).toBe('Source Documentation');
    expect(render(connected, dmc, '$target{documentation}')).toBe('Target Documentation');
    expect(render(connected, dmo2, '$assignment:source{documentation}')).toBe(
      'Source Documentation',
    );
    expect(render(connected, dmo1, '$assignment:target{documentation}')).toBe(
      'Target Documentation',
    );
    const linked = connectionFixture(true);
    expect(render(linked.context, linked.dmo2, '$assignment:source{documentation}')).toBe(
      'Source Documentation',
    );
    expect(render(linked.context, linked.dmo1, '$assignment:target{documentation}')).toBe(
      'Target Documentation',
    );
  });

  it('converts Markdown documentation to text with the given conversion', () => {
    const markdown = objectFixture({ documentation: '**bold**' });
    expect(
      renderLabelExpression(markdown.dmo, '${documentation}', markdown.context, '', {
        documentationText: (value) => value.replaceAll('**', ''),
      }),
    ).toBe('bold');
    expect(render(markdown.context, markdown.dmo, '${documentation}')).toBe('**bold**');
  });
});

describe('TypeRenderer', () => {
  const { context, dmo } = objectFixture();
  const connection = connectionFixture();

  it('renders the default name of the class', () => {
    expect(render(context, dmo, '${type}')).toBe('Business Actor');
    expect(render(context, dmo, '$parent{type}')).toBe('View');
    expect(render(context, dmo, '$mfolder{type}')).toBe('Folder');
    expect(render(context, dmo, '$vfolder{type}')).toBe('Folder');
    const { dmc, dmo1, dmo2 } = connection;
    if (dmc === undefined) {
      throw new Error('no connection');
    }
    expect(render(connection.context, dmc, '${type}')).toBe('Assignment relation');
    expect(render(connection.context, dmc, '$source{type}')).toBe('Business Actor');
    expect(render(connection.context, dmc, '$target{type}')).toBe('Business Role');
    expect(render(connection.context, dmo2, '$assignment:source{type}')).toBe('Business Actor');
    expect(render(connection.context, dmo1, '$assignment:target{type}')).toBe('Business Role');
    const linked = connectionFixture(true);
    expect(render(linked.context, linked.dmo2, '$assignment:source{type}')).toBe('Business Actor');
    expect(render(linked.context, linked.dmo1, '$assignment:target{type}')).toBe('Business Role');
  });

  it('renders the default names of notes, groups, connections, and the view of a reference', () => {
    const view = createObject('ArchimateDiagramModel', { id: 'view' });
    const context = detached(view);
    const type = (target: ModelObject) => render(context, target, '${type}');
    expect(type(createObject('DiagramModelNote'))).toBe('Note');
    expect(type(createObject('DiagramModelGroup'))).toBe('Group');
    expect(type(createObject('DiagramModelConnection'))).toBe('Connection');
    expect(type(createObject('DiagramModelReference', { referencedModel: 'view' }))).toBe('View');
  });
});

describe('SpecializationRenderer', () => {
  it('renders the name of the primary specialization', () => {
    const { context, dmo } = objectFixture();
    expect(render(context, dmo, '${specialization}')).toBe('Profile 1');
    const { context: connected, dmc, dmo1, dmo2 } = connectionFixture();
    if (dmc === undefined) {
      throw new Error('no connection');
    }
    expect(render(connected, dmc, '$source{specialization}')).toBe('Profile 3');
    expect(render(connected, dmc, '$target{specialization}')).toBe('Profile 4');
    expect(render(connected, dmo2, '$assignment:source{specialization}')).toBe('Profile 3');
    expect(render(connected, dmo1, '$assignment:target{specialization}')).toBe('Profile 4');
  });

  it("renders the specialization of a parent object's concept", () => {
    const concept = createObject('BusinessActor', { id: 'concept' });
    const parentConcept = createObject('BusinessActor', { id: 'parent', profiles: ['profile-1'] });
    const dmo = createObject('DiagramModelArchimateObject', {
      id: 'dmo',
      archimateElement: 'concept',
    });
    const parent = createObject('DiagramModelArchimateObject', {
      id: 'outer',
      archimateElement: 'parent',
      children: [dmo],
    });
    const profile = createObject('Profile', { id: 'profile-1', name: 'Profile 1' });
    const context = detached(concept, parentConcept, parent, profile);
    expect(render(context, object(context, 'dmo'), '$parent{specialization}')).toBe('Profile 1');
  });
});

describe('PropertiesRenderer', () => {
  const { context, dmo } = objectFixture();
  const connection = connectionFixture();

  it('renders the value of the first property with a key', () => {
    for (const [prefix, values] of [
      ['$', 'concept'],
      ['$model', 'model'],
      ['$view', 'view'],
      ['$mfolder', 'concept_folder'],
      ['$vfolder', 'view_folder'],
      ['$parent', 'view'],
    ] as const) {
      expect(render(context, dmo, `${prefix}{property:k1}`), prefix).toBe(`${values}_v1`);
      expect(render(context, dmo, `${prefix}{property:k2}`), prefix).toBe(`${values}_v2`);
      expect(render(context, dmo, `${prefix}{property:k3}`), prefix).toBe(`${values}_v3`);
      expect(render(context, dmo, `${prefix}{property:k1} ${prefix}{property:k2}`), prefix).toBe(
        `${values}_v1 ${values}_v2`,
      );
      expect(render(context, dmo, `${prefix}{property:k1}\n${prefix}{property:k2}`), prefix).toBe(
        `${values}_v1\n${values}_v2`,
      );
    }
    const { dmc, dmo1, dmo2 } = connection;
    if (dmc === undefined) {
      throw new Error('no connection');
    }
    for (const [target, prefix, values] of [
      [dmc, '$source', 'sconcept'],
      [dmc, '$target', 'tconcept'],
      [dmo2, '$assignment:source', 'sconcept'],
      [dmo1, '$assignment:target', 'tconcept'],
    ] as const) {
      expect(render(connection.context, target, `${prefix}{property:k1}`), prefix).toBe(
        `${values}_v1`,
      );
      expect(render(connection.context, target, `${prefix}{property:k3}`), prefix).toBe(
        `${values}_v3`,
      );
      expect(
        render(connection.context, target, `${prefix}{property:k1}\n${prefix}{property:k2}`),
        prefix,
      ).toBe(`${values}_v1\n${values}_v2`);
    }
  });

  it('renders all properties, all values, and the values of one key with a separator', () => {
    for (const [prefix, values] of [
      ['$', 'concept'],
      ['$model', 'model'],
      ['$view', 'view'],
      ['$parent', 'view'],
    ] as const) {
      expect(render(context, dmo, `${prefix}{properties}`), prefix).toBe(
        `k1: ${values}_v1\nk2: ${values}_v2\nk3: ${values}_v3\nk3: ${values}_v4`,
      );
      expect(render(context, dmo, `${prefix}{propertiesvalues}`), prefix).toBe(
        `${values}_v1\n${values}_v2\n${values}_v3\n${values}_v4`,
      );
      expect(render(context, dmo, `${prefix}{properties:\n:k3}`), prefix).toBe(
        `${values}_v3\n${values}_v4`,
      );
    }
  });

  it('puts the separator of one key only after a non-empty text, as Archi does (#499)', () => {
    const join = (values: readonly string[], expressionText = '${properties:, :k}') => {
      const { context, dmo } = objectFixture({
        conceptProperties: [property('other', 'x'), ...values.map((value) => property('k', value))],
      });
      return render(context, dmo, expressionText);
    };
    // An empty first value: no separator before the first non-empty one.
    expect(join(['', 'b'])).toBe('b');
    expect(join(['', '', 'b', 'c'])).toBe('b, c');
    // An empty value in the middle, or at the end, after a non-empty text keeps its separator.
    expect(join(['a', '', 'b'])).toBe('a, , b');
    expect(join(['a', ''])).toBe('a, ');
    expect(join(['', ''])).toBe('');
    // The text before the expression does not count: only the joined values do.
    expect(join(['', 'b'], 'x${properties:, :k}')).toBe('xb');
    // All properties and all values keep a line between every two, empty ones included.
    expect(join(['', 'b'], '${propertiesvalues}')).toBe('x\n\nb');
    expect(join(['', 'b'], '${properties}')).toBe('other: x\nk: \nk: b');
    const { context, dmo } = objectFixture({
      conceptProperties: [property('k', ''), property('k', 'b')],
    });
    expect(render(context, dmo, '${propertiesvalues}')).toBe('\nb');
  });
});

describe('TextContentRenderer', () => {
  it('renders the content of a note, and of the note at the other end of a connection', () => {
    const connection = createObject('DiagramModelConnection', {
      id: 'connection',
      source: 'note1',
      target: 'note2',
    });
    const note1 = createObject('DiagramModelNote', {
      id: 'note1',
      content: 'Source Note',
      sourceConnections: [connection],
    });
    const note2 = createObject('DiagramModelNote', {
      id: 'note2',
      content: 'Target Note',
      targetConnections: ['connection'],
    });
    const context = detached(note1, note2);
    expect(render(context, note1, '${content}')).toBe('Source Note');
    expect(render(context, note2, '$connection:source{content}')).toBe('Source Note');
    expect(render(context, note1, '$connection:target{content}')).toBe('Target Note');
  });
});

describe('RelationshipRenderer', () => {
  it('renders the strength of an influence and the access type of an access', () => {
    const influence = createObject('InfluenceRelationship', { id: 'influence', strength: '+++' });
    const access = createObject('AccessRelationship', { id: 'access', accessType: 3 });
    const context = detached(influence, access);
    expect(
      render(
        context,
        createObject('DiagramModelArchimateConnection', { archimateRelationship: 'influence' }),
        '${strength}',
      ),
    ).toBe('+++');
    expect(
      render(
        context,
        createObject('DiagramModelArchimateConnection', { archimateRelationship: 'access' }),
        '${accessType}',
      ),
    ).toBe('Read/Write');
  });
});

describe('ViewpointRenderer', () => {
  it('renders the name of the viewpoint of the view', () => {
    const { context, dmo } = objectFixture();
    expect(render(context, dmo, '${viewpoint}')).toBe('None');
    const { context: connected, dmc } = connectionFixture();
    if (dmc === undefined) {
      throw new Error('no connection');
    }
    expect(render(connected, dmc, '${viewpoint}')).toBe('None');
    const organization = objectFixture({ viewpoint: 'organization' });
    expect(render(organization.context, organization.dmo, '${viewpoint}')).toBe('Organization');
  });
});

describe('IfRenderer', () => {
  const { context, dmo } = objectFixture();
  const noName = objectFixture({ conceptName: '' });
  const noSpecialization = objectFixture({ profiles: [] });

  it('renders the text of a condition that is not blank', () => {
    expect(render(context, dmo, '${if:${name}:${name}}')).toBe('Concept Name');
    expect(render(noName.context, noName.dmo, '${if:${name}:${name}}')).toBe('');
    expect(render(context, dmo, '${if:${specialization}:<<${specialization}}>>')).toBe(
      '<<Profile 1>>',
    );
    expect(
      render(
        noSpecialization.context,
        noSpecialization.dmo,
        '${if:${specialization}:<<${specialization}>>}',
      ),
    ).toBe('');
    expect(render(context, dmo, '${if:${property:k1}:${name}}')).toBe('Concept Name');
  });

  it('renders the other text of a condition that is blank', () => {
    expect(render(context, dmo, '${if:${name}:${name}:(${type})}')).toBe('Concept Name');
    expect(render(noName.context, noName.dmo, '${if:${name}:${name}:${type}}')).toBe(
      'Business Actor',
    );
    expect(render(context, dmo, '${if:${specialization}:<<${specialization}>>:(${type})}')).toBe(
      '<<Profile 1>>',
    );
    expect(
      render(
        noSpecialization.context,
        noSpecialization.dmo,
        '${if:${specialization}:<<${specialization}>>:(${type})}',
      ),
    ).toBe('(Business Actor)');
    expect(render(context, dmo, '${if:${property:k1}:${name}:${type}}')).toBe('Concept Name');
    expect(render(context, dmo, '${if:${property:k8}:${name}:${type}}')).toBe('Business Actor');
  });

  it('renders the first text that is not blank with nvl', () => {
    expect(render(context, dmo, '${nvl:${name}:Hello}')).toBe('Concept Name');
    expect(render(noName.context, noName.dmo, '${nvl:${name}:Hello}')).toBe('Hello');
    expect(render(context, dmo, '(${nvl:${specialization}:${type}})')).toBe('(Profile 1)');
    expect(
      render(noSpecialization.context, noSpecialization.dmo, '(${nvl:${specialization}:${type}})'),
    ).toBe('(Business Actor)');
  });

  it('reads escaped colons in conditions and texts', () => {
    expect(render(context, dmo, '${if:not\\:Empty:Is\\:OK:Not\\:Shown}')).toBe('Is:OK');
    expect(render(context, dmo, '${if::Not\\:Shown:Is\\:KO}')).toBe('Is:KO');
  });

  it("takes Java's blanks as blank, but not a non-breaking space", () => {
    expect(render(context, dmo, '${if: \t:yes:no}')).toBe('no');
    expect(render(context, dmo, '${if:' + String.fromCharCode(0xa0) + ':yes:no}')).toBe('yes');
  });

  it('renders a long run of escaped colons in each pattern without backtracking (issue #500)', () => {
    // Each escaped colon doubled the time of a pattern that did not close: 26 of them took 1.2 s
    // and 30 under `${if:${documentation}:a}` 15 s. Thousands now render within the test's time.
    const run = '\\:'.repeat(5_000);
    const colons = ':'.repeat(5_000);
    expect(render(context, dmo, `\${if:x:${run}`)).toBe(`\${if:x:${colons}`);
    expect(render(context, dmo, `\${if:${run}:${run}:${run}`)).toBe(
      `\${if:${colons}:${colons}:${colons}`.slice(0, LABEL_LENGTH - 1) + LABEL_CUT,
    );
    expect(render(context, dmo, `\${nvl:${run}`)).toBe(`\${nvl:${colons}`);
    expect(render(context, dmo, `\${nvl:x:${run}`)).toBe(`\${nvl:x:${colons}`);
    // Closed, after the run: the condition is not blank.
    expect(render(context, dmo, `\${if:${run}:yes:no}`)).toBe('yes');
    expect(render(context, dmo, `\${if:${run}:yes}`)).toBe('yes');
    expect(render(context, dmo, `\${nvl:${run}:no}`)).toBe(colons);
    // The review's documentation, which `${if:…:…:…}` tries before `${if:…:…}` matches.
    const documented = objectFixture({ documentation: run });
    expect(render(documented.context, documented.dmo, '${if:${documentation}:a}')).toBe('a');
  });
});

describe('WordWrapRenderer', () => {
  const { context, dmo } = objectFixture();

  it('keeps a word longer than a line whole', () => {
    expect(render(context, dmo, '${wordwrap:6:HelloWorldNotBrokenLines}')).toBe(
      'HelloWorldNotBrokenLines',
    );
  });

  it('wraps at spaces, keeping them at the ends of lines', () => {
    const text = 'Hello World these are broken lines';
    expect(render(context, dmo, `\${wordwrap:6:${text}}`)).toBe(
      'Hello \nWorld \nthese \nare \nbroken \nlines',
    );
    expect(render(context, dmo, `\${wordwrap:13:${text}}`)).toBe(
      'Hello World \nthese are \nbroken lines',
    );
    expect(render(context, dmo, `\${wordwrap:17:${text}}`)).toBe(
      'Hello World these\nare broken lines',
    );
    // A word that only fits without its space loses the space (Archi's edge case).
    expect(wordWrap('one two\nthree four', 5)).toBe('one \ntwo\nthree\nfour');
  });
});

describe('the work and the length of a label (issue #484)', () => {
  // 108 kB of plain documentation, as the review of pull request #483 measured.
  const long = 'Lorem ipsum dolor sit amet. '.repeat(3_858);

  /** Renders with a conversion of documentation that counts what it converts. */
  function counting(context: LabelContext, target: ModelObject, value: string) {
    const converted: string[] = [];
    const label = renderLabelExpression(target, value, context, '', {
      documentationText: (markdown) => {
        converted.push(markdown);
        return markdown;
      },
    });
    return { label, converted };
  }

  it("converts each object's documentation once, however often the expression shows it", () => {
    const { context, dmo } = objectFixture({ documentation: long });
    const { label, converted } = counting(
      context,
      dmo,
      '${documentation}'.repeat(1_000) + '${doc}$view{documentation}'.repeat(500),
    );
    // The concept's documentation and the view's, once each.
    expect(converted).toEqual([long, 'View Documentation']);
    expect(label.length).toBe(LABEL_LENGTH);
    expect(label).toBe(long.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
  });

  it('converts documentation that shows the expression again once, up to the recursion error', () => {
    const { context, dmo } = objectFixture({ documentation: 'again ${documentation}' });
    const { label, converted } = counting(context, dmo, '${documentation}');
    expect(label).toBe(LABEL_RECURSION_ERROR);
    expect(converted).toEqual(['again ${documentation}']);
  });

  it('cuts a long documentation that shows the expression again, which then ends', () => {
    // The first pass makes a text of 108 kB with the expression at its end, which the cut takes
    // away, so the text no longer changes.
    const { context, dmo } = objectFixture({ documentation: `${long}\${documentation}` });
    const { label, converted } = counting(context, dmo, '${documentation}');
    expect(converted).toHaveLength(1);
    expect(label).toBe(long.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
  });

  it('finds what a repeated expression refers to once per pass', () => {
    const { context, dmo } = objectFixture({ conceptName: long });
    let lookups = 0;
    const counted: LabelContext = {
      ...context,
      byId: (id) => {
        lookups += 1;
        return context.byId(id);
      },
    };
    const label = render(counted, dmo, '${name}'.repeat(1_000));
    expect(label).toBe(long.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
    // One lookup of the concept for the name, and one for each later renderer that looks at
    // the object, in each of the two passes; not one per repeat.
    expect(lookups).toBeLessThan(40);
  });

  it('finds what one prefix refers to once per label, over many distinct matches', () => {
    // 1,000 distinct matches with no prefix each asked for the concept again, in every pass.
    const { context, dmo } = objectFixture({
      conceptProperties: Array.from({ length: 1_000 }, (_, at) => property(`k${at}`, `v${at}`)),
    });
    let lookups = 0;
    const counted: LabelContext = {
      ...context,
      byId: (id) => {
        lookups += 1;
        return context.byId(id);
      },
    };
    const value = Array.from({ length: 1_000 }, (_, at) => `\${property:k${at}}`).join('|');
    const label = render(counted, dmo, value);
    expect(label).toBe(Array.from({ length: 1_000 }, (_, at) => `v${at}`).join('|'));
    expect(lookups).toBeLessThan(40);
  });

  it('bounds a label of long names, properties, content, and relationship texts', () => {
    const { context, dmo } = objectFixture({
      conceptName: long,
      conceptProperties: [property('k', long), property('k', long)],
    });
    const cut = long.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT;
    for (const value of [
      '${name}'.repeat(1_000),
      '${property:k}'.repeat(1_000),
      '${properties}'.repeat(1_000),
      '${propertiesvalues}'.repeat(1_000),
      '${properties:, :k}'.repeat(1_000),
    ]) {
      const label = render(context, dmo, value);
      expect(label.length, value.slice(0, 20)).toBe(LABEL_LENGTH);
      expect(label.endsWith(LABEL_CUT), value.slice(0, 20)).toBe(true);
    }
    expect(render(context, dmo, '${name}'.repeat(1_000))).toBe(cut);
    const note = createObject('DiagramModelNote', { id: 'note', content: long });
    expect(render(detached(note), note, '${content}'.repeat(1_000))).toBe(cut);
    const influence = createObject('InfluenceRelationship', { id: 'r', strength: long });
    const connection = createObject('DiagramModelArchimateConnection', {
      id: 'c',
      archimateRelationship: 'r',
    });
    expect(render(detached(influence, connection), connection, '${strength}'.repeat(1_000))).toBe(
      cut,
    );
  });

  it('cuts the text while it renders, and keeps a long value whole inside an expression', () => {
    // A value of 90 kB inside `${if:…}` renders, as the bound while rendering is above it.
    const within = objectFixture({ documentation: long.slice(0, 90_000) });
    expect(render(within.context, within.dmo, '${if:${documentation}:yes:no}')).toBe('yes');
    // One of 108 kB is cut before the end of the expression, which then shows as text.
    const { context, dmo } = objectFixture({ documentation: long });
    expect(render(context, dmo, '${if:${documentation}:yes:no}')).toBe(
      `\${if:${long.slice(0, LABEL_LENGTH - LABEL_CUT.length - 5)}${LABEL_CUT}`,
    );
    // An expression longer than the bound is cut before it renders.
    const expression = 'x'.repeat(LABEL_RENDER_LENGTH + 10);
    expect(render(context, dmo, expression)).toBe(
      'x'.repeat(LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT,
    );
  });

  /** Renders with the work of the rendering counted. */
  function measured(context: LabelContext, target: ModelObject, value: string) {
    const work: LabelWork = { characters: 0, properties: 0 };
    const label = renderLabelExpression(target, value, context, '', { work });
    return { label, work };
  }

  /**
   * Properties `k0` to `k<n-1>` whose values name `1_<i>`, which names `2_<i>`, and so on over
   * `levels` levels, the last holding `v<i>` (the review's chain of distinct matches).
   */
  function chain(count: number, levels: number) {
    const chained = [];
    for (let at = 0; at < count; at += 1) {
      chained.push(property(`k${at}`, `\${property:1_${at}}`));
    }
    for (let level = 1; level < levels; level += 1) {
      for (let at = 0; at < count; at += 1) {
        const next = level + 1 < levels ? `\${property:${level + 1}_${at}}` : `v${at}`;
        chained.push(property(`${level}_${at}`, next));
      }
    }
    return chained;
  }

  it('counts every value of a key, also an empty one that adds no separator', () => {
    // 5,000 empty values under 200 distinct separators add nothing to the text, but each is a step
    // of the join, as each separator was before #499 put it only after a text (#499's review).
    const empty = Array.from({ length: 5_000 }, () => property('k', ''));
    const { context, dmo } = objectFixture({ conceptProperties: empty });
    const value = Array.from({ length: 200 }, (_, at) => `\${properties:s${at}:k}`).join('');
    const { label, work } = measured(context, dmo, value);
    expect(label).toBe('');
    expect(work.characters).toBeGreaterThanOrEqual(200 * 5_000);
  });

  it('renders a chain of distinct matches with work linear in the text', () => {
    // 6,000 distinct matches in a text at the bound, in each of nine passes: a copy of the text
    // for each match took some 5 billion characters (44 s); the cut keeps only the first level of
    // values, so each pass replaces one level, up to the recursion error.
    const { context, dmo } = objectFixture({ conceptProperties: chain(6_000, 9) });
    const { label, work } = measured(context, dmo, '${propertiesvalues}');
    expect(label).toBe(LABEL_RECURSION_ERROR);
    // Each property is read once, not once per match.
    expect(work.properties).toBe(54_000);
    // About 1.1 million characters a pass for the scans of the text and one build of it, 12,000
    // matches a pass, and the properties once: some 28 million, within the label's bound.
    expect(work.characters).toBeGreaterThan(54_000 * PROPERTY_WORK + 9 * 12_000 * MATCH_WORK);
    expect(work.characters).toBeLessThan(LABEL_WORK);
  });

  it("replaces a match that an earlier replacement brings in within the pass, as Archi's sequence does", () => {
    // Each value names the next property, in the order of the text, so Java's replacements, each
    // over the text so far, resolve the whole chain in one pass.
    const chained = Array.from({ length: 10 }, (_, at) =>
      property(`p${at}`, `\${property:p${at + 1}}`),
    );
    const { context, dmo } = objectFixture({
      conceptProperties: [...chained, property('p10', 'end')],
    });
    const value = Array.from({ length: 11 }, (_, at) => `\${property:p${at}}`).join('');
    expect(render(context, dmo, value)).toBe('end'.repeat(11));
    // The chain of the review with all its levels within the bound: the later levels are in the
    // text, so it resolves in one pass, as Archi's.
    const short = objectFixture({ conceptProperties: chain(200, 9) });
    const rendered = measured(short.context, short.dmo, '${propertiesvalues}');
    expect(rendered.label).toBe(
      [
        ...Array.from({ length: 200 * 8 }, (_, at) => `v${at % 200}`),
        ...Array.from({ length: 200 }, (_, at) => `v${at}`),
      ].join('\n'),
    );
    expect(rendered.work.properties).toBe(1_800);
  });

  it('replaces a repeated match again where an earlier replacement brings it in, as Archi does', () => {
    // The review's chain: p0 to p7 each name the next property, and p8 is `end`. The text holds
    // each match twice, from p8 down to p0 and back up to p8, so Java's sequence replaces p0's
    // second occurrence and then p1 to p8 again, each over what the replacements before it brought
    // in, and the whole chain resolves in one pass. Replacing each match only at its first
    // occurrence left one level to each pass, up to the recursion error.
    const chained = Array.from({ length: 8 }, (_, at) =>
      property(`p${at}`, `\${property:p${at + 1}}`),
    );
    const { context, dmo } = objectFixture({
      conceptProperties: [...chained, property('p8', 'end')],
    });
    const down = Array.from({ length: 9 }, (_, at) => `\${property:p${8 - at}}`);
    const value = [...down, ...down.toReversed()].join('|');
    expect(render(context, dmo, value)).toBe(Array.from({ length: 18 }, () => 'end').join('|'));
  });

  it('resolves a long chain of matches in one pass without deep recursion', () => {
    // Each value names the next match of the text: 5,000 expansions wait for one another.
    const chained = Array.from({ length: 5_000 }, (_, at) =>
      property(`p${at}`, `\${property:p${at + 1}}`),
    );
    const { context, dmo } = objectFixture({
      conceptProperties: [...chained, property('p5000', 'end')],
    });
    const value = Array.from({ length: 5_000 }, (_, at) => `\${property:p${at}}`).join('');
    expect(render(context, dmo, value)).toBe(
      'end'.repeat(5_000).slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT,
    );
  });

  it("gives the error text for a value that holds its own expression twice, within the label's work", () => {
    // Replacing each repeat of the match over the whole text doubled the matches with each one:
    // 2,048 matches in the third pass, each over 100,000 characters (4 s). Java's sequence expands
    // each of those steps again in the next pass, each to the bound, so the label ends at its
    // bound on work, in milliseconds (issue #484's fifth review), where Archi's text goes on
    // doubling.
    for (const documentation of ['${doc}${doc}', '${doc}${doc}$model{', '${doc}${doc}${name}']) {
      const { context, dmo } = objectFixture({ documentation });
      const { label, work } = measured(context, dmo, '${doc}');
      expect(label, documentation).toBe(LABEL_ERROR);
      expect(work.characters, documentation).toBeGreaterThan(LABEL_WORK);
      expect(work.characters, documentation).toBeLessThan(LABEL_WORK + 2 * LABEL_RENDER_LENGTH);
    }
  });

  it('gives the recursion error for a text that grows past the bound and stops only by the cut', () => {
    // On each pass the text grows beyond the bound again, and the cut makes it the text of the
    // pass before: Archi's text goes on growing, so the label is its recursion error, not the
    // expressions as text.
    const { context, dmo } = objectFixture({ documentation: `\${documentation} ${long}` });
    expect(render(context, dmo, '${documentation}')).toBe(LABEL_RECURSION_ERROR);
    // A name that holds its own expression twenty times: Java's sequence expands each of its steps
    // to the bound, so the text passes the bound and the label then ends at its bound on work
    // (issue #484's fifth review), before a pass comes back to an earlier text.
    const named = objectFixture({ conceptName: '${name}'.repeat(20) });
    const { label, work } = measured(named.context, named.dmo, '${name}');
    expect(label).toBe(LABEL_ERROR);
    expect(work.characters).toBeLessThan(LABEL_WORK + 2 * LABEL_RENDER_LENGTH);
  });

  it('stops building a text at the bound, and marks a cut text that renders short', () => {
    // A replacement 1,000 times of 108 kB builds the text up to the bound only, not 108 MB.
    const named = objectFixture({ conceptName: long });
    const { label, work } = measured(named.context, named.dmo, '${name}'.repeat(1_000));
    expect(label).toBe(long.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
    expect(work.characters).toBeGreaterThan(0);
    expect(work.characters).toBeLessThan(30 * LABEL_RENDER_LENGTH);
    // An expression cut before it renders, whose missing properties then render empty, keeps the
    // mark: the cut start of the last match stays, and is not the whole text.
    const { context, dmo } = objectFixture();
    expect(render(context, dmo, '${property:zz}'.repeat(8_000))).toBe(`\${property:z${LABEL_CUT}`);
  });

  it('gives the error text for a label beyond its work', () => {
    // Each of 1,000 values brings in the next match with a character more, and the last match
    // holds 108 kB: each replacement is a text beyond the bound of its own, so the pass would build
    // 108 million characters, which Archi does over a text that grows with each.
    const chained = Array.from({ length: 1_000 }, (_, at) =>
      property(`p${at}`, `\${property:p${at + 1}}x`),
    );
    const { context, dmo } = objectFixture({
      conceptProperties: [...chained, property('p1000', long)],
    });
    const { label, work } = measured(context, dmo, '${propertiesvalues}');
    expect(label).toBe(LABEL_ERROR);
    // The properties count against the read's budget only, so beside the label's own work.
    expect(work.characters).toBeGreaterThan(LABEL_WORK + work.properties * PROPERTY_WORK);
    expect(work.characters).toBeLessThan(
      LABEL_WORK + work.properties * PROPERTY_WORK + 2 * LABEL_RENDER_LENGTH,
    );
  });

  it('shares the work of one read among its labels, and gives the error text beyond it', () => {
    // Each label of 108 kB of documentation takes some millions of characters within its own
    // bound; 200 labels of the review's chain took 14 s of one read.
    const { context, dmo } = objectFixture({ documentation: long });
    const cut = long.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT;
    const alone = measured(context, dmo, '${documentation}');
    expect(alone.label).toBe(cut);
    const work: LabelWork = { characters: 0, properties: 0 };
    const budget = labelBudget();
    const count = Math.floor(LABEL_READ_WORK / alone.work.characters) + 3;
    const labels = Array.from({ length: count }, () =>
      renderLabelExpression(dmo, '${documentation}', context, '', { work, budget }),
    );
    const rendered = labels.filter((label) => label === cut).length;
    expect(rendered).toBe(Math.floor(LABEL_READ_WORK / alone.work.characters));
    expect(labels.slice(rendered)).toEqual(Array<string>(count - rendered).fill(LABEL_ERROR));
    // The read stops within one step of building beyond its work, not at all its labels' work.
    expect(work.characters).toBeGreaterThan(LABEL_READ_WORK);
    expect(work.characters).toBeLessThan(LABEL_READ_WORK + 2 * LABEL_RENDER_LENGTH);
    // Once the read has spent it, a short label gives the error text too.
    expect(renderLabelExpression(dmo, '${name}', context, '', { budget })).toBe(LABEL_ERROR);
    expect(renderLabelExpression(dmo, '${name}', context, '', { budget: labelBudget() })).toBe(
      'Concept Name',
    );
  });

  /**
   * A model of `count` components, each with a name and a documentation of `length` characters, as
   * the review measured large reads (issue #484's third review), and its figures in one view.
   */
  function manyConcepts(count: number, length: number) {
    const words = 'The application component holds the claims of the customer. ';
    const documentation = words.repeat(Math.ceil(length / words.length)).slice(0, length);
    const concepts = Array.from({ length: count }, (_, at) =>
      createObject('ApplicationComponent', {
        id: `c${at}`,
        name: `Component ${at}`,
        documentation: `${documentation}${at}`,
      }),
    );
    const figures = concepts.map((_, at) =>
      createObject('DiagramModelArchimateObject', { id: `f${at}`, archimateElement: `c${at}` }),
    );
    const view = createObject('ArchimateDiagramModel', { id: 'v', name: 'V', children: figures });
    const model = modelWith(createModel('Large'), {
      application: { elements: concepts },
      diagrams: { elements: [view] },
    });
    return labelContext(indexModel(model));
  }

  /** Renders the labels of a read with one budget, giving how many gave the error text. */
  function readOf(
    context: LabelContext,
    ids: readonly string[],
    value: string,
    renderLength?: number,
  ) {
    const budget = labelBudget();
    const work: LabelWork = { characters: 0, properties: 0 };
    let errors = 0;
    for (const id of ids) {
      const label = renderLabelExpression(object(context, id), value, context, '', {
        budget,
        work,
        ...(renderLength === undefined ? {} : { renderLength }),
      });
      if (label === LABEL_ERROR) {
        errors += 1;
      }
    }
    return { errors, work };
  }

  it('keeps a large legitimate read well within the work of one read', () => {
    // 10,000 figures with a documentation of 600 characters gave 215 labels the error text; with
    // 2,000 characters they take some 450 million characters, less than a third of the budget.
    const ids = (prefix: string, count: number) =>
      Array.from({ length: count }, (_, at) => `${prefix}${at}`);
    const large = manyConcepts(10_000, 2_000);
    const view = readOf(large, ids('f', 10_000), '${name}\n${documentation}');
    expect(view.errors).toBe(0);
    expect(view.work.characters).toBeLessThan(LABEL_READ_WORK / 3);
    // 20,000 labels of the model tree with a documentation of 300 characters gave 994 error texts;
    // they take some 190 million, a seventh of it, with the work of their passes and prefixes.
    const tree = readOf(
      manyConcepts(20_000, 300),
      ids('c', 20_000),
      '${name}: ${documentation}',
      4_096,
    );
    expect(tree.errors).toBe(0);
    expect(tree.work.characters).toBeLessThan(LABEL_READ_WORK / 7);
    // The same 10,000 labels in the model tree, showing their documentation three times at the
    // tree's bound of 4,096 characters, take some 940 million, less than two thirds of it, where
    // they took nearly all of a budget of a billion (issue #501's second review).
    const three = readOf(
      large,
      ids('c', 10_000),
      '${name} (${type})\n${documentation}\n${documentation}\n${documentation}',
      4_096,
    );
    expect(three.errors).toBe(0);
    expect(three.work.characters).toBeLessThan(LABEL_READ_WORK * 0.7);
  });

  it("bounds a read of the review's chain to the work of a few dozen of its labels", () => {
    // 200 figures of the chain took 14 s in one read; within the budget about 2.5 s, the work of
    // some 53 labels.
    const { context, dmo } = objectFixture({ conceptProperties: chain(6_000, 9) });
    const alone = measured(context, dmo, '${propertiesvalues}');
    expect(alone.label).toBe(LABEL_RECURSION_ERROR);
    expect(200 * alone.work.characters).toBeGreaterThan(LABEL_READ_WORK);
    expect(LABEL_READ_WORK / alone.work.characters).toBeLessThan(60);
  });

  it('renders with a shorter render length, with work in proportion to it', () => {
    // A label of which only the start is shown, as the model tree's, renders 4,096 characters of
    // 108 kB, and takes the work of those.
    const { context, dmo } = objectFixture({ documentation: long });
    const work: LabelWork = { characters: 0, properties: 0 };
    const short = renderLabelExpression(dmo, '${documentation}', context, '', {
      work,
      renderLength: 4_096,
    });
    expect(short).toBe(long.slice(0, 4_096) + LABEL_CUT);
    expect(work.characters).toBeGreaterThan(0);
    expect(work.characters).toBeLessThan(30 * 4_096);
    // A short text renders as with the full length.
    expect(
      renderLabelExpression(dmo, '${name} (${type})', context, '', { renderLength: 4_096 }),
    ).toBe('Concept Name (Business Actor)');
    // The review's values that each bring in the next match, the last of 108 kB: 200 of them
    // build a text at the bound for each, so the label's work follows its render length.
    const chained = Array.from({ length: 200 }, (_, at) =>
      property(`p${at}`, `\${property:p${at + 1}}x`),
    );
    const many = objectFixture({ conceptProperties: [...chained, property('p200', long)] });
    const full = measured(many.context, many.dmo, '${propertiesvalues}');
    expect(full.label).toBe(long.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
    const spent: LabelWork = { characters: 0, properties: 0 };
    const label = renderLabelExpression(many.dmo, '${propertiesvalues}', many.context, '', {
      work: spent,
      renderLength: 4_096,
    });
    expect(label).toBe(long.slice(0, 4_096) + LABEL_CUT);
    expect(spent.characters).toBeLessThan(LABEL_WORK_PER_CHARACTER * 4_096);
    expect(full.work.characters).toBeGreaterThan(20 * spent.characters);
  });

  it("reads the properties of an object against the read's budget, not the label's own bound", () => {
    // An object with more properties than a tree label's bound holds at `PROPERTY_WORK` each
    // renders in the tree as in a view (issue #484's fourth review): the count is the model's.
    const count = Math.ceil((LABEL_WORK_PER_CHARACTER * 4_096) / PROPERTY_WORK) + 100;
    const { context, dmo } = objectFixture({
      conceptName: 'A',
      conceptProperties: Array.from({ length: count }, (_, at) => property(`k${at}`, `v${at}`)),
    });
    const expression = '${name} (${property:k0})';
    expect(renderLabelExpression(dmo, expression, context, '', { renderLength: 4_096 })).toBe(
      'A (v0)',
    );
    expect(renderLabelExpression(dmo, expression, context, '')).toBe('A (v0)');
    // The read's budget still counts them.
    const work: LabelWork = { characters: 0, properties: 0 };
    const budget = labelBudget();
    renderLabelExpression(dmo, expression, context, '', { work, budget, renderLength: 4_096 });
    expect(work.properties).toBe(count);
    expect(LABEL_READ_WORK - budget.remaining).toBeGreaterThanOrEqual(count * PROPERTY_WORK);
  });

  it('expands a long value only as far as the bound, so a label that ends shows its start', () => {
    // A value with a `$` was expanded whole, for each distinct match, before the text was built
    // and cut: 36 million characters for these 12 MB, and 33 million for 350 values of 95 kB.
    const documentation = 'Costs $5. ' + 'z'.repeat(12_000_000);
    const doc = objectFixture({ documentation });
    const long = measured(doc.context, doc.dmo, '${doc} ${documentation}');
    expect(long.label).toBe(documentation.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
    expect(long.work.characters).toBeLessThan(30 * LABEL_RENDER_LENGTH);
    // Without a `$`, the value goes in as far as the bound only.
    const plain = objectFixture({ documentation: documentation.replaceAll('$', 'E') });
    const inserted = measured(plain.context, plain.dmo, '${doc} ${documentation}');
    expect(inserted.label).toBe(long.label.replaceAll('$', 'E'));
    expect(inserted.work.characters).toBeLessThan(30 * LABEL_RENDER_LENGTH);
    const value = 'Price $5. ' + 'z'.repeat(95_000);
    const many = objectFixture({
      conceptProperties: Array.from({ length: 350 }, (_, at) =>
        property(`b${at}`, `${value}${at}`),
      ),
    });
    const expression = Array.from({ length: 350 }, (_, at) => `\${property:b${at}}`).join('');
    const values = measured(many.context, many.dmo, expression);
    expect(values.label).toBe(value.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
    expect(values.work.characters).toBeLessThan(30 * LABEL_RENDER_LENGTH);
  });

  it('cuts between grapheme clusters, keeping a letter with its marks and an emoji sequence whole', () => {
    const accented = createObject('DiagramModelNote', {
      id: 'note',
      content: 'e\u0301'.repeat(6_000),
    });
    expect(render(detached(accented), accented, '${content}')).toBe(
      'e\u0301'.repeat((LABEL_LENGTH - LABEL_CUT.length - 1) / 2) + LABEL_CUT,
    );
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    const families = createObject('DiagramModelNote', {
      id: 'note',
      content: family.repeat(2_000),
    });
    expect(render(detached(families), families, '${content}')).toBe(
      family.repeat(Math.floor((LABEL_LENGTH - LABEL_CUT.length) / family.length)) + LABEL_CUT,
    );
  });

  it('cuts a run of flags between two flags, wherever the run starts', () => {
    // Regional indicators pair from the start of their run: looking for the clusters from the
    // middle of a run paired them the other way, and cut a flag in two.
    const flag = '\u{1F1F3}\u{1F1F1}';
    for (const before of ['', 'a', 'ab', 'abc']) {
      const note = createObject('DiagramModelNote', {
        id: 'note',
        content: before + flag.repeat(3_000),
      });
      const flags = Math.floor((LABEL_LENGTH - LABEL_CUT.length - before.length) / flag.length);
      expect(render(detached(note), note, '${content}'), before).toBe(
        before + flag.repeat(flags) + LABEL_CUT,
      );
    }
  });

  it('cuts without leaving half of a surrogate pair, and keeps a label of the bound whole', () => {
    const note = createObject('DiagramModelNote', {
      id: 'note',
      content: 'a'.repeat(LABEL_LENGTH - LABEL_CUT.length - 1) + '\u{1F600}b',
    });
    const label = render(detached(note), note, '${content}');
    expect(label).toBe('a'.repeat(LABEL_LENGTH - LABEL_CUT.length - 1) + LABEL_CUT);
    const exact = createObject('DiagramModelNote', {
      id: 'note',
      content: 'a'.repeat(LABEL_LENGTH),
    });
    expect(render(detached(exact), exact, '${content}')).toBe('a'.repeat(LABEL_LENGTH));
  });
});

describe('the relationships that the connection prefixes look at (issue #501)', () => {
  const KINDS = [
    'connection',
    'composition',
    'aggregation',
    'assignment',
    'realization',
    'serving',
    'access',
    'influence',
    'triggering',
    'flow',
    'specialization',
    'association',
  ];
  const EVERY_PREFIX = KINDS.flatMap((kind) => [
    `$${kind}:source{name}`,
    `$${kind}:target{name}`,
  ]).join('|');

  /**
   * One concept with `count` relationships at each end, of three classes in turn and one
   * association last, shown by `figures` figures of a view.
   */
  function oneConcept(count: number, figures: number) {
    const types = ['FlowRelationship', 'ServingRelationship', 'TriggeringRelationship'] as const;
    const others = Array.from({ length: count }, (_, at) =>
      createObject('BusinessActor', { id: `o${at}`, name: `O${at}` }),
    );
    const relationships = Array.from({ length: count }, (_, at) => [
      createObject(
        at === count - 1 ? 'AssociationRelationship' : (types[at % 3] ?? 'FlowRelationship'),
        {
          id: `out${at}`,
          source: 'c',
          target: `o${at}`,
        },
      ),
      createObject(
        at === count - 1 ? 'AssociationRelationship' : (types[(at + 1) % 3] ?? 'FlowRelationship'),
        {
          id: `in${at}`,
          source: `o${at}`,
          target: 'c',
        },
      ),
    ]).flat();
    const view = createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'V',
      children: Array.from({ length: figures }, (_, at) =>
        createObject('DiagramModelArchimateObject', { id: `f${at}`, archimateElement: 'c' }),
      ),
    });
    const model = modelWith(createModel('One concept'), {
      business: {
        elements: [createObject('BusinessActor', { id: 'c', name: 'C' }), ...others],
      },
      relations: { elements: relationships },
      diagrams: { elements: [view] },
    });
    const inMemory = labelContext(indexModel(model));
    // Counts the questions that the renderer asks of the context.
    const asked: string[] = [];
    const context: LabelContext = {
      ...(inMemory.model === undefined ? {} : { model: inMemory.model }),
      byId: (id) => inMemory.byId(id),
      parentOf: (object) => inMemory.parentOf(object),
      relationships: (concept, end) => {
        asked.push(`${end} ${String(Reflect.get(concept, 'id'))}`);
        return inMemory.relationships(concept, end);
      },
    };
    return { context, asked };
  }

  it('finds the first relationship of each kind in model order', () => {
    const { context } = oneConcept(10, 1);
    const parts = renderLabelExpression(object(context, 'f0'), EVERY_PREFIX, context).split('|');
    const found = Object.fromEntries(
      KINDS.flatMap((kind) => [`${kind}:source`, `${kind}:target`]).map((prefix, at) => [
        prefix,
        parts[at],
      ]),
    );
    // Out of the concept: flow, serving, triggering, … and the association last; into it:
    // serving, triggering, flow, ….
    expect(found).toMatchObject({
      'flow:target': 'O0',
      'serving:target': 'O1',
      'triggering:target': 'O2',
      'association:target': 'O9',
      'serving:source': 'O0',
      'triggering:source': 'O1',
      'flow:source': 'O2',
      'association:source': 'O9',
      'connection:source': '',
      'assignment:target': '',
    });
  });

  it('looks at the relationships of a concept once per read, whatever its labels show', () => {
    // A concept shown 300 times with 2,000 relationships at each end, and a label of every prefix:
    // a search of its relationships for each prefix of each label looked at 24 × 300 × 2,000.
    const count = 2_000;
    const figures = 300;
    const { context, asked } = oneConcept(count, figures);
    const work: LabelWork = { characters: 0, properties: 0, relationships: 0 };
    const budget = labelBudget();
    const labels = Array.from({ length: figures }, (_, at) =>
      renderLabelExpression(object(context, `f${at}`), EVERY_PREFIX, context, '', {
        work,
        budget,
      }),
    );
    // Each end of the concept once, for the whole read.
    expect(asked.toSorted()).toEqual(['source c', 'target c']);
    // Its relationships once, and the four classes of them for each prefix of each label: linear
    // in the relationships and the labels, not their product.
    expect(work.relationships).toBe(2 * count + figures * 2 * KINDS.length * 4);
    // They count against the read's budget, as the rest of the labels' work.
    expect(LABEL_READ_WORK - budget.remaining).toBe(work.characters);
    expect(work.characters).toBeGreaterThan((work.relationships ?? 0) * RELATIONSHIP_WORK);
    // Every label renders, the same.
    expect(new Set(labels)).toEqual(new Set([labels[0]]));
    expect(labels[0]?.split('|')[19]).toBe('O0');
  });

  it("counts a figure's connections in the view that a prefix looks at", () => {
    const { context } = oneConcept(2, 1);
    const figure = object(context, 'f0');
    const connections = Array.from({ length: 5 }, (_, at) =>
      createObject('DiagramModelConnection', { id: `x${at}`, source: 'f0', target: 'f0' }),
    );
    const connected = { ...figure, sourceConnections: connections } as ModelObject;
    const work: LabelWork = { characters: 0, properties: 0, relationships: 0 };
    renderLabelExpression(connected, '$flow:target{name}', context, '', { work });
    // The five connections in the view, then the concept's two relationships out of it and their
    // two classes.
    expect(work.relationships).toBe(5 + 2 + 2);
  });
});

describe("the work of the passes and the prefixes of a label (issue #501's review)", () => {
  /** Renders a label with a budget of its own, giving its text, its counts, and what it spent. */
  function spent(context: LabelContext, target: ModelObject, value: string, renderLength?: number) {
    const work: LabelWork = { characters: 0, properties: 0, passes: 0, prefixes: 0 };
    const budget = labelBudget();
    const label = renderLabelExpression(target, value, context, '', {
      work,
      budget,
      ...(renderLength === undefined ? {} : { renderLength }),
    });
    return { label, work, spent: LABEL_READ_WORK - budget.remaining };
  }

  it('counts each pass of the renderers against the read', () => {
    const { context, dmo } = objectFixture();
    // A text without a match ends after one pass; one with a match takes a second to see it stay.
    const plain = spent(context, dmo, 'Plain text');
    expect(plain.label).toBe('Plain text');
    expect(plain.work.passes).toBe(1);
    expect(plain.work.prefixes).toBe(0);
    expect(plain.spent).toBe(plain.work.characters);
    expect(plain.spent).toBeGreaterThanOrEqual(PASS_WORK);
    const name = spent(context, dmo, '${name}');
    expect(name.label).toBe('Concept Name');
    expect(name.work.passes).toBe(2);
    expect(name.spent).toBeGreaterThanOrEqual(2 * PASS_WORK + PREFIX_WORK);
  });

  it('counts the lookup of each prefix once per label, against the read', () => {
    const { context, dmo } = objectFixture();
    const value = '${name} $model{name} $view{name} $model{type} ${type} $view{name}';
    const many = spent(context, dmo, value);
    expect(many.label).toBe('Concept Name Model Name View Name  Business Actor View Name');
    // The object, the model, and the view: each found once, whichever renderer asks.
    expect(many.work.prefixes).toBe(3);
    expect(many.spent).toBe(many.work.characters);
    expect(many.spent).toBeGreaterThanOrEqual(
      (many.work.passes ?? 0) * PASS_WORK + 3 * PREFIX_WORK,
    );
    // A connection prefix's lookup counts too, also when the concept has no relationships.
    const connection = spent(
      context,
      dmo,
      '$flow:source{name}$serving:source{name}$flow:target{name}$serving:target{name}',
    );
    expect(connection.label).toBe('');
    expect(connection.work.prefixes).toBe(4);
    expect(connection.work.passes).toBe(2);
    expect(connection.spent).toBeGreaterThanOrEqual(2 * PASS_WORK + 4 * PREFIX_WORK);
  });

  it("counts the passes and the prefixes against the read only, not the label's own bound", () => {
    // A label's own bound follows its render length: at 7 characters, 2,240 characters of work,
    // less than its two passes and its prefix count; it still renders.
    const { context, dmo } = objectFixture();
    const short = spent(context, dmo, '${name}', 7);
    expect(LABEL_WORK_PER_CHARACTER * 7).toBeLessThan(2 * PASS_WORK + PREFIX_WORK);
    expect(short.label).toBe(`Concept${LABEL_CUT}`);
    expect(short.work.passes).toBe(2);
    expect(short.spent).toBeGreaterThan(LABEL_WORK_PER_CHARACTER * 7);
  });
});
