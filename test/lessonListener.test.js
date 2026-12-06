import { beforeEach, describe, expect, test, vi } from 'vitest';

const calls = [];
let rowsQueue = [];
let insertError = null;
const requestJira = vi.fn(async () => ({ ok: true, status: 201 }));

vi.mock('@forge/sql', () => ({
  sql: {
    prepare: (statement) => ({
      bindParams(...params) {
        calls.push({ statement, params });
        return this;
      },
      execute: async () => {
        if (insertError && calls.at(-1).statement.startsWith('INSERT')) throw insertError;
        return { rows: rowsQueue.shift() ?? [] };
      },
    }),
  },
  migrationRunner: { enqueue() { return this; }, run: async () => [] },
}));
vi.mock('@forge/events', () => ({ Queue: class { push = vi.fn(); } }));
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira }) },
  route: (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] ?? ''), ''),
}));

const { lessonFromIssueEvent } = await import('../src/triggers/issueUpdated.js');
const { addLessonSourceOnce } = await import('../src/db/rules.js');
const { jobsHandler } = await import('../src/index.js');

const ev = (type, to, category = 'new', items = [{ field: 'status', toString: to }]) => ({
  issue: {
    key: 'OPS-1',
    self: 'https://x.atlassian.net/rest/api/2/issue/1',
    fields: { issuetype: { name: type }, status: { statusCategory: { key: category } } },
  },
  changelog: { items },
});

beforeEach(() => {
  calls.length = 0;
  rowsQueue = [];
  insertError = null;
  requestJira.mockClear();
});

describe('lessonFromIssueEvent', () => {
  test('Bug to Reopened is a reopened_bug', () => {
    expect(lessonFromIssueEvent(ev('Bug', 'reopened'))).toEqual({
      sourceType: 'reopened_bug',
      sourceRef: 'OPS-1',
      url: 'https://x.atlassian.net/browse/OPS-1',
    });
  });
  test('Incident into done category is an incident', () => {
    expect(lessonFromIssueEvent(ev('Incident', 'Resolved', 'done')).sourceType).toBe('incident');
  });
  test('non-qualifying events return null', () => {
    expect(lessonFromIssueEvent(ev('Story', 'Reopened'))).toBeNull();
    expect(lessonFromIssueEvent(ev('Bug', 'In Progress'))).toBeNull();
    expect(lessonFromIssueEvent(ev('Incident', 'Resolved', 'done', [{ field: 'summary' }]))).toBeNull();
    expect(lessonFromIssueEvent({ issue: ev('Bug', 'Reopened').issue })).toBeNull();
  });
  test('url is null without a site', () => {
    const e = ev('Bug', 'Reopened');
    delete e.issue.self;
    expect(lessonFromIssueEvent(e).url).toBeNull();
  });
});

const lesson = { sourceType: 'reopened_bug', sourceRef: 'OPS-1', url: null };

describe('addLessonSourceOnce', () => {
  test('inserts when no row exists', async () => {
    expect(await addLessonSourceOnce(lesson)).toBe(true);
    expect(calls[1].statement).toMatch(/^INSERT INTO lesson_sources/);
  });
  test('skips when the row exists', async () => {
    rowsQueue = [[{ id: 'l1' }]];
    expect(await addLessonSourceOnce(lesson)).toBe(false);
    expect(calls.some((c) => c.statement.startsWith('INSERT'))).toBe(false);
  });
  test('returns false on a duplicate-key race', async () => {
    insertError = new Error("Duplicate entry 'OPS-1' for key 'source_ref'");
    expect(await addLessonSourceOnce(lesson)).toBe(false);
  });
});

describe('jobsHandler lesson', () => {
  test('comments once when a row was inserted', async () => {
    await jobsHandler({ body: { type: 'lesson', ...lesson } });
    expect(requestJira).toHaveBeenCalledTimes(1);
    expect(requestJira.mock.calls[0][0]).toBe('/rest/api/3/issue/OPS-1/comment');
  });
  test('does not comment on a duplicate', async () => {
    rowsQueue = [[{ id: 'l1' }]];
    await jobsHandler({ body: { type: 'lesson', ...lesson } });
    expect(requestJira).not.toHaveBeenCalled();
  });
  test('a failed comment is not rethrown', async () => {
    requestJira.mockRejectedValueOnce(new Error('boom'));
    await expect(jobsHandler({ body: { type: 'lesson', ...lesson } })).resolves.toBeUndefined();
  });
});
