// The filters of Archi's text controls (archi-master/com.archimatetool.editor/src/com/archimatetool/
// editor/ui/UIUtils.java): a single-line field holds no line breaks (`applyNewlineFilter`), and no
// text holds a character that XML 1.0 cannot (`applyInvalidCharacterFilter`), so that the model
// still saves as an .archimate file. The app-api refuses such characters too (InvalidText).

/** Without line breaks, as Archi's single-line fields take a pasted text. */
export function singleLine(text: string): string {
  return text.replace(/\r\n|\r|\n/g, '');
}

/** Without the characters that XML 1.0 cannot hold. */
export function xmlText(text: string): string {
  return text.replace(/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu, '');
}

/** A name as Archi's name fields keep it: one line of valid characters. */
export function nameText(text: string): string {
  return xmlText(singleLine(text));
}
