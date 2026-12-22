import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('@forge/resolver', () => ({
  default: class {
    define() {}
    getDefinitions() {
      return {};
    }
  },
}));
vi.mock('@forge/kvs', () => ({ kvs: { get: vi.fn(), set: vi.fn() } }));
vi.mock('../bitbucket/src/bridge/fetchRules.js', () => ({ getBridgedRules: vi.fn(), postRuleEvents: vi.fn() }));
vi.mock('../bitbucket/src/bitbucket/client.js', () => ({
  getPullRequest: vi.fn(),
  getDiffstat: vi.fn(),
  getDiff: vi.fn(),
  getFileAtCommit: vi.fn(),
  postPrComment: vi.fn(),
  updatePrComment: vi.fn(),
}));

const { kvs } = await import('@forge/kvs');
const bridge = await import('../bitbucket/src/bridge/fetchRules.js');
const bb = await import('../bitbucket/src/bitbucket/client.js');
const { buildComment, run } = await import('../bitbucket/src/pr-comment.js');

const ids = { workspace: { uuid: '{ws}' }, repository: { uuid: '{repo}' }, pullrequest: { id: 7 } };
const created = { ...ids, eventType: 'avi:bitbucket:created:pullrequest' };
const pushed = {
  ...ids,
  eventType: 'avi:bitbucket:updated:pullrequest',
  changes: { sourceBranch: { old: { value: 'a' }, new: { value: 'b' } } },
};
const KEY = 'pr-comment:repo:7';
const rule = (code, action, extra) => ({
  code,
  title: `Title ${code}`,
  why: `Why ${code}`,
  check: { action, files: ['src/**'], must_not_contain: ['console\\.log'] },
  ...extra,
});
const DIFF = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,0 +1,2 @@\n+ok\n+console.log(1)\n';

beforeEach(() => {
  vi.clearAllMocks();
  bridge.getBridgedRules.mockResolvedValue({ ok: true, rules: [rule('PF-7', 'block')] });
  bb.getPullRequest.mockResolvedValue({ ok: true, sourceCommit: 'abc', approvers: [] });
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [{ path: 'src/a.js', status: 'modified' }], partial: false });
  bb.getDiff.mockResolvedValue({ ok: true, text: DIFF });
  bb.getFileAtCommit.mockResolvedValue({ ok: true, text: '' });
  bb.postPrComment.mockResolvedValue({ ok: true, id: 101 });
  bb.updatePrComment.mockResolvedValue({ ok: true, id: 101 });
  kvs.get.mockResolvedValue(undefined);
  kvs.set.mockResolvedValue(undefined);
});

test('buildComment lists a failing block rule with reason in a code span and why', () => {
  const text = buildComment({
    status: 'ok',
    rules: [
      { rule: rule('PF-7', 'block'), outcome: 'FAIL', reasons: ['src/a.js line 2 contains "console.log"'] },
      { rule: rule('PF-8', 'warn'), outcome: 'PASS', reasons: [] },
    ],
  });
  expect(text.split('\n')[0]).toBe('**Preflight**: 1 failed, 0 warnings, 1 passed');
  expect(text).toContain('**PF-7 Title PF-7**: FAIL (block)');
  expect(text).toContain('`src/a.js line 2 contains "console.log"`');
  expect(text).toContain('Why: Why PF-7');
  expect(text).not.toContain('could not be checked');
});

test('buildComment counts ERROR rules only when present and shows the warning', () => {
  const text = buildComment({
    status: 'ok',
    warning: 'Rules may be out of date',
    rules: [{ rule: rule('PF-1', 'warn'), outcome: 'ERROR', reasons: ['src/a.js: could not read'] }],
  });
  expect(text.split('\n')[0]).toBe('**Preflight**: 0 failed, 0 warnings, 0 passed, 1 could not be checked');
  expect(text).toContain('Rules may be out of date');
});

test('buildComment strips backticks so a reason cannot leave its code span', () => {
  const text = buildComment({ status: 'ok', rules: [{ rule: rule('PF-1', 'warn'), outcome: 'WARN', reasons: ['a`b.js: x``y'] }] });
  expect(text).toContain('`ab.js: xy`');
  expect(text.split('\n')[0]).toBe('**Preflight**: 0 failed, 1 warning, 0 passed');
});

test('buildComment with no rules says so', () => {
  expect(buildComment({ status: 'ok', rules: [] })).toContain('No Preflight rules apply to these files');
});

test.each(['error', 'too_large'])('buildComment for %s is one short line', (status) => {
  expect(buildComment({ status, message: 'boom' })).toBe('Preflight could not check this PR: boom');
});

test('created event with no stored id posts once and stores the id', async () => {
  await run(created);
  expect(bb.postPrComment).toHaveBeenCalledTimes(1);
  const [ws, repo, prId, raw] = bb.postPrComment.mock.calls[0];
  expect([ws, repo, prId]).toEqual(['{ws}', '{repo}', 7]);
  expect(raw).toContain('PF-7');
  expect(raw).toContain('1 failed');
  expect(bb.updatePrComment).not.toHaveBeenCalled();
  expect(kvs.get).toHaveBeenCalledWith(KEY);
  expect(kvs.set).toHaveBeenCalledWith(KEY, 101);
  expect(bridge.postRuleEvents).not.toHaveBeenCalled();
});

test('a push with a stored id updates that comment and does not post', async () => {
  kvs.get.mockResolvedValue(101);
  await run(pushed);
  expect(bb.updatePrComment).toHaveBeenCalledWith('{ws}', '{repo}', 7, 101, expect.stringContaining('PF-7'));
  expect(bb.postPrComment).not.toHaveBeenCalled();
  expect(kvs.set).not.toHaveBeenCalled();
});

test('a 404 on update posts a new comment and stores its id', async () => {
  kvs.get.mockResolvedValue(101);
  bb.updatePrComment.mockResolvedValue({ ok: false, status: 404, message: 'Comment not found' });
  bb.postPrComment.mockResolvedValue({ ok: true, id: 202 });
  await run(pushed);
  expect(bb.postPrComment).toHaveBeenCalledTimes(1);
  expect(kvs.set).toHaveBeenCalledWith(KEY, 202);
});

test('another update failure logs and does not post', async () => {
  kvs.get.mockResolvedValue(101);
  bb.updatePrComment.mockResolvedValue({ ok: false, status: 500, message: 'Bitbucket returned 500' });
  await run(pushed);
  expect(bb.postPrComment).not.toHaveBeenCalled();
});

test('a failed post stores nothing', async () => {
  bb.postPrComment.mockResolvedValue({ ok: false, status: 403, message: 'Bitbucket returned 403' });
  await run(created);
  expect(kvs.set).not.toHaveBeenCalled();
});

test.each([
  ['update without new commits', { ...ids, eventType: 'avi:bitbucket:updated:pullrequest' }],
  ['missing ids', { eventType: 'avi:bitbucket:created:pullrequest', workspace: { uuid: '{ws}' } }],
  ['empty event', undefined],
])('%s does nothing', async (_, event) => {
  await run(event);
  expect(bridge.getBridgedRules).not.toHaveBeenCalled();
  expect(bb.getPullRequest).not.toHaveBeenCalled();
  expect(bb.postPrComment).not.toHaveBeenCalled();
  expect(bb.updatePrComment).not.toHaveBeenCalled();
  expect(kvs.get).not.toHaveBeenCalled();
});

test('an error result posts the short could-not-check line', async () => {
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [], partial: true });
  await run(created);
  expect(bb.postPrComment.mock.calls[0][3]).toMatch(/^Preflight could not check this PR: /);
});

test.each([
  ['evaluation', () => bb.getPullRequest.mockRejectedValue(new Error('boom'))],
  ['kvs', () => kvs.get.mockRejectedValue(new Error('kvs down'))],
  ['post', () => bb.postPrComment.mockRejectedValue(new Error('post down'))],
])('a thrown %s error resolves run', async (_, arrange) => {
  arrange();
  await expect(run(created)).resolves.toBeUndefined();
});
