/** Git may check out the same source with LF or CRLF. A mutation still matches every other character exactly. */
export const mutationText = (text) => text.replaceAll('\r\n', '\n');

function sourceOffset(source, offset) {
  for (let cr = source.indexOf('\r\n'); cr >= 0 && cr < offset; cr = source.indexOf('\r\n', cr + 2)) offset++;
  return offset;
}

/** Change the first match, preserving the rest of the file byte for byte. */
export function applyMutation(source, before, after) {
  const old = mutationText(before);
  const at = mutationText(source).indexOf(old);
  if (at < 0) return null;
  const start = sourceOffset(source, at);
  const end = sourceOffset(source, at + old.length);
  const next = source.indexOf('\n', start);
  const lf = next >= 0 ? next : source.lastIndexOf('\n', start);
  const replacement = mutationText(after);
  const text = lf > 0 && source[lf - 1] === '\r' ? replacement.replaceAll('\n', '\r\n') : replacement;
  return source.slice(0, start) + text + source.slice(end);
}
