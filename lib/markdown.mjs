// Preserve line numbers while excluding fenced blocks, indented code and inline spans.
export function proseLines(text, maskInline = true) {
  let fence = null;
  return text.split(/\r?\n/).map((raw) => {
    const line = raw.replace(/^(?: {0,3}> ?)+/, '');
    if (fence) {
      const close = line.match(/^ {0,3}(`+|~+)\s*$/);
      if (close && close[1].startsWith(fence)) fence = null;
      return '';
    }
    const opening = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (opening) {
      fence = opening[1];
      return '';
    }
    if (/^(?: {4}|\t)/.test(line)) return '';
    return maskInline ? line.replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, ' ') : line;
  });
}
