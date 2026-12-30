// The edits of the properties of the selection, as Archi's property sections make them
// (AbstractECorePropertySection), for both shells (ADR-0020): an edit applies to every selected
// object that the section shows, under the command's label. The object that the panel shows, the
// first, expects the version of the read that the panel shows, so that a change by someone else
// since conflicts; the others, which the panel does not show, expect their versions as they are in the
// edit's turn, which reads them (#567).
// The edits of the fields are pure builders that a shell hands to `useEditSelection` under the
// command's label: the name (FolderSection.isNameEditable keeps a top-level folder's), the
// documentation, the model's purpose (ArchimateModelSection), the specialization
// (SpecializationSection, SetProfileCommand), the access type (AccessRelationshipSection), directed
// (AssociationRelationshipSection), the strength (InfluenceRelationshipSection), the junction type
// (JunctionTypeSection), a folder's label expression (LabelRendererSection), and a view's viewpoint
// (ViewpointSection) and connection router (DiagramModelConnectionSection).

import { useQueryClient } from '@tanstack/react-query';
import type { Operation } from '@webarchi/app-api-client';
import { compareLabels } from '@webarchi/core';
import { targetOf, together, type EditInTurn } from '@webarchi/editing';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { distinctObjects } from '../editing/deletes.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { readExpected, type Expected } from '../editing/operations.ts';
import type { SelectedObject } from './selected.ts';

/** One operation of a compound. */
type SingleOperation = Extract<Operation, { type: 'compound' }>['operations'][number];

/** Whether a selected object keeps its name: a top-level folder (FolderSection.isNameEditable). */
export function keepsName(selected: SelectedObject): boolean {
  return (
    selected.kind === 'folder' &&
    selected.folderType !== undefined &&
    selected.folderType !== 'user'
  );
}

/** Makes the operation of one selected object, or nothing when the edit does not apply to it. */
export type BuildEdit = (expected: Expected, selected: SelectedObject) => Operation | undefined;

/** Whether two targets name one object. */
export const sameTarget = (a: Expected['target'] | undefined, b: Expected['target']): boolean =>
  a?.kind === b.kind && (a.kind === 'model' || (b.kind !== 'model' && a.id === b.id));

/** What the edits of the properties apply to, as the shell gives it. */
export interface EditSelectionInput {
  readonly modelId: string;
  /** What is selected, in the order of the panel that selected it, the shown object first. */
  readonly selection: readonly SelectedObject[];
  /** Whether the user may change the model; a reader's edit only tells that it is read-only. */
  readonly canEdit: boolean;
}

/**
 * Applies an edit to every selected object: `build` makes the operation of one object from its
 * target, its expected version, and the object as the shell selected it. `version` is the version
 * of the first, as the panel read it.
 */
export function useEditSelection(input: EditSelectionInput) {
  const { t } = useTranslation();
  const { modelId, selection, canEdit } = input;
  const client = useQueryClient();
  const { run, ask, notice, fieldGoes, dropTyping } = useEditingActions();
  return useCallback(
    (label: string, version: string, build: BuildEdit) => {
      const goes = fieldGoes();
      if (!canEdit) {
        if (goes === undefined) {
          notice(t('workbench.readOnly'));
        } else {
          dropTyping(goes);
        }
        return;
      }
      // The objects that an operation can name, each once, in the order of the selection.
      const objects = distinctObjects(selection.filter((each) => targetOf(each) !== undefined));
      const [first] = objects;
      const firstTarget = first === undefined ? undefined : targetOf(first);
      if (objects.length === 1 && first !== undefined && firstTarget !== undefined) {
        const operation = build({ target: firstTarget, expected: version }, first);
        if (operation !== undefined) {
          void run(label, operation);
        }
        return;
      }
      // The object that the panel shows expects the version it was shown at, so that a change by
      // someone else since then conflicts; the others, which the panel does not show, expect
      // their versions as they are in the turn of the edit.
      const shown = first !== undefined && first === selection[0] ? firstTarget : undefined;
      const others = shown === undefined ? objects : objects.slice(1);
      const editOf = (expected: readonly Expected[]) =>
        together(
          expected.flatMap((each) => {
            const selected = objects.find((object) => sameTarget(targetOf(object), each.target));
            const operation = selected === undefined ? undefined : build(each, selected);
            return operation === undefined ? [] : [operation as SingleOperation];
          }),
        );
      const make: EditInTurn = async (_left, movedOn) => {
        // A field that goes gives its edit to the objects that are left (`model/leaving.ts`, #571); any
        // other edit is refused as a whole when one is gone.
        const leaveOutGone = goes !== undefined;
        const read = await readExpected(modelId, client, others, { leaveOutGone });
        const operation = editOf(
          shown === undefined ? read : [{ target: shown, expected: version }, ...read],
        );
        return operation && movedOn(operation);
      };
      // What it sets is known at once, and the versions are not.
      const operation = editOf(
        objects.flatMap((each) => {
          const target = targetOf(each);
          return target === undefined ? [] : [{ target, expected: '' }];
        }),
      );
      if (operation !== undefined) {
        const asked = ask(undefined, { operation });
        void run(label, make, undefined, undefined, undefined, undefined, asked);
      }
    },
    [modelId, client, selection, run, ask, fieldGoes, dropTyping, canEdit, notice, t],
  );
}

/** Renames every selected object (Archi's Name field: "Rename"). */
export function useRenameSelection(
  input: EditSelectionInput,
): (name: string, version: string) => void {
  const { t } = useTranslation();
  const edit = useEditSelection(input);
  return useCallback(
    (name: string, version: string) => {
      edit(t('editing.labels.rename'), version, renameEdit(name));
    },
    [edit, t],
  );
}

/** The name of every selected object (Archi's Name field: "Rename"). */
export const renameEdit =
  (name: string): BuildEdit =>
  ({ target, expected }) => ({
    type: 'rename',
    target,
    name,
    expected,
  });

/** The documentation of every selected object but the model ("Change Documentation"). */
export const documentationEdit =
  (documentation: string): BuildEdit =>
  ({ target, expected }) =>
    target.kind === 'model'
      ? undefined
      : { type: 'setDocumentation', target, documentation, expected };

/** The purpose of the model (ArchimateModelSection: "Change Text"). */
export const purposeEdit =
  (purpose: string): BuildEdit =>
  ({ target, expected }) =>
    target.kind === 'model' ? { type: 'setPurpose', purpose, expected } : undefined;

/**
 * The specialization of the selected concepts of a class (SpecializationSection): it applies to
 * every selected concept of that class, as SetProfileCommand.canExecute skips the others; `''`
 * takes the specialization away, from every selected concept.
 */
export const specializationEdit =
  (conceptType: string, profile: string): BuildEdit =>
  ({ target, expected }, selected) =>
    target.kind === 'concept' && (profile === '' || selected.type === conceptType)
      ? {
          type: 'setSpecialization',
          target: { kind: 'concept', id: target.id },
          ...(profile === '' ? {} : { profile }),
          expected,
        }
      : undefined;

/** A specialization as a field offers it. */
interface NamedProfile {
  readonly id: string;
  readonly name: string;
}

/**
 * The specializations of a class, sorted by name, as SpecializationSection offers them. Without those of
 * the model, which is read apart from the concept, they are the concept's `own`: its field would
 * otherwise say that it has none (#562).
 */
export function specializationsOf(
  profiles: readonly (NamedProfile & { readonly conceptType: string })[] | undefined,
  conceptType: string,
  own: readonly NamedProfile[],
): readonly NamedProfile[] {
  return profiles === undefined
    ? own
    : profiles
        .filter((each) => each.conceptType === conceptType)
        .sort((a, b) => compareLabels(a.name, b.name));
}

/** Archi's access types, in the order of its combo (AccessRelationshipSection). */
export const ACCESS_TYPES = [
  { value: 'access', label: 'Access' },
  { value: 'read', label: 'Read' },
  { value: 'write', label: 'Write' },
  { value: 'readWrite', label: 'Read/Write' },
] as const;

export type AccessType = (typeof ACCESS_TYPES)[number]['value'];

/** The access type of the selected access relationships (AccessRelationshipSection). */
export const accessTypeEdit =
  (accessType: AccessType): BuildEdit =>
  ({ target, expected }, selected) =>
    target.kind === 'concept' && selected.type === 'AccessRelationship'
      ? {
          type: 'setAccessType',
          target: { kind: 'concept', id: target.id },
          accessType,
          expected,
        }
      : undefined;

/** Whether the selected association relationships are directed (AssociationRelationshipSection). */
export const directedEdit =
  (directed: boolean): BuildEdit =>
  ({ target, expected }, selected) =>
    target.kind === 'concept' && selected.type === 'AssociationRelationship'
      ? {
          type: 'setDirected',
          target: { kind: 'concept', id: target.id },
          directed,
          expected,
        }
      : undefined;

/** The strength of the selected influence relationships (InfluenceRelationshipSection). */
export const strengthEdit =
  (strength: string): BuildEdit =>
  ({ target, expected }, selected) =>
    target.kind === 'concept' && selected.type === 'InfluenceRelationship'
      ? {
          type: 'setStrength',
          target: { kind: 'concept', id: target.id },
          strength,
          expected,
        }
      : undefined;

/** Archi's junction types, in the order of its combo (JunctionTypeSection). */
export const JUNCTION_TYPES = [
  { value: 'and', label: 'And' },
  { value: 'or', label: 'Or' },
] as const;

/** The type of the selected junctions (JunctionTypeSection): Or, or else And. */
export const junctionTypeEdit =
  (chosen: string): BuildEdit =>
  ({ target, expected }, selected) =>
    target.kind === 'concept' && selected.type === 'Junction'
      ? {
          type: 'setJunctionType',
          target: { kind: 'concept', id: target.id },
          junctionType: chosen === 'or' ? 'or' : 'and',
          expected,
        }
      : undefined;

/** The label expression of the selected folders ("Set expression", LabelRendererSection). */
export const folderLabelExpressionEdit =
  (expression: string): BuildEdit =>
  ({ target, expected }) =>
    target.kind === 'folder' && 'id' in target
      ? {
          type: 'setLabelExpression',
          target: { kind: 'folder', id: target.id },
          expression,
          expected,
        }
      : undefined;

/** The viewpoint of the selected ArchiMate views (ViewpointSection: "Viewpoint"). */
export const viewpointEdit =
  (viewpoint: string): BuildEdit =>
  ({ target, expected }, selected) =>
    target.kind === 'view' && selected.type === 'ArchimateDiagramModel'
      ? { type: 'setViewpoint', target: { kind: 'view', id: target.id }, viewpoint, expected }
      : undefined;

/**
 * The routers of a view's connections that Archi offers, in the order of its combo
 * (DiagramModelConnectionSection), with the keys of their texts: Manual and Manhattan.
 */
export const CONNECTION_ROUTERS = [
  { value: '0', text: 'views.menu.routerManual' },
  { value: '2', text: 'views.menu.routerManhattan' },
] as const;

/** The router of the selected views' connections (DiagramModelConnectionSection). */
export const connectionRouterEdit =
  (connectionRouterType: 0 | 2): BuildEdit =>
  ({ target, expected }) =>
    target.kind === 'view'
      ? {
          type: 'setConnectionRouter',
          target: { kind: 'view', id: target.id },
          connectionRouterType,
          expected,
        }
      : undefined;
