// The questions of the touch shell's connections (#172), as promises that their dialogs answer:
// which relationship after `⊕`'s target (`RelationshipChoice`), whether to reference a relationship
// of the type that exists already (`ExistingChoice`, Archi's New Connection question), and Archi's
// warning before a reconnect that affects other views. The shared connection edits
// (`views/connectionEdits.ts`) ask the last two through them. The questions of a gesture that a
// refusal drops close, with no answer (#457).

import type { RelationshipType } from '@webarchi/core';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import type { ExistingQuestion } from '../views/connectionEdits.ts';
import { whenDropped } from '../views/viewEdits.ts';
import type { RelationshipOption } from './connectTargets.ts';
import { ExistingChoice, RelationshipChoice } from './RelationshipChoice.tsx';

export interface ConnectQuestions {
  /**
   * Which relationship between two ends, of the two or more that are valid; nothing when the
   * question closes without one, also when `dropped` aborts.
   */
  readonly askRelationship: (
    source: string,
    target: string,
    options: readonly RelationshipOption[],
    dropped: AbortSignal,
  ) => Promise<RelationshipOption | undefined>;
  /**
   * Archi's New Connection question: the relationship to reference, or nothing for a new one; it
   * closes with nothing when `dropped` aborts.
   */
  readonly askExisting: (
    question: ExistingQuestion,
    dropped: AbortSignal,
  ) => Promise<string | undefined>;
  /**
   * Archi's warning before a reconnect that affects other views: whether to go on; it closes, and does not,
   * when `dropped` aborts.
   */
  readonly askReconnect: (dropped: AbortSignal) => Promise<boolean>;
  /** The dialog of the question asked, if any. */
  readonly dialogs: ReactNode;
}

export function useConnectQuestions(): ConnectQuestions {
  const { t } = useTranslation();
  const [relationship, setRelationship] = useState<{
    readonly source: string;
    readonly target: string;
    readonly options: readonly RelationshipOption[];
    readonly resolve: (option: RelationshipOption | undefined) => void;
  }>();
  const [existing, setExisting] = useState<{
    readonly question: ExistingQuestion;
    readonly resolve: (id: string | undefined) => void;
  }>();
  const [reconnect, setReconnect] = useState<{ readonly resolve: (go: boolean) => void }>();

  const askRelationship: ConnectQuestions['askRelationship'] = (source, target, options, dropped) =>
    new Promise((resolve) => {
      setRelationship({ source, target, options, resolve });
      whenDropped(dropped, () => {
        setRelationship((open) => (open?.resolve === resolve ? undefined : open));
        resolve(undefined);
      });
    });
  const askExisting: ConnectQuestions['askExisting'] = (question, dropped) =>
    new Promise((resolve) => {
      setExisting({ question, resolve });
      whenDropped(dropped, () => {
        setExisting((open) => (open?.resolve === resolve ? undefined : open));
        resolve(undefined);
      });
    });
  const askReconnect: ConnectQuestions['askReconnect'] = (dropped) =>
    new Promise((resolve) => {
      setReconnect({ resolve });
      whenDropped(dropped, () => {
        setReconnect((open) => (open?.resolve === resolve ? undefined : open));
        resolve(false);
      });
    });

  const dialogs = (
    <>
      {relationship === undefined ? null : (
        <RelationshipChoice
          source={relationship.source}
          target={relationship.target}
          options={relationship.options}
          onChoose={(option) => {
            setRelationship(undefined);
            relationship.resolve(option);
          }}
          onCancel={() => {
            setRelationship(undefined);
            relationship.resolve(undefined);
          }}
        />
      )}
      {existing === undefined ? null : (
        <ExistingChoice
          type={existing.question.relationshipType as RelationshipType}
          source={existing.question.source}
          target={existing.question.target}
          relationships={existing.question.relationships}
          onChoose={(id) => {
            setExisting(undefined);
            existing.resolve(id);
          }}
        />
      )}
      {reconnect === undefined ? null : (
        <ConfirmDialog
          title={t('views.reconnect.title')}
          question={t('views.reconnect.question')}
          onConfirm={() => {
            setReconnect(undefined);
            reconnect.resolve(true);
          }}
          onCancel={() => {
            setReconnect(undefined);
            reconnect.resolve(false);
          }}
        />
      )}
    </>
  );
  return { askRelationship, askExisting, askReconnect, dialogs };
}
