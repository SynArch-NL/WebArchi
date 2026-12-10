// An object of the model that a shell selects, as the model's operations of both shells take it
// (ADR-0020): enough to read its details and to name it in an edit. The classic shell's workbench
// adds what only its own panels use (`Selected` of WorkbenchContext.tsx).

/** An object of the model as the tree shows it: enough to read its details. */
export interface SelectedObject {
  readonly id: string;
  /** A diagram component without a concept is a `component`; one with a concept is its concept. */
  readonly kind: 'model' | 'folder' | 'element' | 'relationship' | 'view' | 'component';
  readonly type: string;
  readonly label: string;
  /** The viewpoint of an ArchiMate view, for its hint. */
  readonly viewpoint?: string;
  /** The type of a folder, such as user or business: a top-level folder keeps its name. */
  readonly folderType?: string;
  /** The diagram component selected in a view, whose own properties show too. */
  readonly component?: SelectedComponent;
}

/** A diagram component selected in a view. */
export interface SelectedComponent {
  readonly viewId: string;
  readonly id: string;
}

/** The kinds of object of a selection by the kind of target that `changeId` names. */
const KINDS_OF_TARGET: Readonly<Record<string, readonly string[]>> = {
  folder: ['folder'],
  concept: ['element', 'relationship'],
  view: ['view'],
  component: ['component'],
};

/**
 * An object of a selection, or of a sheet, with a new ID that this client gave an object (issue
 * #459): its own, or that of the view or the component that it was selected in; the same object
 * when none changed.
 */
export function withChangedId<
  Object extends {
    readonly id: string;
    readonly kind: string;
    readonly component?: SelectedComponent;
  },
>(
  object: Object,
  change: { readonly kind: string; readonly from: string; readonly to: string },
): Object {
  const { kind, from, to } = change;
  const own = object.id === from && (KINDS_OF_TARGET[kind] ?? []).includes(object.kind);
  const { component } = object;
  const view = kind === 'view' && component?.viewId === from;
  const figure = kind === 'component' && component?.id === from;
  if (!own && !view && !figure) {
    return object;
  }
  return {
    ...object,
    ...(own ? { id: to } : {}),
    ...(component === undefined
      ? {}
      : {
          component: {
            viewId: view ? to : component.viewId,
            id: figure ? to : component.id,
          },
        }),
  };
}
