// What the touch shell shows and edits of an object of the model (touch-shell-plan §2.6 and §2.7,
// #173), in the view's details sheet and in the sheet of an object found by the search or in
// Browse, with every field of the classic shell's properties panel for these kinds
// (`workbench/properties/PropertiesPanel.tsx`, Archi's property sections):
// - a concept: name, documentation in Markdown, specialization, what its class adds (access type,
//   directed, strength, junction type), its properties, and its relations and views (the Analysis
//   tab), each read while its part of the sheet is in sight (#307);
// - a folder: name (kept by a top-level folder), documentation, properties, and the label expression
//   of its contents with WebArchi's preview;
// - the model: name, file, purpose, and properties, its ARM settings, and its appearance defaults
//   (`ModelSettings.tsx`, #176);
// - and "About this type", the hint of the object's class (`AboutType.tsx`, #176).
// Each edit applies to the object shown, through the same hooks as the classic shell
// (`model/propertyEdits.ts`, ADR-0020); a reader reads the fields. A concept's specialization opens
// the Specializations Manager, and its properties the Properties Manager (#176).

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ConceptViewsResponse, RelationsResponse } from '@webarchi/app-api-client';
import { useEffect, useMemo, useState, type RefCallback } from 'react';
import type { AppearanceDefaults, ArmSettings } from '@webarchi/core';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import {
  conceptQuery,
  conceptViewsQuery,
  folderQuery,
  relationsQuery,
  useModel,
} from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { KeptContent, useKept } from '../KeptContent.tsx';
import { useDraft } from '../model/draft.ts';
import { PREVIEW_MAX_LENGTH, useLabelPreview, type PreviewScope } from '../model/labelPreview.ts';
import {
  accessTypeEdit,
  ACCESS_TYPES,
  directedEdit,
  documentationEdit,
  folderLabelExpressionEdit,
  junctionTypeEdit,
  JUNCTION_TYPES,
  keepsName,
  purposeEdit,
  specializationEdit,
  specializationsOf,
  strengthEdit,
  useEditSelection,
  useRenameSelection,
  type AccessType,
} from '../model/propertyEdits.ts';
import type { SelectedObject } from '../model/selected.ts';
import { openSpecializationsManager } from '../model/managers.ts';
import { forgetCreated, wasCreated } from '../model/newModel.ts';
import { cls } from './classes.ts';
import { Check, Choice, Field, onFieldKey, Section, TextArea, TextInput } from './ObjectFields.tsx';
import { AboutType } from './AboutType.tsx';
import { useInSight } from './inSight.ts';
import { AppearanceDefaultsSection, ArmSettingsSection } from './ModelSettings.tsx';
import { PropertyList } from './PropertyList.tsx';

/** An object of the model, as the search, Browse, or a relation names it. */
export interface ModelObject {
  readonly id: string;
  readonly kind: 'model' | 'element' | 'relationship' | 'view' | 'folder';
  readonly type: string;
  readonly label: string;
  /** The type of a folder, such as user or business: a top-level folder stays where it is. */
  readonly folderType?: string;
}

/** The edits of one object shown, as the classic panel's fields make them for a selection. */
function useObjectEdits(modelId: string, object: SelectedObject, canEdit: boolean) {
  const { id, kind, type, label, folderType } = object;
  const selection = useMemo(
    () => [{ id, kind, type, label, ...(folderType === undefined ? {} : { folderType }) }],
    [id, kind, type, label, folderType],
  );
  const edit = useEditSelection({ modelId, selection, canEdit });
  const rename = useRenameSelection({ modelId, selection, canEdit });
  return { edit, rename };
}

function Failed({ message }: { message: string }) {
  const { t } = useTranslation();
  return (
    <p role="alert" className={cls('error')}>
      {t('touch.details.failed', { message })}
    </p>
  );
}

function Reading() {
  const { t } = useTranslation();
  return (
    <p role="status" className={cls('muted')}>
      {t('touch.details.loading')}
    </p>
  );
}

/** A part of a concept's details that is read only while it is in sight. */
interface ConceptPart<Data> {
  /** The ref of the part. */
  readonly place: RefCallback<Element>;
  readonly read: UseQueryResult<Data>;
}

/** The relations and the views of a concept, as its details show them. */
export interface ConceptParts {
  readonly relations: ConceptPart<RelationsResponse>;
  readonly views: ConceptPart<ConceptViewsResponse>;
  /** Why those in sight could not be read again; one out of sight is read again when it shows. */
  readonly unanswered: readonly Error[];
}

/**
 * The relations and the views of a concept, each read while its part of the details is in sight, and not
 * for every selection or in a folded sheet (#307), as the classic shell reads them while its Analysis tab
 * shows. What was read stays when the part goes out of sight.
 */
export function useConceptParts(modelId: string, conceptId: string): ConceptParts {
  const [relationsPlace, relationsShow] = useInSight();
  const [viewsPlace, viewsShow] = useInSight();
  const relations = useQuery({ ...relationsQuery(modelId, conceptId), enabled: relationsShow });
  const views = useQuery({ ...conceptViewsQuery(modelId, conceptId), enabled: viewsShow });
  return {
    relations: { place: relationsPlace, read: relations },
    views: { place: viewsPlace, read: views },
    unanswered: [
      ...(relationsShow ? panelReads(relations).unanswered : []),
      ...(viewsShow ? panelReads(views).unanswered : []),
    ],
  };
}

/** An object in such a part. */
interface PartRow {
  readonly id: string;
  readonly type: string;
  readonly text: string;
}

/** A part as a list of objects to open, under its heading. */
function PartList<Data extends object>({
  heading,
  part: { place, read },
  rowsOf,
  onOpen,
}: {
  heading: string;
  part: ConceptPart<Data>;
  rowsOf: (data: Data) => readonly PartRow[];
  onOpen: (row: PartRow) => void;
}) {
  const { t } = useTranslation();
  const { failed } = panelReads(read);
  const rows = read.data === undefined ? undefined : rowsOf(read.data);
  return (
    <Section heading={heading} place={place}>
      {failed !== undefined ? (
        <Failed message={failed.message} />
      ) : rows === undefined ? (
        <Reading />
      ) : rows.length === 0 ? (
        <p className={cls('muted')}>{t('touch.details.none')}</p>
      ) : (
        <ul className={cls('list')}>
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className={cls('listButton')}
                onClick={() => {
                  onOpen(row);
                }}
              >
                <ClassIcon type={row.type} className={cls('listIcon')} />
                {row.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

interface ConceptDetailsProps {
  readonly modelId: string;
  readonly conceptId: string;
  readonly canEdit: boolean;
  readonly onChoose: (object: ModelObject) => void;
  readonly onOpenView: (viewId: string) => void;
}

/**
 * A concept's details: its fields, its properties, its relations, and its views. A relation
 * chosen shows its own details (`onChoose`); a view opens (`onOpenView`), which leaves the sheets
 * that cover it.
 */
export function ConceptDetails(props: ConceptDetailsProps) {
  const parts = useConceptParts(props.modelId, props.conceptId);
  return <ConceptContent {...props} parts={parts} />;
}

/** The same, for a sheet whose other controls go by the parts too. */
export function ConceptContent({
  modelId,
  conceptId,
  canEdit,
  onChoose,
  onOpenView,
  parts,
}: ConceptDetailsProps & { readonly parts: ConceptParts }) {
  const { t } = useTranslation();
  const concept = useQuery(conceptQuery(modelId, conceptId));
  const { failed, unanswered } = panelReads(concept);
  if (failed !== undefined) {
    return <Failed message={failed.message} />;
  }
  if (concept.data === undefined) {
    return <Reading />;
  }
  const data = concept.data;
  const object: SelectedObject = {
    id: data.id,
    kind: data.kind,
    type: data.type,
    label: data.name,
  };
  return (
    <KeptContent unanswered={[...unanswered, ...parts.unanswered]}>
      <ConceptFields modelId={modelId} object={object} concept={data} canEdit={canEdit} />
      <Section heading={t('touch.details.properties')}>
        <PropertyList modelId={modelId} object={object} canEdit={canEdit} />
      </Section>
      <PartList
        heading={t('touch.details.relations')}
        part={parts.relations}
        rowsOf={({ items }) => items.map(({ relationship }) => relationship)}
        onOpen={({ id, type, text }) => {
          onChoose({ id, kind: 'relationship', type, label: text });
        }}
      />
      <AboutType subject={{ kind: data.kind, type: data.type }} />
      <PartList
        heading={t('touch.details.views')}
        part={parts.views}
        rowsOf={({ items }) => items.map(({ id, type, label }) => ({ id, type, text: label }))}
        onOpen={({ id }) => {
          onOpenView(id);
        }}
      />
    </KeptContent>
  );
}

/** The concept as its read gives it, for its fields. */
interface ConceptRead {
  readonly name: string;
  readonly type: string;
  readonly documentation: string;
  readonly version: string;
  readonly specializations: readonly { readonly id: string; readonly name: string }[];
  readonly accessType?: string;
  readonly directed?: boolean;
  readonly strength?: string;
  readonly junctionType?: string;
}

/** The Main tab of a concept (Archi's sections of its class). */
function ConceptFields({
  modelId,
  object,
  concept,
  canEdit,
}: {
  modelId: string;
  object: SelectedObject;
  concept: ConceptRead;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const { edit, rename } = useObjectEdits(modelId, object, canEdit);
  const model = useModel(modelId);
  const { version } = concept;
  const profiles = specializationsOf(model.data?.profiles, concept.type, concept.specializations);
  return (
    <>
      <TextInput
        label={t('touch.fields.name')}
        value={concept.name}
        version={version}
        readOnly={!canEdit}
        onCommit={rename}
      />
      <TextArea
        label={t('touch.fields.documentation')}
        value={concept.documentation}
        version={version}
        readOnly={!canEdit}
        markdown
        onCommit={(text, typedAt) => {
          edit(t('editing.labels.setDocumentation'), typedAt, documentationEdit(text));
        }}
      />
      <Choice
        label={t('touch.fields.specialization')}
        value={concept.specializations[0]?.id ?? ''}
        disabled={!canEdit}
        options={[
          { value: '', label: t('properties.none') },
          ...profiles.map((each) => ({ value: each.id, label: each.name })),
        ]}
        onChange={(chosen) => {
          edit(
            t('editing.labels.setSpecialization'),
            version,
            specializationEdit(concept.type, chosen),
          );
        }}
      />
      {canEdit ? (
        <button
          type="button"
          className={cls('fieldSwitch', 'manage')}
          onClick={() => {
            openSpecializationsManager(concept.type);
          }}
        >
          {t('managers.specializations.open')}
        </button>
      ) : null}
      {concept.accessType === undefined ? null : (
        <Choice
          label={t('touch.fields.accessType')}
          value={concept.accessType}
          disabled={!canEdit}
          options={ACCESS_TYPES}
          onChange={(chosen) => {
            edit(t('editing.labels.setAccessType'), version, accessTypeEdit(chosen as AccessType));
          }}
        />
      )}
      {concept.directed === undefined ? null : (
        <Check
          label={t('touch.fields.directed')}
          checked={concept.directed}
          disabled={!canEdit}
          onChange={(directed) => {
            edit(t('editing.labels.setDirected'), version, directedEdit(directed));
          }}
        />
      )}
      {concept.strength === undefined ? null : (
        <TextInput
          label={t('touch.fields.strength')}
          value={concept.strength}
          version={version}
          readOnly={!canEdit}
          onCommit={(strength, typedAt) => {
            edit(t('editing.labels.setStrength'), typedAt, strengthEdit(strength));
          }}
        />
      )}
      {concept.junctionType === undefined ? null : (
        <Choice
          label={t('touch.fields.junctionType')}
          value={concept.junctionType}
          disabled={!canEdit}
          options={JUNCTION_TYPES}
          onChange={(chosen) => {
            edit(t('editing.labels.setJunctionType'), version, junctionTypeEdit(chosen));
          }}
        />
      )}
    </>
  );
}

/** A folder's details: name, documentation, properties, and the label of its contents. */
export function FolderDetails({
  modelId,
  folderId,
  canEdit,
}: {
  modelId: string;
  folderId: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const folder = useQuery(folderQuery(modelId, folderId));
  const { failed, unanswered } = panelReads(folder);
  if (failed !== undefined) {
    return <Failed message={failed.message} />;
  }
  if (folder.data === undefined) {
    return <Reading />;
  }
  const { data } = folder;
  const object: SelectedObject = {
    id: data.folder.id,
    kind: 'folder',
    type: data.folder.type,
    label: data.folder.label,
    ...(data.folder.folderType === undefined ? {} : { folderType: data.folder.folderType }),
  };
  return (
    <KeptContent unanswered={unanswered}>
      <FolderFields
        modelId={modelId}
        object={object}
        name={data.folder.name}
        documentation={data.documentation}
        expression={data.labelExpression ?? ''}
        version={data.version}
        canEdit={canEdit}
      />
      <Section heading={t('touch.details.properties')}>
        <PropertyList modelId={modelId} object={object} canEdit={canEdit} />
      </Section>
      <AboutType subject={{ kind: 'folder', type: 'Folder' }} />
    </KeptContent>
  );
}

function FolderFields({
  modelId,
  object,
  name,
  documentation,
  expression,
  version,
  canEdit,
}: {
  modelId: string;
  object: SelectedObject;
  name: string;
  documentation: string;
  expression: string;
  version: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const { edit, rename } = useObjectEdits(modelId, object, canEdit);
  return (
    <>
      <TextInput
        label={t('touch.fields.name')}
        value={name}
        version={version}
        // A top-level folder keeps its name (FolderSection).
        readOnly={!canEdit || keepsName(object)}
        onCommit={rename}
      />
      <TextArea
        label={t('touch.fields.documentation')}
        value={documentation}
        version={version}
        readOnly={!canEdit}
        markdown
        onCommit={(text, typedAt) => {
          edit(t('editing.labels.setDocumentation'), typedAt, documentationEdit(text));
        }}
      />
      <LabelExpression
        modelId={modelId}
        id={`${object.id}-label`}
        preview={{ kind: 'folder', folderId: object.id }}
        expression={expression}
        version={version}
        readOnly={!canEdit}
        onCommit={(typed, typedAt) => {
          edit(t('editing.labels.setExpression'), typedAt, folderLabelExpressionEdit(typed));
        }}
      />
    </>
  );
}

/**
 * A label expression (LabelRendererSection): of a folder's contents, or of the selected components
 * of a view (#175), applied when the field is left or on Ctrl+Enter, with WebArchi's preview of
 * the label that the folder's first item or the shown component gets for the expression being
 * typed (`model/labelPreview.ts`).
 */
export function LabelExpression<Version>({
  modelId,
  id,
  preview,
  expression,
  version,
  readOnly,
  onCommit,
}: {
  modelId: string;
  /** The field's ID. */
  id: string;
  preview: PreviewScope;
  expression: string;
  /** The version(s) of what the field shows, as read. */
  version: Version;
  readOnly: boolean;
  onCommit: (expression: string, version: Version) => void;
}) {
  const { t } = useTranslation();
  const kept = useKept();
  const label = t('touch.fields.labelExpression');
  const { draft, change, commit, leave, giveUp } = useDraft(label, expression, version, onCommit);
  const { settled, previewable, rendered } = useLabelPreview({ modelId, text: draft, preview });
  const result = rendered.data;
  return (
    <>
      <Field label={label} htmlFor={id}>
        <textarea
          id={id}
          className={cls('input', 'textArea')}
          placeholder={t('properties.label.placeholder')}
          value={draft}
          readOnly={readOnly || kept}
          rows={3}
          onChange={(event) => {
            change(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            onFieldKey(event, { apply: commit, giveUp, lines: true });
          }}
          onBlur={leave}
        />
      </Field>
      <Field
        label={
          result?.object === undefined
            ? t('touch.fields.preview')
            : t('touch.fields.previewOf', { name: result.object.name })
        }
      >
        <output className={cls('prose', 'labelPreview')} aria-label={t('touch.fields.preview')}>
          {!previewable
            ? t('properties.label.previewTooLong', { max: PREVIEW_MAX_LENGTH })
            : rendered.isError
              ? t('properties.label.previewFailed')
              : (result?.text ??
                (settled === ''
                  ? t('properties.label.noExpression')
                  : preview.kind === 'folder' && result !== undefined && result.object === undefined
                    ? t('properties.label.noItem')
                    : ''))}
        </output>
      </Field>
    </>
  );
}

/** The model's details: name, file, purpose, properties, ARM settings, and appearance defaults. */
export function ModelDetails({ modelId, canEdit }: { modelId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const model = useModel(modelId);
  // A model just created in the library has its name chosen to type over, once (`newModel.ts`).
  const [naming] = useState(() => wasCreated(modelId));
  useEffect(() => {
    if (naming) {
      forgetCreated(modelId);
    }
  }, [naming, modelId]);
  const { failed, unanswered } = panelReads(model);
  if (failed !== undefined) {
    return <Failed message={failed.message} />;
  }
  if (model.data === undefined) {
    return <Reading />;
  }
  const { data } = model;
  const object: SelectedObject = {
    id: modelId,
    kind: 'model',
    type: 'ArchimateModel',
    label: data.name,
  };
  return (
    <KeptContent unanswered={unanswered}>
      <ModelFields
        modelId={modelId}
        object={object}
        naming={naming && canEdit}
        name={data.name}
        file={data.source ?? ''}
        purpose={data.purpose}
        version={data.version}
        canEdit={canEdit}
      />
      <Section heading={t('touch.details.properties')}>
        <PropertyList modelId={modelId} object={object} canEdit={canEdit} />
      </Section>
      <ModelSettingsSections
        arm={data.arm}
        appearance={data.appearance}
        version={data.version}
        canEdit={canEdit}
      />
      <AboutType subject={{ kind: 'model', type: 'ArchimateModel' }} />
    </KeptContent>
  );
}

/** The model's ARM settings and appearance defaults (#176), each change one edit of the model. */
function ModelSettingsSections({
  arm,
  appearance,
  version,
  canEdit,
}: {
  arm: ArmSettings;
  appearance: AppearanceDefaults;
  version: string;
  canEdit: boolean;
}) {
  const kept = useKept();
  return (
    <>
      <ArmSettingsSection settings={arm} version={version} canEdit={canEdit} />
      <AppearanceDefaultsSection
        shown={{ defaults: appearance, version }}
        canEdit={canEdit && !kept}
      />
    </>
  );
}

function ModelFields({
  modelId,
  object,
  naming,
  name,
  file,
  purpose,
  version,
  canEdit,
}: {
  modelId: string;
  object: SelectedObject;
  /** Whether the name is chosen to type over, for a model just created. */
  naming: boolean;
  name: string;
  file: string;
  purpose: string;
  version: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const { edit, rename } = useObjectEdits(modelId, object, canEdit);
  return (
    <>
      <TextInput
        label={t('touch.fields.name')}
        value={name}
        version={version}
        readOnly={!canEdit}
        selected={naming}
        onCommit={rename}
      />
      {file === '' ? null : (
        <TextInput
          label={t('touch.fields.file')}
          value={file}
          version={version}
          readOnly
          onCommit={() => undefined}
        />
      )}
      <TextArea
        label={t('touch.fields.purpose')}
        value={purpose}
        version={version}
        readOnly={!canEdit}
        markdown
        onCommit={(text, typedAt) => {
          edit(t('editing.labels.setPurpose'), typedAt, purposeEdit(text));
        }}
      />
    </>
  );
}
