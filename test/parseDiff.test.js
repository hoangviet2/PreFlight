import { test, expect } from 'vitest';
import { parseDiff } from '../bitbucket/src/bitbucket/parseDiff.js';

const fixture = `diff --git a/new.js b/new.js
new file mode 100644
--- /dev/null
+++ b/new.js
@@ -0,0 +1,2 @@
+const a = 1;
+const b = 2;
\\ No newline at end of file
diff --git a/gone.js b/gone.js
deleted file mode 100644
--- a/gone.js
+++ /dev/null
@@ -1,1 +0,0 @@
-old
diff --git a/old/name.js b/src/name.js
similarity index 90%
rename from old/name.js
rename to src/name.js
--- a/old/name.js
+++ b/src/name.js
@@ -1,2 +1,2 @@
 keep
-was
+now
diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
diff --git a/two.js b/two.js
--- a/two.js
+++ b/two.js
@@ -1,3 +1,4 @@
 one
+++inserted
 two
-three
\\ No newline at end of file
+3
@@ -10,2 +11,3 @@
 ten
+eleven
 twelve
`;

test('parseDiff handles added, deleted, renamed, binary, multi-hunk and no-newline', () => {
  expect(parseDiff(fixture)).toEqual([
    { path: 'new.js', addedLines: [{ line: 1, text: 'const a = 1;' }, { line: 2, text: 'const b = 2;' }] },
    { path: 'src/name.js', addedLines: [{ line: 2, text: 'now' }] },
    {
      path: 'two.js',
      addedLines: [
        { line: 2, text: '++inserted' },
        { line: 4, text: '3' },
        { line: 12, text: 'eleven' },
      ],
    },
  ]);
});

test('parseDiff of empty text is empty', () => {
  expect(parseDiff('')).toEqual([]);
});
