// Generate View For... (Archi: GenerateViewAction of the model tree and of a view, and
// GenerateViewDialog): for the selected elements, a dialog with the view's name, the viewpoints
// that allow every selected element, and "Add all available connections"; the app-api generates
// the view (generateView), which then opens. The last viewpoint and the option are remembered for
// the browser, as Archi keeps them in its preferences (GenerateView_LastViewpoint,
// GenerateView_AllConnections). Both shells generate views with it (ADR-0020).

import {
  createArchiId,
  generateViewViewpoints,
  isElementType,
  type ConceptType,
} from '@webarchi/core';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { readStoredJson, writeStoredJson } from '../browserStorage.ts';
import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import styles from '../dialog/ConfirmDialog.module.css';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { sinceNow } from '../model/wentOn.ts';

/** An element that a view is generated for, with what the dialog shows of it. */
export interface GenerateElement {
  readonly id: string;
  readonly type: string;
  readonly label: string;
}

/** The choices of the dialog that the browser remembers. */
export interface Remembered {
  readonly viewpoint: string;
  readonly allConnections: boolean;
}

/** The last viewpoint and option, as the browser remembers them. */
export function remembered(): Remembered {
  const value = readStoredJson('generateView');
  const stored =
    typeof value === 'object' && value !== null
      ? (value as Partial<Record<keyof Remembered, unknown>>)
      : {};
  return {
    viewpoint: typeof stored.viewpoint === 'string' ? stored.viewpoint : '',
    allConnections: stored.allConnections === true,
  };
}

/** Remembers the viewpoint and option for the next dialog. */
export function remember(choice: Remembered): void {
  // When it is not remembered, the next dialog starts from None and without all connections.
  writeStoredJson('generateView', choice);
}

/** The elements among a selection, each once, in its order (GenerateViewAction). */
export function generatableElements(
  selection: readonly GenerateElement[],
): readonly GenerateElement[] {
  const seen = new Set<string>();
  return selection.filter((item) => {
    if (!isElementType(item.type) || seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

interface DialogProps {
  readonly elements: readonly GenerateElement[];
  readonly onGenerate: (choice: Remembered & { readonly name: string }) => void;
  readonly onCancel: () => void;
}

function GenerateViewDialog({ elements, onGenerate, onCancel }: DialogProps) {
  const { t } = useTranslation();
  const viewpoints = useMemo(
    () => generateViewViewpoints(elements.map((element) => element.type as ConceptType)),
    [elements],
  );
  const last = useMemo(remembered, []);
  // The last viewpoint when it fits this selection, or else None.
  const [viewpoint, setViewpoint] = useState(
    viewpoints.some((each) => each.id === last.viewpoint) ? last.viewpoint : '',
  );
  const [name, setName] = useState<string>(
    t('generateView.generatedFor', { label: elements[0]?.label ?? '' }),
  );
  const [allConnections, setAllConnections] = useState(last.allConnections);
  return (
    <ConfirmDialog
      title={t('generateView.title')}
      question={t('generateView.forElements', {
        labels: elements.map((element) => element.label).join(', '),
      })}
      confirmLabel={t('generateView.ok')}
      cancelLabel={t('generateView.cancel')}
      onConfirm={() => {
        onGenerate({ viewpoint, allConnections, name });
      }}
      onCancel={onCancel}
    >
      <div className={styles.form}>
        <label className={styles.row}>
          {t('generateView.name')}
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
        <label className={styles.row}>
          {t('generateView.viewpoint')}
          <select
            value={viewpoint}
            onChange={(event) => {
              setViewpoint(event.target.value);
            }}
          >
            {viewpoints.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>{t('generateView.options')}</legend>
          <label>
            <input
              type="checkbox"
              checked={allConnections}
              onChange={(event) => {
                setAllConnections(event.target.checked);
              }}
            />
            {t('generateView.allConnections')}
          </label>
        </fieldset>
      </div>
    </ConfirmDialog>
  );
}

/** What Generate View For... does with the new view, as the shell gives it. */
export interface GenerateViewInput {
  /**
   * Opens the generated view; `inactive` when the user went on since (`model/wentOn.ts`): behind the
   * active one, or not at all in a shell that shows one.
   */
  readonly openView: (view: {
    readonly id: string;
    readonly label: string;
    readonly inactive?: boolean;
  }) => void;
}

/**
 * Generate View For...: `start` asks for the selected elements (nothing happens without one), and
 * `dialog` is the question to render. The new view opens once it is generated, as one "Generate
 * View" in the history.
 */
export function useGenerateView(input: GenerateViewInput): {
  readonly start: (selection: readonly GenerateElement[]) => void;
  readonly dialog: ReactNode;
} {
  const { t } = useTranslation();
  const { openView } = input;
  const { run } = useEditingActions();
  const [asking, setAsking] = useState<readonly GenerateElement[] | undefined>(undefined);
  const start = useCallback((selection: readonly GenerateElement[]) => {
    const elements = generatableElements(selection);
    if (elements.length > 0) {
      setAsking(elements);
    }
  }, []);
  const dialog =
    asking === undefined ? null : (
      <GenerateViewDialog
        elements={asking}
        onCancel={() => {
          setAsking(undefined);
        }}
        onGenerate={({ viewpoint, allConnections, name }) => {
          remember({ viewpoint, allConnections });
          setAsking(undefined);
          const id = createArchiId();
          const wentOn = sinceNow();
          void run(t('editing.labels.generateView'), {
            type: 'generateView',
            id,
            elements: asking.map((element) => element.id),
            viewpoint,
            name,
            allConnections,
          }).then((result) => {
            if (result !== undefined) {
              openView({ id, label: name, inactive: wentOn() });
            }
          });
        }}
      />
    );
  return { start, dialog };
}
