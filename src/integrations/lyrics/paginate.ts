/** Splits text into pages of at most `maxLength` characters, breaking on line boundaries. */
export function paginateText(text: string, maxLength = 3800): string[] {
  const pages: string[] = [];
  let current = '';

  const flush = () => {
    if (current.trim().length > 0) pages.push(current.trimEnd());
    current = '';
  };

  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    // Hard-split pathological single lines.
    const pieces: string[] = [];
    let line = rawLine;
    while (line.length > maxLength) {
      pieces.push(line.slice(0, maxLength));
      line = line.slice(maxLength);
    }
    pieces.push(line);

    for (const piece of pieces) {
      const addition = current.length === 0 ? piece : `\n${piece}`;
      if (current.length + addition.length > maxLength) flush();
      current += current.length === 0 ? piece : `\n${piece}`;
    }
  }
  flush();
  return pages.length > 0 ? pages : [''];
}
