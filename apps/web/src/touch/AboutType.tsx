// "About this type" in the touch shell's details (touch-shell-plan §2.7, #176): the hint of Archi's
// Hints view for an object's class, or for an ArchiMate view's viewpoint (`model/hints.ts`), shown
// when it is asked for, as the classic shell's Hints panel shows it for the selection. The hints
// load the first time one is asked for. For a type without a hint it says so, where Archi shows an
// empty page.

import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../icons.tsx';
import { hintKey, hintsQuery, type HintSubject } from '../model/hints.ts';
import { cls } from './classes.ts';

export function AboutType({ subject }: { subject: HintSubject }) {
  const { t } = useTranslation();
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const hints = useQuery({ ...hintsQuery(), enabled: open });
  const hint = hints.data?.[hintKey(subject)];
  return (
    <section className={cls('section')}>
      <button
        type="button"
        className={cls('listButton', 'aboutToggle')}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        {t('touch.about.title')}
      </button>
      <div id={bodyId} hidden={!open}>
        {!open ? null : hints.isError ? (
          <p role="alert" className={cls('error')}>
            {hints.error.message}
          </p>
        ) : !hints.isSuccess ? (
          <p role="status" className={cls('muted')}>
            {t('touch.details.loading')}
          </p>
        ) : hint === undefined ? (
          <p className={cls('muted')}>{t('touch.about.none')}</p>
        ) : (
          <article aria-label={t('hints.label', { title: hint.title })}>
            <h3 className={cls('sectionHeading', 'aboutTitle')}>
              <ClassIcon
                type={subject.kind === 'model' ? 'ArchimateModel' : subject.type}
                className={cls('listIcon')}
              />
              {hint.title}
            </h3>
            <div
              className={cls('prose')}
              // Generated from Archi's pages, whose tags the generator checks: text and simple tags.
              dangerouslySetInnerHTML={{ __html: hint.html }}
            />
          </article>
        )}
      </div>
    </section>
  );
}
