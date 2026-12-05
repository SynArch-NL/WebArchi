// The questions of the touch shell's `⊕` after its target (touch-shell-plan §2.4, #172): which
// relationship, as buttons with the Magic Connector's phrases, forward and then in reverse
// ("Serves", "Served by"); and, when a relationship of the chosen type exists between the two
// already, whether to reference it or create a new one, as the classic shell's New Connection
// question asks (CreateDiagramArchimateConnectionWithDialogCommand). On a phone they are sheets
// from the bottom edge; on wider screens, panels in the middle.

import type { RelationshipType } from '@webarchi/core';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../icons.tsx';
import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';
import type { RelationshipOption } from './connectTargets.ts';

/** The phrase of a relationship type, forward or in reverse, as the Magic Connector's menus say. */
export function usePhrase(): (option: RelationshipOption) => string {
  const { t } = useTranslation();
  return ({ type, reverse }) =>
    t(
      `views.magic.${reverse ? 'reverse' : 'forward'}.${type}` as 'views.magic.forward.ServingRelationship',
    );
}

export function RelationshipChoice({
  source,
  target,
  options,
  onChoose,
  onCancel,
}: {
  /** The names of the two ends, as the question names them. */
  source: string;
  target: string;
  options: readonly RelationshipOption[];
  onChoose: (option: RelationshipOption) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const phrase = usePhrase();
  const forward = options.filter((option) => !option.reverse);
  const reverse = options.filter((option) => option.reverse);
  const row = (option: RelationshipOption) => (
    <li key={`${option.type}:${String(option.reverse)}`}>
      <button
        type="button"
        className={cls('row')}
        onClick={() => {
          onChoose(option);
        }}
      >
        <ClassIcon type={option.type} className={cls('listIcon')} />
        <span className={cls('rowText')}>{phrase(option)}</span>
      </button>
    </li>
  );
  return (
    <ModalOverlay
      className={cls('overlay', 'sheetOverlay')}
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
    >
      <Modal className={cls('choiceSheet')}>
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          <Heading slot="title" className={cls('pickerTitle')}>
            {t('touch.connect.title', { source, target })}
          </Heading>
          <ul className={cls('rows')} aria-label={t('touch.connect.forward', { source, target })}>
            {forward.map(row)}
          </ul>
          {reverse.length === 0 ? null : (
            <>
              <h3 className={cls('sectionHeading', 'choiceHeading')}>
                {t('touch.connect.reverse', { source, target })}
              </h3>
              <ul
                className={cls('rows')}
                aria-label={t('touch.connect.reverse', { source, target })}
              >
                {reverse.map(row)}
              </ul>
            </>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/** A relationship of the chosen type that exists between the two ends already. */
export interface ExistingRelationship {
  readonly id: string;
  readonly label: string;
}

export function ExistingChoice({
  type,
  source,
  target,
  relationships,
  onChoose,
}: {
  type: RelationshipType;
  source: string;
  target: string;
  relationships: readonly ExistingRelationship[];
  /** The relationship to reference, or nothing for a new one. */
  onChoose: (id: string | undefined) => void;
}) {
  const { t } = useTranslation();
  return (
    // Escape or a tap outside creates a new relationship, as the classic shell's question takes
    // Escape as "New".
    <ModalOverlay
      className={cls('overlay', 'sheetOverlay')}
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) {
          onChoose(undefined);
        }
      }}
    >
      <Modal className={cls('choiceSheet')}>
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          <Heading slot="title" className={cls('pickerTitle')}>
            {t('views.newConnection.title')}
          </Heading>
          <p className={cls('pickerNote')}>{t('views.newConnection.exists', { source, target })}</p>
          <ul className={cls('rows')} aria-label={t('views.newConnection.relationships')}>
            {relationships.map((relationship) => (
              <li key={relationship.id}>
                <button
                  type="button"
                  className={cls('row')}
                  onClick={() => {
                    onChoose(relationship.id);
                  }}
                >
                  <ClassIcon type={type} className={cls('listIcon')} />
                  <span className={cls('rowText')}>
                    {t('touch.connect.reference', { name: relationship.label })}
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                className={cls('row', 'moreRow')}
                onClick={() => {
                  onChoose(undefined);
                }}
              >
                <span aria-hidden="true" className={cls('plus')}>
                  +
                </span>
                <span className={cls('rowText')}>{t('touch.connect.newRelationship')}</span>
              </button>
            </li>
          </ul>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
