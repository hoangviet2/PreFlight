import { test, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

const read = (dir) => readFileSync(`${dir}/manifest.yml`, 'utf8');

test('Jira manifest has no Bitbucket modules, scopes or egress', () => {
  expect(read('.')).not.toMatch(/bitbucket|external:/);
  expect(read('.')).toMatch(/storage:app/);
});

test('Bitbucket manifest has no Jira-app modules', () => {
  // trigger: is allowed for the PR comment.
  expect(read('bitbucket')).not.toMatch(/jira:|sql:|rovo:|action:|consumer:|webtrigger:/);
});

test.each(['.', 'bitbucket'])('%s manifest handlers and resources resolve', (dir) => {
  const text = read(dir);
  const handlers = [...text.matchAll(/handler:\s*(\S+)\.\w+/g)].map((m) => `${dir}/src/${m[1]}.js`);
  const paths = [...text.matchAll(/path:\s*(\S+)/g)].map((m) => `${dir}/${m[1]}`);
  expect(handlers.length).toBeGreaterThan(0);
  expect(paths.length).toBeGreaterThan(0);
  for (const p of [...handlers, ...paths]) expect(existsSync(p), p).toBe(true);
});

test('Bitbucket manifest declares the merge check on push, merge and reviewer status', () => {
  expect(read('bitbucket')).toMatch(
    /bitbucket:mergeCheck:\n\s+- key: preflight-merge-check\n\s+name: Preflight rules[\s\S]*?triggers:\n\s+- on-code-pushed\n\s+- on-merge\n\s+- on-reviewer-status-changed\n/,
  );
});

test('MCP tools list propose-rule and report-near-miss with their own inputs', () => {
  const text = read('.');
  expect(text).toMatch(/key: preflight-mcp\n\s+name: Preflight\n\s+tools:\n\s+- get-rules\n\s+- propose-rule\n\s+- report-near-miss\n/);
  const inputs = (key) => [...text.split(`- key: ${key}\n`)[1].split(/\n {4}- key: |\n {2}function:/)[0].matchAll(/^ {8}(\w+):$/gm)].map((m) => m[1]);
  expect(inputs('create-draft-rule')).toEqual(['title', 'why', 'paths', 'mustContain', 'mustNotContain', 'action', 'sourceRefs']);
  expect(inputs('propose-rule')).toEqual(['title', 'why', 'paths', 'sourceRef']);
  expect(inputs('report-near-miss')).toEqual(['ruleCode', 'summary', 'ref']);
});

test('Bitbucket manifest triggers the PR comment on PR created and updated', () => {
  expect(read('bitbucket')).toMatch(
    /trigger:\n\s+- key: preflight-pr-comment\n\s+function: pr-comment\n\s+events:\n\s+- avi:bitbucket:created:pullrequest\n\s+- avi:bitbucket:updated:pullrequest\n/,
  );
  expect(read('bitbucket')).toMatch(/- key: pr-comment\n\s+handler: pr-comment\.run\n/);
});
