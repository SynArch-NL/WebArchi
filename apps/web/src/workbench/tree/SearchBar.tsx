// The search bar of the model tree, rebuilt after Archi's SearchWidget
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/search/): a text
// field and the filter options in the order of its drop-down menu. The submenus of Archi are
// groups that open in place; the dialog of "Properties..." is such a group too.

import { useQuery } from '@tanstack/react-query';
import { compareLabels, isRelationshipType } from '@webarchi/core';
import { toggled, TYPE_MENUS, typeName, type TreeFilter } from '@webarchi/editing';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { propertyKeysQuery, useModel } from '../../api/queries.ts';
import { ClassIcon } from '../../icons.tsx';
import { useWorkbench } from '../WorkbenchContext.tsx';
import styles from './TreePanel.module.css';

/** The options that are switched on or off. */
type FlagKey =
  'name' | 'documentation' | 'propertyValues' | 'views' | 'allFolders' | 'matchCase' | 'regex';

interface FilterProps {
  readonly filter: TreeFilter;
  readonly onChange: (filter: TreeFilter) => void;
}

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

  const set = (change: Partial<TreeFilter>) => {
    onChange({ ...filter, ...change });
  };
  const check = (label: string, key: FlagKey) => (
    <Check
      label={label}
      checked={filter[key]}
      onChange={(checked) => {
        set({ [key]: checked });
      }}
    />
  );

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
          {check(t('workbench.search.name'), 'name')}
          {check(t('workbench.search.documentation'), 'documentation')}
          {check(t('workbench.search.propertyValues'), 'propertyValues')}
          <PropertyKeys filter={filter} onChange={onChange} />
          <hr />
          <Specializations filter={filter} onChange={onChange} />
          {TYPE_MENUS.map((menu) => (
            <Group
              key={menu.id}
              title={t(`workbench.search.menus.${menu.id}` as 'workbench.search.menus.strategy')}
            >
              {menu.groups.map((types, index) => (
                <Fragment key={types[0] ?? index}>
                  {index > 0 ? <hr /> : null}
                  {types.map((type) => (
                    <Check
                      key={type}
                      label={typeName(type)}
                      icon={type}
                      checked={filter.types.includes(type)}
                      onChange={() => {
                        set({ types: toggled(filter.types, type) });
                      }}
                    />
                  ))}
                </Fragment>
              ))}
            </Group>
          ))}
          {check(t('workbench.search.views'), 'views')}
          <hr />
          {check(t('workbench.search.allFolders'), 'allFolders')}
          {check(t('workbench.search.matchCase'), 'matchCase')}
          {check(t('workbench.search.regex'), 'regex')}
          <hr />
          <button
            type="button"
            className={styles.reset}
            onClick={() => {
              // Archi's reset: the name only, and no keys, types, specializations, or views.
              set({
                name: true,
                documentation: false,
                propertyValues: false,
                propertyKeys: [],
                types: [],
                specializations: [],
                views: false,
              });
            }}
          >
            {t('workbench.search.reset')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** "Properties...": the keys of the model's properties, read when the group opens. */
function PropertyKeys({ filter, onChange }: FilterProps) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const [opened, setOpened] = useState(filter.propertyKeys.length > 0);
  const keys = useQuery({ ...propertyKeysQuery(modelId), enabled: opened });
  return (
    <Group
      title={t('workbench.search.properties')}
      open={opened}
      onOpen={() => {
        setOpened(true);
      }}
    >
      {keys.isSuccess ? (
        keys.data.keys.length === 0 ? (
          <p className={styles.empty}>{t('workbench.search.noProperties')}</p>
        ) : (
          keys.data.keys.map((key) => (
            <Check
              key={key}
              label={key}
              checked={filter.propertyKeys.includes(key)}
              onChange={() => {
                onChange({ ...filter, propertyKeys: toggled(filter.propertyKeys, key) });
              }}
            />
          ))
        )
      ) : keys.isError ? (
        <p role="alert" className={styles.empty}>
          {keys.error.message}
        </p>
      ) : (
        <p className={styles.empty}>{t('workbench.tree.loading')}</p>
      )}
    </Group>
  );
}

/** The specializations of the model: elements first, then relationships, by name, as Archi. */
function Specializations({ filter, onChange }: FilterProps) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const model = useModel(modelId);
  const profiles = [...(model.data?.profiles ?? [])].sort(
    (a, b) =>
      Number(isRelationshipType(a.conceptType)) - Number(isRelationshipType(b.conceptType)) ||
      compareLabels(a.name, b.name),
  );
  return (
    <Group title={t('workbench.search.specializations')}>
      {profiles.length === 0 ? (
        <p className={styles.empty}>{t('workbench.search.noSpecializations')}</p>
      ) : (
        profiles.map((profile) => (
          <Check
            key={profile.id}
            label={profile.name}
            icon={profile.conceptType}
            checked={filter.specializations.includes(profile.id)}
            onChange={() => {
              onChange({
                ...filter,
                specializations: toggled(filter.specializations, profile.id),
              });
            }}
          />
        ))
      )}
    </Group>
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

function Check({
  label,
  checked,
  icon,
  onChange,
}: {
  label: string;
  checked: boolean;
  icon?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={styles.check}>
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
  );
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
