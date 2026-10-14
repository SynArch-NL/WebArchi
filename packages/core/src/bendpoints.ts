// The bendpoints that Archi's connection commands write: a port of
// archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/commands/
// CreateDiagramConnectionCommand.java (createBendPointsForCircularConnectionCommand) and of the
// bendpoints of InvertConnectionCommand.java (doInvert). MIT licence; see THIRD_PARTY_NOTICES.md.

/**
 * A bendpoint as Archi stores it (IDiagramModelBendpoint): its offsets from the reference points
 * of the connection's source and target, in whole units.
 */
export interface BendpointOffsets {
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
}

/**
 * The three bendpoints of a connection from an object to itself, which make it a loop at the
 * right of the object and below it: `width` is the width of the source's stored bounds and
 * `height` the height of the target's, -1 for a default size. Archi inserts each one at the start
 * of the list, so the last one comes first.
 */
export function circularConnectionBendpoints(width: number, height: number): BendpointOffsets[] {
  const w = Math.trunc(Math.max(100, (width === -1 ? 100 : width) * 0.6));
  const h = Math.trunc(Math.max(60, (height === -1 ? 60 : height) * 0.6));
  const at = (x: number, y: number): BendpointOffsets => ({
    startX: x,
    startY: y,
    endX: x,
    endY: y,
  });
  return [at(0, h), at(w, h), at(w, 0)];
}

/**
 * The bendpoints of a connection whose source and target are swapped: in reverse order, each
 * with its offsets from the source and from the target swapped, so that the line stays where it
 * was.
 */
export function invertedBendpoints(bendpoints: readonly BendpointOffsets[]): BendpointOffsets[] {
  return [...bendpoints].reverse().map(({ startX, startY, endX, endY }) => ({
    startX: endX,
    startY: endY,
    endX: startX,
    endY: startY,
  }));
}
