// The Validator in the touch shell (touch-shell-plan §2.7, #176), after Archi's Validator view
// (com.archimatetool.hammer/src/com/archimatetool/hammer/view/ValidatorView.java) as the classic
// shell's Validator panel shows it: the issues of the last validation of the open model in the
// categories Errors, Warnings, and Advice, with their counts, or OK, and whether the model changed
// since (#307), which the count beside the view tells too. `Validate` validates again with
// the rules to check (`Rules…`, kept for this browser); a tap on an issue shows its object (Reveal
// Object): a concept's sheet, a view opened, or a component selected in its opened view; an issue's
// `Explanation` shows Archi's explanation of it (Show Explanation Hint). The read, the wording, the
// categories, and where an object shows are both shells' (`model/validation.ts`,
// `@webarchi/editing`'s validator). The objects whose stored ID no new object may have show
// before the issues, each with `New ID` for an editor, which repairs it (issue #459;
// `model/idRepair.ts`); Archi does not have them.

import type { ValidationIssue } from '@webarchi/app-api-client';
import { categoryRows, placeOf, selectedKind, type IssueRow } from '@webarchi/editing';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { conceptQuery, readQuery, useModel, viewQuery } from '../api/queries.ts';
import { ValidatorPreferences } from '../dialog/ValidatorPreferences.tsx';
import { ClassIcon } from '../icons.tsx';
import { NotReadAgain } from '../KeptContent.tsx';
import { useIdRepair, useInvalidIdTexts } from '../model/idRepair.ts';
import {
  changedSince,
  LEVEL_ICONS,
  requestValidation,
  translateWith,
  validationQuery,
  type InvalidIdObject,
  type IssueLevel,
} from '../model/validation.ts';
import { enabledRules, subscribeRules } from '../model/validatorRules.ts';
import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';
import type { ModelObject } from './ObjectDetails.tsx';

/** Where the object of an issue shows: a concept's sheet, or a view with a component selected. */
export type Revealed =
  | { readonly kind: 'object'; readonly object: ModelObject }
  | { readonly kind: 'view'; readonly viewId: string; readonly componentId?: string };

/** What the count beside the view tells of the last validation. */
export interface ValidationCount {
  readonly count: number;
  /** The highest level of its issues. */
  readonly level: IssueLevel | undefined;
  /** Whether the model changed since, so that they may be out of date. */
  readonly changed: boolean;
}

/** The count of the issues of the last validation, or nothing before one. */
export function useValidationCount(modelId: string): ValidationCount | undefined {
  const validation = useQuery({ ...validationQuery(modelId, enabledRules), enabled: false });
  const model = useModel(modelId);
  const data = validation.data;
  if (data === undefined) {
    return undefined;
  }
  const { issues, invalidIds } = data;
  // An ID to repair counts as an error: the model cannot be exported with it, or its export is
  // refused where it comes in again.
  const level = (['error', 'warning', 'advice'] as const).find(
    (each) =>
      (each === 'error' && invalidIds.length > 0) || issues.some((issue) => issue.level === each),
  );
  return {
    count: issues.length + invalidIds.length,
    level,
    changed: changedSince(data, model.data),
  };
}

/** The objects whose ID no new object may have, each with its repair for an editor (#459). */
function InvalidIds({
  modelId,
  entries,
  fetching,
}: {
  modelId: string;
  entries: readonly InvalidIdObject[];
  /** Whether a validation is under way, or the last one got no answer: the entries are from before. */
  fetching: boolean;
}) {
  const { t } = useTranslation();
  const textsOf = useInvalidIdTexts();
  const { canRepair, busy, repair } = useIdRepair(modelId);
  if (entries.length === 0) {
    return null;
  }
  const title = t('validator.invalidIds.title');
  return (
    <section className={cls('section')}>
      <h3 className={cls('sectionHeading')}>{title}</h3>
      <p className={cls('muted', 'pickerNote')}>{t('validator.invalidIds.intro')}</p>
      <ul className={cls('rows')} aria-label={title}>
        {entries.map((entry, index) => {
          const texts = textsOf(entry);
          return (
            // The ID may be any text, and repeat across kinds: the place in the list is the key.
            <li key={`${String(index)}-${entry.kind}`} className={cls('issue', 'invalidId')}>
              <span className={cls('rowText')}>
                <span className={cls('issueObject')}>
                  <ClassIcon type={entry.type} className={cls('listIcon')} />
                  {texts.label}
                </span>
                <span className={cls('muted', 'invalidIdText')}>
                  {entry.name === '' ? '' : `${texts.id} `}
                  {texts.problem}
                </span>
              </span>
              {canRepair ? (
                <button
                  type="button"
                  className={cls('fieldSwitch')}
                  aria-label={t('validator.invalidIds.repairFor', { object: texts.label })}
                  disabled={busy || fetching}
                  onClick={() => {
                    void repair(entry);
                  }}
                >
                  {t('validator.invalidIds.repair')}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ValidatorSheet({
  modelId,
  open,
  onClose,
  onReveal,
}: {
  modelId: string;
  open: boolean;
  onClose: () => void;
  /** Shows the object of an issue, once it is known to be in the model. */
  onReveal: (revealed: Revealed) => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const model = useModel(modelId);
  // The rules that are on when a validation runs; a change applies to the next one, as in Archi.
  const rules = useSyncExternalStore(subscribeRules, enabledRules);
  // It validates when it first opens, as the classic panel does, and keeps the result until the
  // next `Validate`.
  const validation = useQuery({
    ...validationQuery(modelId, enabledRules),
    enabled: open && rules.length > 0,
  });
  const { failed, unanswered } = panelReads(validation);
  const [preferences, setPreferences] = useState(false);
  const [explained, setExplained] = useState<string | undefined>(undefined);
  const [missing, setMissing] = useState(false);
  const categories = useMemo(
    () =>
      validation.data === undefined
        ? []
        : categoryRows(validation.data, undefined, translateWith(t)),
    // The texts follow the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [validation.data, t, i18n.language],
  );

  /** Shows an issue's object where it is (ValidatorView.selectObjects). */
  const reveal = async (issue: ValidationIssue) => {
    setMissing(false);
    const place = placeOf(issue);
    try {
      if (place.kind === 'tree') {
        // The concept is read first: one that left the model since says so, as in the classic
        // shell, where its sheet would fail.
        await readQuery(client, conceptQuery(modelId, place.id));
        onReveal({
          kind: 'object',
          object: {
            id: place.id,
            kind: selectedKind(issue.object),
            type: issue.object.type,
            label: issue.object.label,
          },
        });
        return;
      }
      const content = await readQuery(client, viewQuery(modelId, place.viewId));
      if (place.kind === 'component' && content.versions[place.componentId] === undefined) {
        setMissing(true);
        return;
      }
      onReveal({
        kind: 'view',
        viewId: place.viewId,
        ...(place.kind === 'component' ? { componentId: place.componentId } : {}),
      });
    } catch {
      setMissing(true);
    }
  };

  const row = ({ key, issue, texts }: IssueRow) => (
    <li key={key} className={cls('issue')}>
      <button
        type="button"
        className={cls('row')}
        onClick={() => {
          void reveal(issue);
        }}
      >
        <ClassIcon type={LEVEL_ICONS[issue.level]} className={cls('listIcon')} />
        <span className={cls('rowText')}>
          <span>{texts.description}</span>
          <span className={cls('muted', 'issueObject')}>
            <ClassIcon type={issue.object.type} className={cls('listIcon')} />
            {issue.object.label}
          </span>
        </span>
      </button>
      <button
        type="button"
        className={cls('fieldSwitch')}
        aria-expanded={explained === key}
        onClick={() => {
          setExplained(explained === key ? undefined : key);
        }}
      >
        {t('touch.validator.explanation')}
      </button>
      {explained === key ? (
        <div
          className={cls('prose', 'issueExplanation')}
          // Archi's explanations of the Validator, with escaped values: text, <p>, and <b> only.
          dangerouslySetInnerHTML={{ __html: texts.explanation }}
        />
      ) : null}
    </li>
  );

  return (
    <ModalOverlay
      className={cls('overlay')}
      isOpen={open}
      isDismissable
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <Modal className={cls('picker')}>
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          <div className={cls('pickerHead')}>
            <Heading slot="title" className={cls('pickerTitle')}>
              {t('validator.menuLabel')}
            </Heading>
            <button
              type="button"
              className={cls('barButton')}
              aria-label={t('touch.validator.close')}
              onClick={onClose}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
          <div className={cls('segments')}>
            <button
              type="button"
              className={cls('segment')}
              disabled={rules.length === 0}
              onClick={() => {
                setMissing(false);
                void requestValidation(client, modelId);
              }}
            >
              {t('validator.validate')}
            </button>
            <button
              type="button"
              className={cls('segment')}
              onClick={() => {
                setPreferences(true);
              }}
            >
              {t('touch.validator.rules')}
            </button>
          </div>
          <div className={cls('pickerBody')}>
            {missing ? (
              <p role="alert" className={cls('error', 'pickerNote')}>
                {t('validator.missing')}
              </p>
            ) : null}
            {rules.length === 0 ? (
              <p className={cls('muted', 'pickerNote')}>{t('validator.noRules')}</p>
            ) : failed !== undefined ? (
              <p role="alert" className={cls('error', 'pickerNote')}>
                {t('validator.failed', { message: failed.message })}
              </p>
            ) : validation.data === undefined ? (
              <p role="status" className={cls('muted', 'pickerNote')}>
                {t('validator.validating')}
              </p>
            ) : (
              <>
                {/* Over the issues of before while it validates again, as in the classic panel. */}
                <p role="status" className={cls('muted', 'pickerNote')}>
                  {validation.isFetching
                    ? t('validator.validating')
                    : t('validator.validated', {
                        model: model.data?.name ?? '',
                        // In the interface's language, as the classic Validator (ADR-0013).
                        time: new Intl.DateTimeFormat(i18n.language, {
                          timeStyle: 'medium',
                        }).format(new Date(validation.data.validatedAt)),
                      })}
                  {!validation.isFetching && changedSince(validation.data, model.data) ? (
                    <span className={cls('changed')}> {t('validator.changed')}</span>
                  ) : null}
                </p>
                <InvalidIds
                  modelId={modelId}
                  entries={validation.data.invalidIds}
                  fetching={validation.isFetching || unanswered.length > 0}
                />
                {categories.length === 0 ? (
                  <p className={cls('pickerNote')}>
                    <ClassIcon type="ValidatorOk" className={cls('listIcon')} />
                    {validation.data.invalidIds.length > 0
                      ? t('validator.invalidIds.nothingElse')
                      : t('validator.ok.description')}
                  </p>
                ) : null}
                {categories.map((category) => (
                  <section key={category.level} className={cls('section')}>
                    <h3 className={cls('sectionHeading')}>{category.text}</h3>
                    <ul className={cls('rows')} aria-label={category.text}>
                      {category.issues.map(row)}
                    </ul>
                  </section>
                ))}
                <NotReadAgain unanswered={unanswered} />
              </>
            )}
          </div>
          {preferences ? (
            <ValidatorPreferences
              onClose={() => {
                setPreferences(false);
              }}
            />
          ) : null}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
