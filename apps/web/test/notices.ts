// The notices of the editing that show, in either shell or in a list "Messages" of a test.

export const notices = (): (string | null)[] =>
  [...document.querySelectorAll('[aria-label="Messages"] > *')].map(
    (each) => (each.querySelector('span') ?? each).textContent,
  );

/** The notice of what was typed and dropped (#571). */
export const dropped = (what: string): string =>
  `What you had not entered yet was dropped: ${what}.`;
