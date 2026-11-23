// The questions of the touch shell's connections (#172), as promises that their dialogs answer:
// which relationship after `⊕`'s target (`RelationshipChoice`), whether to reference a relationship
// of the type that exists already (`ExistingChoice`, Archi's New Connection question), and Archi's
// warning before a reconnect that affects other views. The shared connection edits
// (`views/connectionEdits.ts`) ask the last two through them.

import type { RelationshipType } from '@webarchi/core';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import type { ExistingQuestion } from '../views/connectionEdits.ts';
import type { RelationshipOption } from './connectTargets.ts';
import { ExistingChoice, RelationshipChoice } from './RelationshipChoice.tsx';

export interface ConnectQuestions {
  /**
   * Which relationship between two ends: the one option at once, or the user's choice of them;
   * nothing when the question closes without one.
   */
  readonly askRelationship: (
    source: string,
    target: string,
    options: readonly RelationshipOption[],
  ) => Promise<RelationshipOption | undefined>;
  /** Archi's New Connection question: the relationship to reference, or nothing for a new one. */
  readonly askExisting: (question: ExistingQuestion) => Promise<string | undefined>;
  /** Archi's warning before a reconnect that affects other views: whether to go on. */
  readonly askReconnect: () => Promise<boolean>;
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

  const askRelationship: ConnectQuestions['askRelationship'] = (source, target, options) => {
    if (options.length <= 1) {
      return Promise.resolve(options[0]);
    }
    return new Promise((resolve) => {
      setRelationship({ source, target, options, resolve });
    });
  };
  const askExisting: ConnectQuestions['askExisting'] = (question) =>
    new Promise((resolve) => {
      setExisting({ question, resolve });
    });
  const askReconnect: ConnectQuestions['askReconnect'] = () =>
    new Promise((resolve) => {
      setReconnect({ resolve });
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
