// Pure: unified diff text -> [{ path, addedLines: [{ line, text }] }] (new-file line numbers).
// Deleted and binary files have no `+++ b/...` header, so they are omitted.
export function parseDiff(text) {
  const files = [];
  let file = null;
  let inHunk = false;
  let line = 0;
  for (const l of text.split('\n')) {
    if (l.startsWith('diff --git ')) {
      file = null;
      inHunk = false;
    } else if (!inHunk && l.startsWith('+++ ')) {
      const p = l.slice(4).trim();
      file = p === '/dev/null' ? null : { path: p.replace(/^b\//, ''), addedLines: [] };
      if (file) files.push(file);
    } else if (l.startsWith('@@')) {
      line = Number(/^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l)?.[1] ?? 0);
      inHunk = true;
    } else if (inHunk && file) {
      if (l.startsWith('+')) file.addedLines.push({ line: line++, text: l.slice(1) });
      else if (l.startsWith(' ')) line++;
    }
  }
  return files;
}
