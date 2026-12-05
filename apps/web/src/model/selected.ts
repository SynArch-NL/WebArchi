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
