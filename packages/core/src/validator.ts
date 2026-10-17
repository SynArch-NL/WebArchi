// The model validator: the eight checks of Archi's Validator, with the levels Error, Warning, and
// Advice, over an in-memory model.
//
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md), com.archimatetool.hammer:
//   validation/Validator.java                         the targets, the order of the checks, and
//                                                     the categories
//   validation/checkers/InvalidRelationsChecker.java  Illegal relation (Error)
//   validation/checkers/UnusedElementsChecker.java    Unused Element (Warning)
//   validation/checkers/UnusedRelationsChecker.java   Unused Relation (Warning)
//   validation/checkers/EmptyViewsChecker.java        Empty View (Advice)
//   validation/checkers/ViewpointChecker.java         Concept in Viewpoint (Warning)
//   validation/checkers/NestedElementsChecker.java    Visual Nesting (Advice)
//   validation/checkers/DuplicateElementChecker.java  Possible duplicate (Warning)
//   validation/checkers/JunctionsChecker.java         Junction relationships (Error)
//   validation/issues/*.java                          an issue's level and object
// with ArchiLabelProvider.getLabel (com.archimatetool.editor/…/ui/ArchiLabelProvider.java) for the
// labels of the objects, and DiagramModelUtils.isArchimateConceptReferencedInDiagrams
// (com.archimatetool.editor/…/model/DiagramModelUtils.java) for the use of a concept in views.
//
// Deviations from Archi:
// - An issue holds the facts of its texts (the objects, their classes, names, and labels, the
//   view, and the viewpoint), not the texts; the interface words them (ADR-0013).
// - The checks to run are an argument instead of Archi's preferences, and the relationship matrix
//   is an argument as in the relationship rules (ADR-0003).
// - DuplicateElementChecker compares every pair of elements; here the elements are grouped by
//   class and name, which gives the same issues in the same order in linear time.
// - An object whose reference is missing (a relationship without an end, a diagram object without
//   its element) is skipped where Archi would fail; Archi's model checker refuses such a model.

import {
  DEFAULT_NAMES,
  type ConceptType,
  type ElementType,
  type RelationshipType,
} from './generated/metamodel.ts';
import type {
  ArchimateDiagramModel,
  ArchimateModel,
  DiagramModelArchimateConnection,
  DiagramModelArchimateObject,
  ModelObject,
} from './generated/model-types.ts';
import { isConceptType, isElementType, isRelationshipType } from './metamodel.ts';
import { indexModel, relationshipGraphOf, visitModel, type IdentifiableObject } from './model.ts';
import {
  getAllRelationshipsForConcept,
  isValidRelationship,
  type ConceptRef,
} from './relationship-rules.ts';
import type { RelationshipsMatrix } from './relationships-matrix.ts';
import { defaultName } from './tree.ts';
import { getViewpoint, isAllowedConcept } from './viewpoints.ts';

/** The checks of the validator, in the order in which Archi runs them. */
export const VALIDATION_CHECKS = [
  'invalidRelations',
  'unusedElements',
  'unusedRelations',
  'emptyViews',
  'viewpoint',
  'nesting',
  'duplicateElements',
  'junctions',
] as const;

export type ValidationCheck = (typeof VALIDATION_CHECKS)[number];

/** Whether a value names a check of the validator. */
export function isValidationCheck(value: unknown): value is ValidationCheck {
  return (VALIDATION_CHECKS as readonly unknown[]).includes(value);
}

/** The levels of an issue, in the order of Archi's categories. */
export const ISSUE_LEVELS = ['error', 'warning', 'advice'] as const;

export type IssueLevel = (typeof ISSUE_LEVELS)[number];

/** The level of the issues of each check (ErrorType, WarningType, AdviceType). */
export const CHECK_LEVELS: Readonly<Record<ValidationCheck, IssueLevel>> = {
  invalidRelations: 'error',
  unusedElements: 'warning',
  unusedRelations: 'warning',
  emptyViews: 'advice',
  viewpoint: 'warning',
  nesting: 'advice',
  duplicateElements: 'warning',
  junctions: 'error',
};

/** An object of an issue: a concept, a view, or an ArchiMate object in a view. */
export interface IssueObject {
  readonly id: string;
  readonly kind: 'element' | 'relationship' | 'view' | 'component';
  /** The class of the object; for a component, the class of its element. */
  readonly type: string;
  /** The name as Archi's `getName` answers it, empty when it has none; a component's is its element's. */
  readonly name: string;
  /** Archi's label: the name, or the default name of the class when the name is empty. */
  readonly label: string;
  /** For a component: the ID of its element. */
  readonly conceptId?: string;
}

/** One issue of the validator. */
export interface ValidationIssue {
  readonly check: ValidationCheck;
  readonly level: IssueLevel;
  /** The object the issue is about (Archi `IIssue.getObject`). */
  readonly object: IssueObject;
  /** Illegal relation: the source and target of the relationship. */
  readonly source?: IssueObject;
  readonly target?: IssueObject;
  /** Concept in Viewpoint and Visual Nesting: the view of the component. */
  readonly view?: IssueObject;
  /** Concept in Viewpoint: the viewpoint of the view. */
  readonly viewpoint?: { readonly id: string; readonly name: string };
  /** Visual Nesting: the component that the object is nested in. */
  readonly parent?: IssueObject;
}

export interface ValidateOptions {
  /** The checks to run; all of them unless given (Archi's preferences are all on by default). */
  readonly checks?: Iterable<ValidationCheck>;
  /** The relationship matrix of the rules; the generated one unless given. */
  readonly matrix?: RelationshipsMatrix;
}

/** What the validator looks at (Validator.getArchimateElements, …Relationships, …Views). */
export interface ValidationTargets {
  /** Every element, Junctions included, in model order. */
  readonly elements: readonly IdentifiableObject[];
  /** Every relationship, in model order. */
  readonly relationships: readonly IdentifiableObject[];
  /** Every ArchiMate view, in model order; sketch and canvas views are left out. */
  readonly views: readonly ArchimateDiagramModel[];
}

/** The elements, relationships, and ArchiMate views of a model, as Archi's Validator collects them. */
export function validationTargets(model: ArchimateModel): ValidationTargets {
  const elements: IdentifiableObject[] = [];
  const relationships: IdentifiableObject[] = [];
  const views: ArchimateDiagramModel[] = [];
  visitModel(model, (object) => {
    if (isRelationshipType(object.eClass)) {
      relationships.push(object as IdentifiableObject);
    } else if (isElementType(object.eClass)) {
      elements.push(object as IdentifiableObject);
    } else if (object.eClass === 'ArchimateDiagramModel') {
      views.push(object);
    }
  });
  return { elements, relationships, views };
}

/** The relationship types that nesting may show (NestedElementsChecker.isNestedTypeRelationship). */
const NESTING_TYPES: ReadonlySet<string> = new Set<RelationshipType>([
  'CompositionRelationship',
  'SpecializationRelationship',
  'AggregationRelationship',
  'AssignmentRelationship',
  'RealizationRelationship',
  'AccessRelationship',
]);

/** A concept as the relationship rules see it. */
function conceptRef(concept: IdentifiableObject): ConceptRef {
  return { id: concept.id, type: concept.eClass as ConceptType };
}

function nameOf(object: ModelObject): string {
  const name = (object as { readonly name?: unknown }).name;
  return typeof name === 'string' ? name : '';
}

/** ArchiLabelProvider.getLabel: the name, or the default name of the class. */
function labelOf(className: string, name: string): string {
  if (name.length > 0) {
    return name;
  }
  return isConceptType(className) ? DEFAULT_NAMES[className] : defaultName(className);
}

function issueObject(object: IdentifiableObject): IssueObject {
  const name = nameOf(object);
  const kind = isRelationshipType(object.eClass)
    ? 'relationship'
    : isElementType(object.eClass)
      ? 'element'
      : 'view';
  return { id: object.id, kind, type: object.eClass, name, label: labelOf(object.eClass, name) };
}

/** A component as an issue's object: Archi labels it by its element (getAdaptableObject). */
function componentObject(
  component: DiagramModelArchimateObject,
  element: IdentifiableObject,
): IssueObject {
  const name = nameOf(element);
  return {
    id: component.id,
    kind: 'component',
    type: element.eClass,
    name,
    label: labelOf(element.eClass, name),
    conceptId: element.id,
  };
}

/** What NestedElementsChecker looks at of a parent, once for all its children. */
interface NestingParent {
  readonly connections: readonly DiagramModelArchimateConnection[];
  /** The ends of the parent element's nesting relationships in the model. */
  readonly related: ReadonlySet<string>;
}

class Validator {
  readonly #targets: ValidationTargets;
  readonly #index;
  readonly #graph;
  readonly #matrix: RelationshipsMatrix | undefined;

  constructor(model: ArchimateModel, matrix: RelationshipsMatrix | undefined) {
    this.#targets = validationTargets(model);
    this.#index = indexModel(model);
    this.#graph = relationshipGraphOf(this.#index);
    this.#matrix = matrix;
  }

  run(check: ValidationCheck): ValidationIssue[] {
    switch (check) {
      case 'invalidRelations':
        return this.#invalidRelations();
      case 'unusedElements':
        return this.#unused(this.#targets.elements, 'unusedElements');
      case 'unusedRelations':
        return this.#unused(this.#targets.relationships, 'unusedRelations');
      case 'emptyViews':
        return this.#emptyViews();
      case 'viewpoint':
        return this.#viewpoint();
      case 'nesting':
        return this.#nesting();
      case 'duplicateElements':
        return this.#duplicateElements();
      case 'junctions':
        return this.#junctions();
    }
  }

  #concept(id: string | undefined): IdentifiableObject | undefined {
    if (id === undefined) {
      return undefined;
    }
    const object = this.#index.byId.get(id);
    return object !== undefined && isConceptType(object.eClass) ? object : undefined;
  }

  #element(component: DiagramModelArchimateObject): IdentifiableObject | undefined {
    const element = this.#concept(component.archimateElement);
    return element !== undefined && isElementType(element.eClass) ? element : undefined;
  }

  /** InvalidRelationsChecker: the relationships that the rules do not allow between their ends. */
  #invalidRelations(): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const relationship of this.#targets.relationships) {
      const ends = relationship as { readonly source?: string; readonly target?: string };
      const source = this.#concept(ends.source);
      const target = this.#concept(ends.target);
      if (source === undefined || target === undefined) {
        continue;
      }
      const valid = isValidRelationship(
        this.#graph,
        conceptRef(source),
        conceptRef(target),
        relationship.eClass as RelationshipType,
        this.#matrix,
      );
      if (!valid) {
        issues.push({
          check: 'invalidRelations',
          level: 'error',
          object: issueObject(relationship),
          source: issueObject(source),
          target: issueObject(target),
        });
      }
    }
    return issues;
  }

  /** UnusedElementsChecker and UnusedRelationsChecker: the concepts that no view shows. */
  #unused(
    concepts: readonly IdentifiableObject[],
    check: 'unusedElements' | 'unusedRelations',
  ): ValidationIssue[] {
    const used = this.#usedConcepts();
    return concepts
      .filter((concept) => !used.has(concept.id))
      .map((concept) => ({ check, level: 'warning', object: issueObject(concept) }));
  }

  #used: ReadonlySet<string> | undefined;

  /** The concepts that a diagram component of any view references. */
  #usedConcepts(): ReadonlySet<string> {
    if (this.#used === undefined) {
      const used = new Set<string>();
      for (const object of this.#index.byId.values()) {
        if (object.eClass === 'DiagramModelArchimateObject' && object.archimateElement) {
          used.add(object.archimateElement);
        } else if (
          object.eClass === 'DiagramModelArchimateConnection' &&
          object.archimateRelationship
        ) {
          used.add(object.archimateRelationship);
        }
      }
      this.#used = used;
    }
    return this.#used;
  }

  /** EmptyViewsChecker: the views without any child. */
  #emptyViews(): ValidationIssue[] {
    return this.#targets.views
      .filter((view) => view.children.length === 0)
      .map((view) => ({ check: 'emptyViews', level: 'advice', object: issueObject(view) }));
  }

  /** ViewpointChecker: the ArchiMate objects whose element the view's viewpoint does not allow. */
  #viewpoint(): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const view of this.#targets.views) {
      const viewpoint = getViewpoint(view.viewpoint);
      const viewObject = issueObject(view);
      visitModel(view, (object) => {
        if (object.eClass !== 'DiagramModelArchimateObject') {
          return;
        }
        const element = this.#element(object);
        if (element !== undefined && !isAllowedConcept(viewpoint, element.eClass as ElementType)) {
          issues.push({
            check: 'viewpoint',
            level: 'warning',
            object: componentObject(object, element),
            view: viewObject,
            viewpoint: { id: viewpoint.id, name: viewpoint.name },
          });
        }
      });
    }
    return issues;
  }

  /** NestedElementsChecker: ArchiMate objects nested without a nesting relationship. */
  #nesting(): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const view of this.#targets.views) {
      const viewObject = issueObject(view);
      visitModel(view, (parent) => {
        if (parent.eClass !== 'DiagramModelArchimateObject') {
          return;
        }
        const parentElement = this.#element(parent);
        if (parentElement === undefined) {
          return;
        }
        // What the parent has for all its children: its drawn ArchiMate connections, and the
        // elements that a nesting relationship in the model joins it to, in either direction.
        let nesting: NestingParent | undefined;
        for (const child of parent.children) {
          if (child.eClass !== 'DiagramModelArchimateObject') {
            continue;
          }
          const childElement = this.#element(child);
          if (childElement === undefined) {
            continue;
          }
          nesting ??= this.#nestingParent(parent, parentElement);
          if (this.#isNestedWithoutValidRelation(nesting, child, childElement)) {
            issues.push({
              check: 'nesting',
              level: 'advice',
              object: componentObject(child, childElement),
              view: viewObject,
              parent: componentObject(parent, parentElement),
            });
          }
        }
      });
    }
    return issues;
  }

  #nestingParent(
    parent: DiagramModelArchimateObject,
    parentElement: IdentifiableObject,
  ): NestingParent {
    const connections: DiagramModelArchimateConnection[] = [];
    const add = (connection: ModelObject | undefined) => {
      if (connection?.eClass === 'DiagramModelArchimateConnection') {
        connections.push(connection);
      }
    };
    parent.sourceConnections.forEach(add);
    for (const id of parent.targetConnections) {
      add(this.#index.byId.get(id));
    }
    const related = new Set<string>();
    for (const relationship of getAllRelationshipsForConcept(
      this.#graph,
      conceptRef(parentElement),
    )) {
      if (NESTING_TYPES.has(relationship.type)) {
        related.add(relationship.source.id);
        related.add(relationship.target.id);
      }
    }
    return { connections, related };
  }

  #isNestedWithoutValidRelation(
    parent: NestingParent,
    child: DiagramModelArchimateObject,
    childElement: IdentifiableObject,
  ): boolean {
    // Nested Junctions are ignored.
    if (childElement.eClass === 'Junction') {
      return false;
    }

    // The drawn connections between the parent and the child.
    for (const drawn of parent.connections) {
      if (drawn.source !== child.id && drawn.target !== child.id) {
        continue;
      }
      const relationship = this.#concept(drawn.archimateRelationship) as
        (IdentifiableObject & { readonly source?: string; readonly target?: string }) | undefined;
      if (relationship === undefined) {
        continue;
      }
      if (!NESTING_TYPES.has(relationship.eClass)) {
        return true;
      }
      // A specialization goes the other way around: from the child to the parent.
      if (relationship.eClass === 'SpecializationRelationship') {
        if (relationship.target === childElement.id) {
          return true;
        }
      } else if (relationship.source === childElement.id) {
        return true;
      }
    }

    // A nesting relationship between the two elements in the model, in either direction.
    return !parent.related.has(childElement.id);
  }

  /**
   * DuplicateElementChecker: elements of one class with exactly the same name, Junctions excepted.
   * Archi adds the pairs it finds to a LinkedHashSet in the order of its loops, which lists every
   * group at the place of its first element, with its elements in model order.
   */
  #duplicateElements(): ValidationIssue[] {
    const groups = new Map<string, IdentifiableObject[]>();
    for (const element of this.#targets.elements) {
      if (element.eClass === 'Junction') {
        continue;
      }
      const key = `${element.eClass}\u0000${nameOf(element)}`;
      const group = groups.get(key);
      if (group === undefined) {
        groups.set(key, [element]);
      } else {
        group.push(element);
      }
    }
    const issues: ValidationIssue[] = [];
    for (const group of groups.values()) {
      if (group.length > 1) {
        for (const element of group) {
          issues.push({
            check: 'duplicateElements',
            level: 'warning',
            object: issueObject(element),
          });
        }
      }
    }
    return issues;
  }

  /** JunctionsChecker: the Junctions whose relationships are not all of one type. */
  #junctions(): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const element of this.#targets.elements) {
      if (element.eClass !== 'Junction') {
        continue;
      }
      const types = new Set(
        getAllRelationshipsForConcept(this.#graph, conceptRef(element)).map(
          (relationship) => relationship.type,
        ),
      );
      if (types.size > 1) {
        issues.push({ check: 'junctions', level: 'error', object: issueObject(element) });
      }
    }
    return issues;
  }
}

/**
 * The issues of the asked checks (all unless given), as Archi's Validator collects them: the
 * errors, then the warnings, then the advice, each in the order of the checks and of the model.
 */
export function validateModel(
  model: ArchimateModel,
  options: ValidateOptions = {},
): ValidationIssue[] {
  const asked = new Set(options.checks ?? VALIDATION_CHECKS);
  const validator = new Validator(model, options.matrix);
  const byLevel: Record<IssueLevel, ValidationIssue[]> = { error: [], warning: [], advice: [] };
  for (const check of VALIDATION_CHECKS) {
    if (asked.has(check)) {
      for (const issue of validator.run(check)) {
        byLevel[issue.level].push(issue);
      }
    }
  }
  return ISSUE_LEVELS.flatMap((level) => byLevel[level]);
}

/** A category of the validator's result: the issues of one level (ErrorsCategory, …). */
export interface IssueCategory {
  readonly level: IssueLevel;
  readonly issues: readonly ValidationIssue[];
}

/**
 * The categories of a result in Archi's order, each only when it has issues; none when there is
 * no issue, which Archi shows as "OK" (Validator.validate, OKType).
 */
export function issueCategories(issues: readonly ValidationIssue[]): IssueCategory[] {
  return ISSUE_LEVELS.map((level) => ({
    level,
    issues: issues.filter((issue) => issue.level === level),
  })).filter((category) => category.issues.length > 0);
}
