// The ARM dialog (Archi: NewNestedRelationDialog for one child, NewNestedRelationsDialog for
// several; archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/dialog):
// - one child: the offered relationships as a list, the first chosen; a double click or OK
//   creates the chosen one;
// - several children: a row per child with its relationship to choose, "(none)" first and the
//   first offered one chosen; a choice made with Ctrl held is copied to the other rows where they
//   offer it.
// "None", or Escape, creates no relationship. Each relationship reads "<type name>[ (reverse)]:
// <sentence>" (ArchiLabelProvider.getRelationshipSentence).

import { DEFAULT_NAMES, type NestedRelationshipOption } from '@webarchi/core';
import { sameChoice, type ArmPlan } from '@webarchi/editing';
import { keyForCount } from '@webarchi/texts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { ClassIcon } from '../icons.tsx';
import styles from './ArmDialog.module.css';

export interface ArmDialogProps {
  /** A plan with one row or more. */
  readonly plan: ArmPlan;
  /** The chosen relationship of each child, by the child's object; none for "None". */
  readonly onDone: (chosen: ReadonlyMap<string, NestedRelationshipOption>) => void;
  /** Targets of 44 pixels, for the touch shell. */
  readonly large?: boolean;
}

export function ArmDialog({ plan, onDone, large = false }: ArmDialogProps) {
  const { t } = useTranslation();
  const [single] = plan.rows;
  // The index of each row's choice: in its options for one child; with "(none)" at 0 for several.
  const [chosen, setChosen] = useState<readonly number[]>(() =>
    plan.rows.map(() => (plan.rows.length === 1 ? 0 : 1)),
  );
  // Whether Ctrl (Cmd on a Mac) is held, as the dialog keeps track of it (fModKeyPressed).
  const modifier = useRef(false);
  useEffect(() => {
    const track = (event: KeyboardEvent) => {
      modifier.current = event.ctrlKey || event.metaKey;
    };
    window.addEventListener('keydown', track, true);
    window.addEventListener('keyup', track, true);
    return () => {
      window.removeEventListener('keydown', track, true);
      window.removeEventListener('keyup', track, true);
    };
  }, []);

  /** The text of an option of a row: its type, whether it is a reverse type, and its sentence. */
  const optionLabel = (rowIndex: number, option: NestedRelationshipOption) => {
    const child = plan.rows[rowIndex]?.child.name ?? '';
    const nameOf = (id: string) => (id === plan.parent.concept.id ? plan.parent.name : child);
    return t('views.arm.option', {
      name: DEFAULT_NAMES[option.type],
      reverse: option.reverse ? t('views.arm.reverse') : '',
      sentence: t(`views.arm.sentences.${option.type}`, {
        source: nameOf(option.source.id),
        target: nameOf(option.target.id),
      }),
    });
  };

  const finish = (choices: readonly number[]) => {
    const result = new Map<string, NestedRelationshipOption>();
    plan.rows.forEach((row, index) => {
      const at = (choices[index] ?? 0) - (plan.rows.length === 1 ? 0 : 1);
      const option = at < 0 ? undefined : row.options[at];
      if (option !== undefined) {
        result.set(row.child.objectId, option);
      }
    });
    onDone(result);
  };

  const title = t(keyForCount('views.arm.title', plan.rows.length));
  const question = `${t('views.arm.heading')}\n\n${t(
    keyForCount('views.arm.question', plan.rows.length),
    { parent: plan.parent.name, child: single?.child.name ?? '' },
  )}`;

  if (plan.rows.length === 1 && single !== undefined) {
    const selected = chosen[0] ?? 0;
    return (
      <ConfirmDialog
        title={title}
        question={question}
        confirmLabel={t('views.arm.ok')}
        cancelLabel={t('views.arm.none')}
        onConfirm={() => {
          finish(chosen);
        }}
        onCancel={() => {
          onDone(new Map());
        }}
      >
        <div
          role="listbox"
          aria-label={t('views.arm.relationships')}
          className={large ? `${styles.choices} ${styles.large}` : styles.choices}
          onKeyDown={(event) => {
            const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (step !== 0) {
              event.preventDefault();
              setChosen([Math.max(0, Math.min(single.options.length - 1, selected + step))]);
            }
          }}
          tabIndex={0}
        >
          {single.options.map((option, index) => (
            <div
              key={`${option.type}-${String(option.reverse)}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === selected}
              className={styles.choice}
              onClick={() => {
                setChosen([index]);
              }}
              onDoubleClick={() => {
                finish([index]);
              }}
            >
              <ClassIcon type={option.type} />
              {optionLabel(0, option)}
            </div>
          ))}
        </div>
      </ConfirmDialog>
    );
  }

  return (
    <ConfirmDialog
      title={title}
      question={question}
      confirmLabel={t('views.arm.ok')}
      cancelLabel={t('views.arm.none')}
      onConfirm={() => {
        finish(chosen);
      }}
      onCancel={() => {
        onDone(new Map());
      }}
    >
      <table className={large ? `${styles.armTable} ${styles.large}` : styles.armTable}>
        <thead>
          <tr>
            <th scope="col">{t('views.arm.child')}</th>
            <th scope="col">{t('views.arm.relationship')}</th>
          </tr>
        </thead>
        <tbody>
          {plan.rows.map((row, rowIndex) => (
            <tr key={row.child.objectId}>
              <td>
                <span className={styles.armChild}>
                  <ClassIcon type={row.child.concept.type} />
                  {row.child.name}
                </span>
              </td>
              <td>
                <select
                  aria-label={t('views.arm.relationshipOf', { child: row.child.name })}
                  value={String(chosen[rowIndex] ?? 0)}
                  onChange={(event) => {
                    const index = Number(event.currentTarget.value);
                    const next = [...chosen];
                    next[rowIndex] = index;
                    if (modifier.current) {
                      const option = index === 0 ? undefined : row.options[index - 1];
                      plan.rows.forEach((other, otherIndex) => {
                        if (otherIndex === rowIndex) {
                          return;
                        }
                        const same = sameChoice(other.options, option);
                        if (same === 'keep') {
                          return;
                        }
                        next[otherIndex] = same === undefined ? 0 : other.options.indexOf(same) + 1;
                      });
                    }
                    setChosen(next);
                  }}
                >
                  <option value="0">{t('views.arm.noRelationship')}</option>
                  {row.options.map((option, index) => (
                    <option
                      key={`${option.type}-${String(option.reverse)}`}
                      value={String(index + 1)}
                    >
                      {optionLabel(rowIndex, option)}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ConfirmDialog>
  );
}
