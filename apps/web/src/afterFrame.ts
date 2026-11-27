// Work that may wait until the browser has shown the next frame (performance plan D4): a callback
// after the frame's paint, so that it never delays what the frame shows. In a hidden tab, where no
// frames come, it waits until the tab shows again.

/** Calls `callback` once the next frame has been painted; answers a function that cancels it. */
export function afterFrame(callback: () => void): () => void {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const frame = requestAnimationFrame(() => {
    // A frame's callbacks run before its paint; a task queued from one runs after it.
    timeout = setTimeout(callback, 0);
  });
  return () => {
    cancelAnimationFrame(frame);
    if (timeout !== undefined) {
      clearTimeout(timeout);
    }
  };
}
