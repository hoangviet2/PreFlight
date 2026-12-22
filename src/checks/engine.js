import { minimatch } from 'minimatch';

const MAX_FILES = 50;
const MAX_BYTES = 300 * 1024;
const INVALID = 'could not be checked: this rule has an invalid pattern';

// The text a pattern matches literally, or null when it uses real regex syntax.
function plainText(pattern) {
  if (/[\\^$.*+?()[\]{}|]/.test(pattern.replace(/\\[^A-Za-z0-9\s]/g, ''))) return null;
  return pattern.replace(/\\([^A-Za-z0-9\s])/g, '$1');
}

// Pure: evaluates approved rules against a PR's changed files. fetchFile(path) returns full content.
export async function evaluateRules(rules, changedFiles, fetchFile) {
  let partial = changedFiles.length > MAX_FILES;
  const files = changedFiles.slice(0, MAX_FILES);
  const results = [];

  for (const { code, check } of rules) {
    const severity = check.action;
    const fail = severity === 'block' ? 'FAIL' : 'WARN';
    const push = (file, kind, pattern, status, line, reason) =>
      results.push({ code, file: file.path, line, pattern, kind, status, severity, reason: `${file.path} ${reason}` });

    for (const file of files) {
      if (!check.files.some((g) => minimatch(file.path, g))) continue;

      const mustContain = check.must_contain || [];
      if (mustContain.length) {
        let content = null;
        let fetchError = null;
        if (file.size > MAX_BYTES) partial = true;
        else {
          try {
            content = await fetchFile(file.path);
          } catch (e) {
            fetchError = e;
          }
          if (content != null && content.length > MAX_BYTES) {
            partial = true;
            content = null;
          }
        }
        if (fetchError || content != null) {
          for (const pattern of mustContain) {
            const text = plainText(pattern);
            if (fetchError) {
              push(file, 'must_contain', pattern, 'ERROR', null, `could not be checked: ${fetchError.message}`);
              continue;
            }
            let re;
            try {
              re = new RegExp(pattern);
            } catch {
              push(file, 'must_contain', pattern, 'ERROR', null, INVALID);
              continue;
            }
            if (re.test(content)) push(file, 'must_contain', pattern, 'PASS', null, text === null ? 'has the code this rule requires' : `contains "${text}"`);
            else push(file, 'must_contain', pattern, fail, null, text === null ? 'is missing code this rule requires' : `is missing "${text}"`);
          }
        }
      }

      for (const pattern of check.must_not_contain || []) {
        let re;
        try {
          re = new RegExp(pattern);
        } catch {
          push(file, 'must_not_contain', pattern, 'ERROR', null, INVALID);
          continue;
        }
        const text = plainText(pattern);
        const hit = file.addedLines.find((l) => re.test(l.text));
        if (hit) push(file, 'must_not_contain', pattern, fail, hit.line, `line ${hit.line} ${text === null ? 'has code' : `contains "${text}", which`} this rule doesn't allow`);
        else push(file, 'must_not_contain', pattern, 'PASS', null, "has no code this rule doesn't allow");
      }
    }
  }
  return { partial, results };
}
