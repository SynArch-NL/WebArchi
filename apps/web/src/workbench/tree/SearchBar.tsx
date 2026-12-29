// The search bar of the model tree, rebuilt after Archi's SearchWidget
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/search/): a text
// field and the filter options in the order of its drop-down menu, which both shells offer
// (`model/searchFilter.ts`). The submenus of Archi are groups that open in place; the dialog of
// "Properties..." is such a group too.

import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../../icons.tsx';
import {
  filterOptions,
  usePropertyKeyOptions,
  useSpecializationOptions,
  type FilterOption,
  type FilterProps,
  type ReadOptions,
} from '../../model/searchFilter.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import styles from './TreePanel.module.css';

export function SearchBar({ filter, onChange, onApply }: FilterProps & { onApply: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={styles.bar}>
      <FilterOptions filter={filter} onChange={onChange} />
      <input
        type="search"
        className={styles.field}
        placeholder={t('workbench.search.field')}
        aria-label={t('workbench.search.fieldLabel')}
        value={filter.text}
        // The search bar opens to be typed in, as Archi gives its text field the focus.
        autoFocus
        onChange={(event) => {
          onChange({ ...filter, text: event.target.value });
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            onApply();
          }
        }}
      />
    </div>
  );
}

function FilterOptions({ filter, onChange }: FilterProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const container = useRef<HTMLDivElement>(null);

  // The options close on Escape and on a click outside them, as a menu does.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || container.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const options = filterOptions({ filter, onChange }, t);

  return (
    <div ref={container} className={styles.options}>
      <button
        type="button"
        className={styles.tool}
        aria-expanded={open}
        aria-controls={menuId}
        title={t('workbench.search.options')}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <FilterIcon />
        <span className={styles.hidden}>{t('workbench.search.options')}</span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="group"
          aria-label={t('workbench.search.options')}
          className={styles.menu}
        >
          <Checks options={options.fields} />
          <PropertyKeys filter={filter} onChange={onChange} />
          <hr />
          <Specializations filter={filter} onChange={onChange} />
          {options.types.map((menu) => (
            <Group key={menu.id} title={menu.title}>
              {menu.groups.map((types, index) => (
                <Fragment key={types[0]?.id ?? index}>
                  {index > 0 ? <hr /> : null}
                  <Checks options={types} />
                </Fragment>
              ))}
            </Group>
          ))}
          <Checks options={[options.views]} />
          <hr />
          <Checks options={options.ways} />
          <hr />
          <button type="button" className={styles.reset} onClick={options.reset}>
            {t('workbench.search.reset')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** "Properties...": the keys of the model's properties, read when the group opens. */
function PropertyKeys(props: FilterProps) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const [opened, setOpened] = useState(props.filter.propertyKeys.length > 0);
  const { options, error } = usePropertyKeyOptions(modelId, props, opened);
  return (
    <Group
      title={t('workbench.search.properties')}
      open={opened}
      onOpen={() => {
        setOpened(true);
      }}
    >
      <OfModel options={options} error={error} none={t('workbench.search.noProperties')} />
    </Group>
  );
}

/** The specializations of the model. */
function Specializations(props: FilterProps) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const { options, error } = useSpecializationOptions(modelId, props);
  return (
    <Group title={t('workbench.search.specializations')}>
      <OfModel options={options} error={error} none={t('workbench.search.noSpecializations')} />
    </Group>
  );
}

/** What the model has as options, why they could not be read, that it has none, or that it is read. */
function OfModel({ options, error, none }: ReadOptions & { none: string }) {
  const { t } = useTranslation();
  return (
    <>
      {error === undefined ? null : (
        <p role="alert" className={styles.empty}>
          {error}
        </p>
      )}
      {options !== undefined && options.length > 0 ? (
        <Checks options={options} />
      ) : error === undefined ? (
        <p className={styles.empty}>{options === undefined ? t('workbench.tree.loading') : none}</p>
      ) : null}
    </>
  );
}

function Group({
  title,
  open,
  onOpen,
  children,
}: {
  title: string;
  open?: boolean;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <details
      className={styles.group}
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open) {
          onOpen?.();
        }
      }}
    >
      <summary>{title}</summary>
      <div className={styles.groupItems}>{children}</div>
    </details>
  );
}

/** Options of the filter as lines of the menu, each with its check box and icon. */
function Checks({ options }: { options: readonly FilterOption[] }) {
  return options.map(({ id, label, icon, checked, onChange }) => (
    <label key={id} className={styles.check}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      {icon === undefined ? null : <ClassIcon type={icon} />}
      <span>{label}</span>
    </label>
  ));
}

function FilterIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2 3h12l-4.5 5.5V13l-3 1.5v-6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
    </svg>
  );
}
