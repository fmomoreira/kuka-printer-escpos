/** Fits a left label and a right-aligned value on one fixed-width row. */
export function formatColumns(left: string, right: string, cols: number): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  if (cleanLeft.length + 1 + cleanRight.length <= cols) {
    const spaces = cols - cleanLeft.length - cleanRight.length;
    return `${cleanLeft}${' '.repeat(spaces)}${cleanRight}`;
  }
  const maxLeft = Math.max(1, cols - cleanRight.length - 1);
  const truncated = cleanLeft.slice(0, maxLeft);
  const spaces = Math.max(1, cols - truncated.length - cleanRight.length);
  return `${truncated}${' '.repeat(spaces)}${cleanRight}`;
}

/** Word-wraps a single line to `cols` characters, breaking oversized words. */
export function wrapText(text: string, cols: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= cols) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += cols) {
          lines.push(word.slice(i, i + cols));
        }
      }
      continue;
    }

    if (current.length + 1 + word.length <= cols) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (word.length <= cols) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += cols) {
          const part = word.slice(i, i + cols);
          if (i + cols < word.length) lines.push(part);
          else current = part;
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}
