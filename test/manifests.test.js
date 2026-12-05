import { test, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

const read = (dir) => readFileSync(`${dir}/manifest.yml`, 'utf8');

test('Jira manifest has no Bitbucket modules, scopes or egress', () => {
  expect(read('.')).not.toMatch(/bitbucket|external:/);
  expect(read('.')).toMatch(/storage:app/);
});

test('Bitbucket manifest has no Jira-app modules', () => {
  expect(read('bitbucket')).not.toMatch(/jira:|sql:|rovo:|action:|trigger:|consumer:|webtrigger:/);
});

test.each(['.', 'bitbucket'])('%s manifest handlers and resources resolve', (dir) => {
  const text = read(dir);
  const handlers = [...text.matchAll(/handler:\s*(\S+)\.\w+/g)].map((m) => `${dir}/src/${m[1]}.js`);
  const paths = [...text.matchAll(/path:\s*(\S+)/g)].map((m) => `${dir}/${m[1]}`);
  expect(handlers.length).toBeGreaterThan(0);
  expect(paths.length).toBeGreaterThan(0);
  for (const p of [...handlers, ...paths]) expect(existsSync(p), p).toBe(true);
});
