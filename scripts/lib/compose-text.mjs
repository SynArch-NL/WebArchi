// Reads values from the stacks' compose files as text, for the unit tests that keep them in step
// with the scripts and with each other. It is no YAML parser: it knows the layout of WebArchi's two
// compose files (two-space indentation, one key per line, folded `>-` scalars) and nothing more.

/**
 * Indentation of a line in spaces.
 * @param {string} line
 */
function indentation(line) {
  return line.length - line.trimStart().length;
}

/**
 * The value of the first scalar or folded (`>-`) key `name` in `text`, as written (quotes kept),
 * or undefined. Pass the block of one service ({@link composeService}) when the key occurs in
 * several.
 * @param {string} text
 * @param {string} name
 * @returns {string | undefined}
 */
export function composeValue(text, name) {
  const lines = text.split('\n');
  const index = lines.findIndex((line) => line.trimStart().startsWith(`${name}:`));
  if (index < 0) {
    return undefined;
  }
  const line = lines[index] ?? '';
  const value = line.slice(line.indexOf(':') + 1).trim();
  if (value !== '>-') {
    return value;
  }
  const indent = indentation(line);
  const folded = [];
  for (const next of lines.slice(index + 1)) {
    if (next.trim() === '' || indentation(next) <= indent) {
      break;
    }
    folded.push(next.trim());
  }
  return folded.join(' ');
}

/**
 * The lines below the line `header` (compared exactly, indentation included) up to the next line
 * with the same or less indentation, comments and blank lines excepted; undefined without it.
 * @param {string} text
 * @param {string} header
 * @returns {string | undefined}
 */
export function composeBlock(text, header) {
  const lines = text.split('\n');
  const index = lines.indexOf(header);
  if (index < 0) {
    return undefined;
  }
  const indent = indentation(header);
  const block = [];
  for (const line of lines.slice(index + 1)) {
    const content = line.trim();
    if (content !== '' && !content.startsWith('#') && indentation(line) <= indent) {
      break;
    }
    block.push(line);
  }
  return block.join('\n');
}

/**
 * The definition of one service of a compose file, or undefined.
 * @param {string} text
 * @param {string} service
 */
export function composeService(text, service) {
  return composeBlock(text, `  ${service}:`);
}

/**
 * A value without the single or double quotes that YAML allows around it.
 * @param {string | undefined} value
 */
export function unquote(value) {
  return value?.replace(/^(['"])(.*)\1$/, '$2');
}
