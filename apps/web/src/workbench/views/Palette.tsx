// The palette of a view, as Archi's ArchimateDiagramEditorPalette builds it
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/
// ArchimateDiagramEditorPalette.java, AbstractPaletteRoot.java, PaletteKeyHandler.java):
// - the tools: the selection tool and the marquee tool;
// - Relations: the Magic Connector and the relationships (iteration 12), and the Junction;
// - View: Note, Group, the Legend (with the legends), and the Connection (iteration 12);
// - Specializations: the model's specializations of the elements the viewpoint allows;
// - the layers in Archi's order: Other, Strategy, Business, Application, Technology, Physical,
//   Motivation, and Implementation and Migration, each limited to the view's viewpoint
//   (VIEWPOINTS_HIDE_PALETTE_ELEMENTS, on by default), a group left out when it is empty.
// A tool chosen stays until an object is placed; with Shift, or a double click, it stays on
// (Archi's help view_palette_creation_tools).

import {
  defaultName,
  ELEMENT_CATEGORIES,
  getViewpoint,
  isAllowedConcept,
  type ConceptType,
  type ElementCategoryId,
} from '@webarchi/core';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../../icons.tsx';
import type { MenuProfile } from '../tree/treeMenu.ts';
import styles from './Palette.module.css';

/** A tool of the palette: a selection tool, or what a creation tool creates. */
export type PaletteTool =
  | { readonly kind: 'select' }
  | { readonly kind: 'marquee' }
  | { readonly kind: 'object'; readonly eClass: 'DiagramModelGroup' | 'DiagramModelNote' }
  | {
      readonly kind: 'element';
      readonly elementType: string;
      readonly profile?: { readonly id: string; readonly name: string };
    };

export const SELECT_TOOL: PaletteTool = { kind: 'select' };

/** A key that names a tool, for the one in hand. */
export function toolKey(tool: PaletteTool): string {
  switch (tool.kind) {
    case 'select':
    case 'marquee':
      return tool.kind;
    case 'object':
      return `object:${tool.eClass}`;
    case 'element':
      return `element:${tool.elementType}${tool.profile === undefined ? '' : `:${tool.profile.id}`}`;
  }
}

export interface PaletteEntry {
  readonly tool: PaletteTool;
  readonly label: string;
  /** The class whose icon the entry shows. */
  readonly icon: string;
}

export interface PaletteGroup {
  readonly id: string;
  readonly label: string;
  readonly entries: readonly PaletteEntry[];
}

/** The layers of the palette, in Archi's order (createArchimateElementGroups), with their titles. */
const LAYERS = [
  'other',
  'strategy',
  'business',
  'application',
  'technology',
  'physical',
  'motivation',
  'implementationMigration',
] as const satisfies readonly ElementCategoryId[];

const LAYER_TITLES = {
  other: 'views.palette.other',
  strategy: 'views.palette.strategy',
  business: 'views.palette.business',
  application: 'views.palette.application',
  technology: 'views.palette.technology',
  physical: 'views.palette.physical',
  motivation: 'views.palette.motivation',
  implementationMigration: 'views.palette.implementationMigration',
} as const;

const CLASSES: ReadonlyMap<ElementCategoryId, readonly string[]> = new Map(
  ELEMENT_CATEGORIES.map((category) => [category.id, category.elementTypes]),
);

/** The groups of the palette for a view with the viewpoint, and the model's specializations. */
export function paletteGroups(
  viewpoint: string | undefined,
  profiles: readonly MenuProfile[],
  t: TFunction,
): PaletteGroup[] {
  const definition = getViewpoint(viewpoint);
  const allowed = (type: string) => isAllowedConcept(definition, type as ConceptType);
  const element = (elementType: string): PaletteEntry => ({
    tool: { kind: 'element', elementType },
    label: defaultName(elementType),
    icon: elementType,
  });
  const groups: PaletteGroup[] = [
    {
      id: 'tools',
      label: t('views.palette.tools'),
      entries: [
        { tool: { kind: 'select' }, label: t('views.selectionTool'), icon: 'tool:select' },
        { tool: { kind: 'marquee' }, label: t('views.marqueeTool'), icon: 'tool:marquee' },
      ],
    },
    {
      id: 'relations',
      label: t('views.palette.relations'),
      entries: (CLASSES.get('connector') ?? []).filter(allowed).map(element),
    },
    {
      id: 'view',
      label: t('views.palette.view'),
      entries: [
        {
          tool: { kind: 'object', eClass: 'DiagramModelNote' },
          label: defaultName('DiagramModelNote'),
          icon: 'DiagramModelNote',
        },
        {
          tool: { kind: 'object', eClass: 'DiagramModelGroup' },
          label: defaultName('DiagramModelGroup'),
          icon: 'DiagramModelGroup',
        },
      ],
    },
    {
      id: 'specializations',
      label: t('views.palette.specializations'),
      entries: profiles
        .filter(
          (profile) =>
            LAYERS.some((layer) => (CLASSES.get(layer) ?? []).includes(profile.conceptType)) &&
            allowed(profile.conceptType),
        )
        .map((profile) => ({
          tool: {
            kind: 'element',
            elementType: profile.conceptType,
            profile: { id: profile.id, name: profile.name },
          },
          label: profile.name,
          icon: profile.conceptType,
        })),
    },
    ...LAYERS.map((layer) => ({
      id: layer,
      label: t(LAYER_TITLES[layer]),
      entries: (CLASSES.get(layer) ?? []).filter(allowed).map(element),
    })),
  ];
  return groups.filter((group) => group.entries.length > 0);
}

/** The icon of a tool entry: a class icon, or the drawn symbol of a selection tool. */
function EntryIcon({ icon }: { icon: string }) {
  if (icon === 'tool:select') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 2 L3 13 L6 10 L8.5 14 L10.5 13 L8 9 L12 9 Z" fill="currentColor" />
      </svg>
    );
  }
  if (icon === 'tool:marquee') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <rect
          x="2.5"
          y="2.5"
          width="11"
          height="11"
          fill="none"
          stroke="currentColor"
          strokeDasharray="2 1.5"
        />
      </svg>
    );
  }
  return <ClassIcon type={icon} />;
}

export function Palette({
  viewpoint,
  profiles,
  active,
  onChoose,
}: {
  readonly viewpoint: string | undefined;
  readonly profiles: readonly MenuProfile[];
  readonly active: PaletteTool;
  /** Called with the chosen tool, and whether it stays on after an object is placed. */
  readonly onChoose: (tool: PaletteTool, keep: boolean) => void;
}) {
  const { t } = useTranslation();
  const activeKey = toolKey(active);
  return (
    <aside className={styles.palette} aria-label={t('views.palette.title')}>
      {paletteGroups(viewpoint, profiles, t).map((group) => (
        <div key={group.id} className={styles.group} role="group" aria-label={group.label}>
          <div className={styles.groupLabel}>{group.label}</div>
          <div className={styles.entries}>
            {group.entries.map((entry) => {
              const key = toolKey(entry.tool);
              return (
                <button
                  key={key}
                  type="button"
                  className={styles.entry}
                  title={entry.label}
                  aria-label={entry.label}
                  aria-pressed={key === activeKey}
                  onClick={(event) => {
                    onChoose(entry.tool, event.shiftKey);
                  }}
                  onDoubleClick={() => {
                    onChoose(entry.tool, true);
                  }}
                >
                  <EntryIcon icon={entry.icon} />
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </aside>
  );
}
