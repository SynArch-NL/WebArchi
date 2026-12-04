import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  buildMetamodel,
  parseAccessTypes,
  parseClassGroups,
  parseEcore,
  parseDefaultFolderRules,
  parseDefaultFolders,
  parseJavaConstants,
  parseJavaDefaults,
  parseJunctionTypes,
  parseLegacyNames,
  parseModelVersion,
  parseProperties,
  parseRelationships,
  parseViewpointCollections,
  parseViewpoints,
} from './archi-metamodel.mjs';
import { generateAll } from './generate.mjs';
import { languageProperties, str } from './metamodel-turtle.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ECORE_STRING = 'ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString';

const ECORE = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="model" nsURI="http://www.archimatetool.com/archimate" nsPrefix="archimate">
  <eClassifiers xsi:type="ecore:EEnum" name="FolderType">
    <eLiterals name="user"/>
    <eLiterals name="business" value="2"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Nameable" abstract="true" interface="true">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="name" eType="${ECORE_STRING}" defaultValueLiteral=""/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Documentable" abstract="true" interface="true">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="documentation" eType="${ECORE_STRING}">
      <eAnnotations source="http:///org/eclipse/emf/ecore/util/ExtendedMetaData">
        <details key="kind" value="element"/>
      </eAnnotations>
    </eStructuralFeatures>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Folder">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="type" eType="#//FolderType"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="ArchimateConcept" abstract="true" eSuperTypes="#//Nameable #//Documentable"/>
  <eClassifiers xsi:type="ecore:EClass" name="ArchimateElement" abstract="true" eSuperTypes="#//ArchimateConcept"/>
  <eClassifiers xsi:type="ecore:EClass" name="ArchimateRelationship" abstract="true" eSuperTypes="#//ArchimateConcept">
    <eStructuralFeatures xsi:type="ecore:EReference" name="source" eType="#//ArchimateConcept" resolveProxies="false"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="StructuralRelationship" abstract="true" interface="true" eSuperTypes="#//ArchimateRelationship"/>
  <eClassifiers xsi:type="ecore:EClass" name="BusinessActor" eSuperTypes="#//ArchimateElement"/>
  <eClassifiers xsi:type="ecore:EClass" name="BusinessRole" eSuperTypes="#//ArchimateElement"/>
  <eClassifiers xsi:type="ecore:EClass" name="Junction" eSuperTypes="#//ArchimateElement"/>
  <eClassifiers xsi:type="ecore:EClass" name="CompositionRelationship" eSuperTypes="#//StructuralRelationship"/>
  <eClassifiers xsi:type="ecore:EClass" name="AssociationRelationship" eSuperTypes="#//ArchimateRelationship">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="directed" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EBoolean"/>
  </eClassifiers>
</ecore:EPackage>`;

const MODEL_UTILS = `
    public static EClass[] getBusinessClasses() {
        return new EClass[] {
                IArchimatePackage.eINSTANCE.getBusinessActor(),
                IArchimatePackage.eINSTANCE.getBusinessRole()
        };
    }
    public static EClass[] getConnectorClasses() {
        return new EClass[] {
                IArchimatePackage.eINSTANCE.getJunction()
        };
    }
    public static EClass[] getRelationsClasses() {
        return new EClass[] {
                IArchimatePackage.eINSTANCE.getCompositionRelationship(),
                IArchimatePackage.eINSTANCE.getAssociationRelationship(),
        };
    }
    public static EClass[] getAllArchimateClasses() {
        ArrayList<EClass> list = new ArrayList<EClass>();
        list.addAll(Arrays.asList(getBusinessClasses()));
        return list.toArray(new EClass[list.size()]);
    }
`;

const VIEWPOINT_MANAGER = `
    private static final String BUSINESS_ELEMENTS = "$BusinessElements$"; //$NON-NLS-1$
    private static final String STRUCTURAL_RELATIONSHIPS = "$StructuralRelationships$"; //$NON-NLS-1$
        CONCEPTS_MAP.put(BUSINESS_ELEMENTS, ArchimateModelUtils.getBusinessClasses());
        CONCEPTS_MAP.put(STRUCTURAL_RELATIONSHIPS, getTypedRelationships(IArchimatePackage.eINSTANCE.getStructuralRelationship()));
`;

const RELATIONSHIPS = `<?xml version="1.0" encoding="UTF-8"?>
<relationships version="3.2">
    <source concept="BusinessActor">
        <target concept="BusinessRole" relations="co" />
        <target concept="Relationship" relations="o" />
    </source>
    <source concept="Relationship">
        <target concept="BusinessActor" relations="o" />
    </source>
</relationships>`;

const VIEWPOINTS = `<?xml version="1.0" encoding="UTF-8"?>
<viewpoints version="3.0">
    <viewpoint id="actors">
        <name xml:lang="en">Actors</name>
        <concept>BusinessActor</concept>
        <concept>$StructuralRelationships$</concept>
    </viewpoint>
    <viewpoint id="business">
        <name xml:lang="en">Business</name>
        <concept>$BusinessElements$</concept>
        <concept>BusinessActor</concept>
    </viewpoint>
</viewpoints>`;

const ELEMENT_NAMES = `# Default names
BusinessActorUIProvider_0=Business Actor
BusinessRoleUIProvider_0 = Business Role
JunctionUIProvider_0=Junction
`;

const RELATIONSHIP_NAMES = `CompositionRelationshipUIProvider_0=Composition relation
AssociationRelationshipUIProvider_0=Association relation
`;

const ACCESS_RELATIONSHIP = `
    int WRITE_ACCESS = 0; // Default
    int READ_ACCESS = 1;
    int READ_WRITE_ACCESS = 3;
`;

const JUNCTION = `
    String AND_JUNCTION_TYPE = ""; //Default   //$NON-NLS-1$
    String OR_JUNCTION_TYPE = "or";  //$NON-NLS-1$
    //String XOR_JUNCTION_TYPE = "xor";  //$NON-NLS-1$
`;

/** @returns {import('./archi-metamodel.mjs').ArchiSources} */
const ARCHIMATE_MODEL = `
    protected void addDefaultFolders() {
        int index = 0;
        createDefaultFolder(FolderType.BUSINESS, index++);
    }

    public IFolder getDefaultFolderForObject(EObject object) {
        addDefaultFolders(); // Check they haven't been deleted
        return switch(object) {
            case IBusinessActor e -> getFolder(FolderType.BUSINESS);
            case IArchimateRelationship e -> getFolder(FolderType.BUSINESS);
            case null, default -> null;
        };
    }
`;

const MODEL_MESSAGES = 'FolderType_0=User\nFolderType_2=Business\n';

const CONVERTER = `
    private static final Map<String, EClassifier> TYPE_MAP = Map.ofEntries(
        Map.entry("AndJunction", IArchimatePackage.Literals.JUNCTION),
        Map.entry("UsedByRelationship", IArchimatePackage.Literals.ASSOCIATION_RELATIONSHIP)
    );

    public EStructuralFeature getAttribute(EClass eClass, String namespace, String name) {
        if("isDirected".equals(name) && eClass == IArchimatePackage.eINSTANCE.getAssociationRelationship()) {
            return IArchimatePackage.Literals.ASSOCIATION_RELATIONSHIP__DIRECTED;
        }
        return super.getAttribute(eClass, namespace, name);
    }
`;

const MODEL_VERSION = 'public interface ModelVersion {\n    String VERSION = "5.0.0";\n}\n';

/** @returns {import('./archi-metamodel.mjs').ArchiSources} */
function sources() {
  return {
    archiCommit: 'abc123',
    archiCopyright: 'Copyright (c) Test',
    ecore: parseEcore(ECORE),
    classGroups: parseClassGroups(MODEL_UTILS),
    viewpointCollections: parseViewpointCollections(VIEWPOINT_MANAGER),
    relationshipKeys: [
      { letter: 'c', relationship: 'CompositionRelationship' },
      { letter: 'o', relationship: 'AssociationRelationship' },
    ],
    relationships: parseRelationships(RELATIONSHIPS),
    viewpoints: parseViewpoints(VIEWPOINTS),
    elementNames: parseProperties(ELEMENT_NAMES),
    relationshipNames: parseProperties(RELATIONSHIP_NAMES),
    accessTypes: parseAccessTypes(ACCESS_RELATIONSHIP),
    junctionTypes: parseJunctionTypes(JUNCTION),
    modelMessages: parseProperties(MODEL_MESSAGES),
    toolNames: parseProperties(
      [
        'FolderUIProvider_0=Folder',
        'ArchimateDiagramModelUIProvider_0=View',
        'SketchModelUIProvider_0=Sketch',
        'CanvasModelUIProvider_0=Canvas',
        'NoteUIProvider_0=Note',
        'GroupUIProvider_0=Group',
        'LineConnectionUIProvider_0=Connection',
        'DiagramImageUIProvider_0=Image',
        'DiagramModelReferenceUIProvider_0=View Reference',
        'SketchActorUIProvider_0=Actor',
        'SketchStickyUIProvider_0=Sticky',
      ].join('\n'),
    ),
    defaultFolders: parseDefaultFolders(ARCHIMATE_MODEL),
    defaultFolderRules: parseDefaultFolderRules(ARCHIMATE_MODEL),
    legacyNames: parseLegacyNames(CONVERTER),
    modelVersion: parseModelVersion(MODEL_VERSION),
  };
}

describe('parsing the Archi sources', () => {
  it('reads classes, supertypes, features, and enums from the ecore file', () => {
    const ecore = parseEcore(ECORE);
    expect(ecore.nsURI).toBe('http://www.archimatetool.com/archimate');
    expect(ecore.enums).toEqual([
      {
        name: 'FolderType',
        literals: [
          { name: 'user', value: 0, literal: 'user' },
          { name: 'business', value: 2, literal: 'business' },
        ],
      },
    ]);
    const concept = ecore.classes.find((eClass) => eClass.name === 'ArchimateConcept');
    expect(concept).toMatchObject({ abstract: true, superTypes: ['Nameable', 'Documentable'] });
    const documentation = ecore.classes.find((eClass) => eClass.name === 'Documentable')
      ?.features[0];
    expect(documentation).toMatchObject({ type: 'EString', xml: { kind: 'element' } });
  });

  it('reads the class groups and their order', () => {
    const { groups, allElementGroups } = parseClassGroups(MODEL_UTILS);
    expect(groups.get('Business')).toEqual(['BusinessActor', 'BusinessRole']);
    expect(groups.get('Relations')).toEqual(['CompositionRelationship', 'AssociationRelationship']);
    expect(allElementGroups).toEqual(['Business']);
  });

  it('fails when a class group is missing', () => {
    expect(() => parseClassGroups(MODEL_UTILS.replace('getConnectorClasses', 'getOther'))).toThrow(
      'getConnectorClasses() not found',
    );
  });

  it('reads default names, access types, and junction types', () => {
    expect(parseProperties(ELEMENT_NAMES)).toEqual(
      new Map([
        ['BusinessActorUIProvider_0', 'Business Actor'],
        ['BusinessRoleUIProvider_0', 'Business Role'],
        ['JunctionUIProvider_0', 'Junction'],
      ]),
    );
    // Java escapes non-ASCII characters in .properties files as \uXXXX.
    expect(parseProperties(String.raw`NameUIProvider_0=Caf\u00e9`)).toEqual(
      new Map([['NameUIProvider_0', 'Café']]),
    );
    expect(parseAccessTypes(ACCESS_RELATIONSHIP)).toEqual([
      { name: 'write', value: 0 },
      { name: 'read', value: 1 },
      { name: 'readWrite', value: 3 },
    ]);
    expect(parseJunctionTypes(JUNCTION)).toEqual([
      { name: 'and', value: '' },
      { name: 'or', value: 'or' },
    ]);
  });

  it('reads the default folders and the folder rules of ArchimateModel.java', () => {
    expect(parseDefaultFolders(ARCHIMATE_MODEL)).toEqual(['BUSINESS']);
    expect(parseDefaultFolderRules(ARCHIMATE_MODEL)).toEqual([
      { interfaceName: 'IBusinessActor', folderType: 'BUSINESS' },
      { interfaceName: 'IArchimateRelationship', folderType: 'BUSINESS' },
    ]);
    expect(() => parseDefaultFolders('class ArchimateModel {}')).toThrow('no default folders');
  });

  it('reads the legacy names of ConverterExtendedMetadata.java and the model version', () => {
    expect(parseLegacyNames(CONVERTER)).toEqual({
      types: [
        { legacyName: 'AndJunction', className: 'Junction' },
        { legacyName: 'UsedByRelationship', className: 'AssociationRelationship' },
      ],
      attributes: [
        { className: 'AssociationRelationship', xmlName: 'isDirected', featureName: 'directed' },
      ],
    });
    expect(() => parseLegacyNames('class ConverterExtendedMetadata {}')).toThrow(
      'no legacy type names',
    );
    expect(() =>
      parseLegacyNames(CONVERTER.replace('"isDirected".equals(name)', 'name.equals("isDirected")')),
    ).toThrow('no legacy attribute names');
    expect(parseModelVersion(MODEL_VERSION)).toBe('5.0.0');
    expect(() => parseModelVersion('interface ModelVersion {}')).toThrow('no VERSION');
  });

  it('reads the defaults of the Java implementation with their constants', () => {
    const constants = parseJavaConstants([
      'public interface IThing {\n    int POSITION_MIDDLE = 1;\n    int OTHER = -2;\n}',
    ]);
    expect(constants).toEqual(
      new Map([
        ['POSITION_MIDDLE', '1'],
        ['OTHER', '-2'],
      ]),
    );
    const source = [
      '    protected static final int TEXT_POSITION_EDEFAULT = POSITION_MIDDLE;',
      '    protected static final String NAME_EDEFAULT = ""; //$NON-NLS-1$',
      '    protected static final FolderType TYPE_EDEFAULT = FolderType.USER;',
    ].join('\n');
    expect(parseJavaDefaults(source, constants)).toEqual(
      new Map([
        ['textPosition', '1'],
        ['name', '""'],
        ['type', 'FolderType.USER'],
      ]),
    );
  });

  it('resolves qualified constants and refuses ambiguous ones', () => {
    const constants = parseJavaConstants([
      'interface IOne {\n    int MIDDLE = 1;\n    int SAME = 3;\n}',
      'interface ITwo {\n    int MIDDLE = 2;\n    int SAME = 3;\n}',
    ]);
    expect(constants.get('MIDDLE')).toBeNull();
    expect(constants.get('SAME')).toBe('3');
    expect(
      parseJavaDefaults('static final int TEXT_POSITION_EDEFAULT = IOne.SAME;', constants),
    ).toEqual(new Map([['textPosition', '3']]));
    expect(() =>
      parseJavaDefaults('static final int TEXT_POSITION_EDEFAULT = MIDDLE;', constants),
    ).toThrow('the constant MIDDLE has more than one value');
  });

  it('reads the viewpoint collections', () => {
    expect(parseViewpointCollections(VIEWPOINT_MANAGER)).toEqual([
      { token: '$BusinessElements$', group: 'Business' },
      { token: '$StructuralRelationships$', relationshipSupertype: 'StructuralRelationship' },
    ]);
  });
});

describe('buildMetamodel', () => {
  it('builds categories, relationship keys, matrix, and expanded viewpoints', () => {
    const metamodel = buildMetamodel(sources());
    expect(metamodel.elementCategories).toEqual([
      { id: 'business', elementTypes: ['BusinessActor', 'BusinessRole'] },
      { id: 'connector', elementTypes: ['Junction'] },
    ]);
    expect(metamodel.relationshipKeys).toEqual([
      { letter: 'c', relationshipType: 'CompositionRelationship' },
      { letter: 'o', relationshipType: 'AssociationRelationship' },
    ]);
    expect(metamodel.relationshipMatrix.sources[0]).toEqual({
      source: 'BusinessActor',
      targets: [
        { target: 'BusinessRole', keys: 'co' },
        { target: 'Relationship', keys: 'o' },
      ],
    });
    expect(metamodel.viewpoints.list).toEqual([
      {
        id: 'actors',
        name: 'Actors',
        elementTypes: ['BusinessActor'],
        relationshipTypes: ['CompositionRelationship'],
      },
      {
        id: 'business',
        name: 'Business',
        elementTypes: ['BusinessActor', 'BusinessRole'],
        relationshipTypes: [],
      },
    ]);
  });

  it('derives the EMF default values', () => {
    const metamodel = buildMetamodel(sources());
    const attribute = (/** @type {string} */ className) =>
      metamodel.classes.find((eClass) => eClass.name === className)?.attributes[0];
    expect(attribute('Nameable')?.defaultValue).toBe('');
    expect(attribute('Documentable')).toMatchObject({ defaultValue: null, xmlKind: 'element' });
    expect(attribute('Folder')?.defaultValue).toBe('user');
    expect(attribute('AssociationRelationship')?.defaultValue).toBe(false);
  });

  it('rejects an element type that is missing from the categories', () => {
    const input = sources();
    input.classGroups.groups.set('Business', ['BusinessActor']);
    expect(() => buildMetamodel(input)).toThrow('missing [BusinessRole]');
  });

  it('rejects unknown and duplicate key letters', () => {
    const unknown = sources();
    unknown.relationships = parseRelationships(
      RELATIONSHIPS.replace('relations="co"', 'relations="cx"'),
    );
    expect(() => buildMetamodel(unknown)).toThrow(
      'unknown key "x" for BusinessActor -> BusinessRole',
    );

    const duplicate = sources();
    duplicate.relationships = parseRelationships(
      RELATIONSHIPS.replace('relations="co"', 'relations="cC"'),
    );
    expect(() => buildMetamodel(duplicate)).toThrow('duplicate key "C"');
  });

  it('rejects unknown concepts in the matrix and the viewpoints', () => {
    const matrix = sources();
    matrix.relationships = parseRelationships(RELATIONSHIPS.replace('"BusinessRole"', '"Nobody"'));
    expect(() => buildMetamodel(matrix)).toThrow('unknown target concept "Nobody"');

    const viewpoint = sources();
    viewpoint.viewpoints = parseViewpoints(VIEWPOINTS.replace('>BusinessActor<', '>Nobody<'));
    expect(() => buildMetamodel(viewpoint)).toThrow(
      'unknown concept "Nobody" in viewpoint "actors"',
    );
  });

  it('keeps the default names and value lists', () => {
    const metamodel = buildMetamodel(sources());
    expect(metamodel.defaultNames).toEqual([
      { type: 'BusinessActor', name: 'Business Actor' },
      { type: 'BusinessRole', name: 'Business Role' },
      { type: 'Junction', name: 'Junction' },
      { type: 'CompositionRelationship', name: 'Composition relation' },
      { type: 'AssociationRelationship', name: 'Association relation' },
    ]);
    expect(metamodel.junctionTypes.map((type) => type.name)).toEqual(['and', 'or']);
  });

  it('keeps the folder types with their labels, the default folders, and the folder rules', () => {
    const metamodel = buildMetamodel(sources());
    expect(metamodel.folderTypes).toEqual([
      { name: 'user', value: 0, label: 'User' },
      { name: 'business', value: 2, label: 'Business' },
    ]);
    expect(metamodel.defaultFolders).toEqual(['business']);
    expect(metamodel.defaultFolderRules).toEqual([
      { className: 'BusinessActor', folderType: 'business' },
      { className: 'ArchimateRelationship', folderType: 'business' },
    ]);
    const owner = metamodel.classes.find((eClass) => eClass.name === 'ArchimateRelationship');
    expect(owner?.featureOrder).toEqual(['source']);
  });

  it('rejects a folder rule for an unknown class and a folder type without a label', () => {
    const unknownClass = sources();
    unknownClass.defaultFolderRules.push({
      interfaceName: 'IBusinessPerson',
      folderType: 'BUSINESS',
    });
    expect(() => buildMetamodel(unknownClass)).toThrow(
      'folder rule for unknown class BusinessPerson',
    );

    const noLabel = sources();
    noLabel.modelMessages.delete('FolderType_2');
    expect(() => buildMetamodel(noLabel)).toThrow('no label for folder type business');
  });

  it('rejects a concept type without a default name', () => {
    const input = sources();
    input.elementNames.delete('JunctionUIProvider_0');
    expect(() => buildMetamodel(input)).toThrow('no default name for Junction');
  });

  it('keeps the default names of folders, views, and diagram components, and rejects one that is missing', () => {
    expect(buildMetamodel(sources()).toolDefaultNames).toEqual([
      { type: 'Folder', name: 'Folder' },
      { type: 'ArchimateDiagramModel', name: 'View' },
      { type: 'SketchModel', name: 'Sketch' },
      { type: 'CanvasModel', name: 'Canvas' },
      { type: 'DiagramModelNote', name: 'Note' },
      { type: 'DiagramModelGroup', name: 'Group' },
      { type: 'DiagramModelConnection', name: 'Connection' },
      { type: 'DiagramModelImage', name: 'Image' },
      { type: 'DiagramModelReference', name: 'View Reference' },
      { type: 'SketchModelActor', name: 'Actor' },
      { type: 'SketchModelSticky', name: 'Sticky' },
    ]);
    const input = sources();
    input.toolNames.delete('SketchModelUIProvider_0');
    expect(() => buildMetamodel(input)).toThrow('no default name for SketchModel');
  });

  it('keeps the namespace, the model version, and the legacy names', () => {
    const metamodel = buildMetamodel(sources());
    expect(metamodel.namespace).toBe('http://www.archimatetool.com/archimate');
    expect(metamodel.modelVersion).toBe('5.0.0');
    expect(metamodel.legacyTypeNames).toContainEqual({
      legacyName: 'UsedByRelationship',
      className: 'AssociationRelationship',
    });
    expect(metamodel.legacyAttributeNames).toEqual([
      { className: 'AssociationRelationship', xmlName: 'isDirected', featureName: 'directed' },
    ]);
  });

  it('rejects legacy names of unknown or abstract classes and unknown features', () => {
    const unknownClass = sources();
    unknownClass.legacyNames.types.push({
      legacyName: 'Network',
      className: 'CommunicationNetwork',
    });
    expect(() => buildMetamodel(unknownClass)).toThrow(
      'Network maps to unknown class CommunicationNetwork',
    );

    const abstractClass = sources();
    abstractClass.legacyNames.types.push({ legacyName: 'Thing', className: 'ArchimateElement' });
    expect(() => buildMetamodel(abstractClass)).toThrow('Thing maps to unknown class');

    const unknownFeature = sources();
    unknownFeature.legacyNames.attributes.push({
      className: 'BusinessActor',
      xmlName: 'relationship',
      featureName: 'archimateRelationship',
    });
    expect(() => buildMetamodel(unknownFeature)).toThrow(
      'unknown feature BusinessActor.archimateRelationship',
    );
  });

  it('rejects an EObject reference without allowed classes', () => {
    const input = sources();
    input.ecore = parseEcore(
      ECORE.replace(
        '<eStructuralFeatures xsi:type="ecore:EAttribute" name="type" eType="#//FolderType"/>',
        '<eStructuralFeatures xsi:type="ecore:EAttribute" name="type" eType="#//FolderType"/>' +
          '<eStructuralFeatures xsi:type="ecore:EReference" name="things" upperBound="-1"' +
          ' eType="ecore:EClass http://www.eclipse.org/emf/2002/Ecore#//EObject" containment="true"/>',
      ),
    );
    expect(() => buildMetamodel(input)).toThrow(
      'no allowed classes for the EObject reference Folder.things',
    );
  });

  it('uses the default of the Java implementation where it differs from the ecore', () => {
    const input = sources();
    input.javaDefaults = new Map([
      [
        'AssociationRelationship',
        new Map([
          ['directed', 'true'],
          ['name', '""'],
        ]),
      ],
      ['Folder', new Map([['type', 'FolderType.BUSINESS']])],
    ]);
    const metamodel = buildMetamodel(input);
    const attribute = (/** @type {string} */ className, /** @type {string} */ name) =>
      metamodel.classes
        .find((eClass) => eClass.name === className)
        ?.attributes.find((item) => item.name === name);
    expect(attribute('AssociationRelationship', 'directed')?.defaultValue).toBe(true);
    expect(attribute('Folder', 'type')?.defaultValue).toBe('business');
    // The ecore of the inherited feature is unchanged.
    expect(attribute('Nameable', 'name')?.defaultValue).toBe('');
  });

  it('rejects a Java default that is not a value of its type', () => {
    const constant = sources();
    constant.javaDefaults = new Map([
      ['AssociationRelationship', new Map([['directed', 'IAssociation.UNKNOWN']])],
    ]);
    expect(() => buildMetamodel(constant)).toThrow(
      'Java default IAssociation.UNKNOWN is not a boolean',
    );
  });

  it('rejects a different Java default for an inherited feature or an unknown feature', () => {
    const inherited = sources();
    inherited.javaDefaults = new Map([['BusinessActor', new Map([['name', '"Actor"']])]]);
    expect(() => buildMetamodel(inherited)).toThrow(
      'impl/BusinessActor.java: the inherited feature name has another default',
    );
    const unknown = sources();
    unknown.javaDefaults = new Map([['BusinessActor', new Map([['colour', 'null']])]]);
    expect(() => buildMetamodel(unknown)).toThrow(
      'impl/BusinessActor.java: default for unknown feature colour',
    );
  });

  it('rejects duplicate key letters in relationships-keys.xml', () => {
    const input = sources();
    input.relationshipKeys.push({ letter: 'C', relationship: 'AssociationRelationship' });
    expect(() => buildMetamodel(input)).toThrow('duplicate key letter "C"');
  });
});

describe('the generated files', () => {
  it('are current with archi-master (run "pnpm generate:metamodel" if this fails)', async () => {
    const { outputs } = await generateAll(REPO_ROOT);
    const outdated = outputs
      .filter(({ path, content }) => readFileSync(join(REPO_ROOT, path), 'utf8') !== content)
      .map(({ path }) => path);
    expect(outdated).toEqual([]);
  }, 30_000);
});

describe('the Turtle renderer', () => {
  it('escapes quotes, backslashes, and every control character', () => {
    const backslash = String.fromCharCode(92);
    expect(str(`say "hi"`)).toBe(String.raw`"say \"hi\""`);
    expect(str(`a${backslash}b`)).toBe(`"a${backslash}${backslash}b"`);
    expect(str('line\nnext\ttab')).toBe(String.raw`"line\nnext\ttab"`);
    expect(str('\u0001\u0008\u000c\u007f')).toBe(String.raw`"\u0001\b\f\u007F"`);
  });

  it('rejects two concept classes that would declare the same am: property', () => {
    const metamodel = buildMetamodel(sources());
    const composition = metamodel.classes.find(
      (eClass) => eClass.name === 'CompositionRelationship',
    );
    const directed = metamodel.classes
      .find((eClass) => eClass.name === 'AssociationRelationship')
      ?.attributes.find((attribute) => attribute.name === 'directed');
    if (!composition || !directed) {
      throw new Error('fixture lacks the classes of this test');
    }
    composition.attributes.push(directed);
    expect(() => languageProperties(metamodel)).toThrow(
      /am:directed would be declared by both \w+\.directed and \w+\.directed/,
    );
  });
});
