import { minimatch } from 'minimatch';

const MAX_FILES = 50;
const MAX_BYTES = 300 * 1024;

// Pure: evaluates approved rules against a PR's changed files. fetchFile(path) returns full content.
export async function evaluateRules(rules, changedFiles, fetchFile) {
  let partial = changedFiles.length > MAX_FILES;
  const files = changedFiles.slice(0, MAX_FILES);
  const results = [];

  for (const { code, check } of rules) {
    const severity = check.action;
    const fail = severity === 'block' ? 'FAIL' : 'WARN';
    const push = (file, kind, pattern, status, line, reason) =>
      results.push({ code, file: file.path, line, pattern, kind, status, severity, reason });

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
            if (fetchError) {
              push(file, 'must_contain', pattern, 'ERROR', null, `Could not fetch file: ${fetchError.message}`);
              continue;
            }
            let re;
            try {
              re = new RegExp(pattern);
            } catch (e) {
              push(file, 'must_contain', pattern, 'ERROR', null, `Invalid pattern: ${e.message}`);
              continue;
            }
            if (re.test(content)) push(file, 'must_contain', pattern, 'PASS', null, `File contains /${pattern}/`);
            else push(file, 'must_contain', pattern, fail, null, `File is missing /${pattern}/`);
          }
        }
      }

      for (const pattern of check.must_not_contain || []) {
        let re;
        try {
          re = new RegExp(pattern);
        } catch (e) {
          push(file, 'must_not_contain', pattern, 'ERROR', null, `Invalid pattern: ${e.message}`);
          continue;
        }
        const hit = file.addedLines.find((l) => re.test(l.text));
        if (hit) push(file, 'must_not_contain', pattern, fail, hit.line, `Added line ${hit.line} matches /${pattern}/`);
        else push(file, 'must_not_contain', pattern, 'PASS', null, `No added line matches /${pattern}/`);
      }
    }
  }
  return { partial, results };
}
