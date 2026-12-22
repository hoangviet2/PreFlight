import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('@forge/resolver', () => ({
  default: class {
    define() {}
    getDefinitions() {
      return {};
    }
  },
}));
vi.mock('../bitbucket/src/bridge/fetchRules.js', () => ({ getBridgedRules: vi.fn(), postRuleEvents: vi.fn() }));
vi.mock('../bitbucket/src/bitbucket/client.js', () => ({
  getPullRequest: vi.fn(),
  getDiffstat: vi.fn(),
  getDiff: vi.fn(),
  getFileAtCommit: vi.fn(),
}));

const bridge = await import('../bitbucket/src/bridge/fetchRules.js');
const bb = await import('../bitbucket/src/bitbucket/client.js');
const { run } = await import('../bitbucket/src/merge-check.js');

const event = { workspace: { uuid: '{ws}' }, repository: { uuid: '{repo}' }, pullrequest: { id: 7 } };
const rule = (code, action, extra) => ({
  code,
  title: `Title ${code}`,
  ownerAccount: 'owner-1',
  check: { action, files: ['src/**'], must_not_contain: ['console\\.log'] },
  ...extra,
});
const DIFF = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,0 +1,2 @@\n+ok\n+console.log(1)\n';
const pr = (approvers = []) => ({ ok: true, sourceCommit: 'abc', approvers });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  bridge.getBridgedRules.mockResolvedValue({ ok: true, rules: [rule('PF-1', 'block')] });
  bridge.postRuleEvents.mockResolvedValue({ ok: true });
  bb.getPullRequest.mockResolvedValue(pr());
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [{ path: 'src/a.js', status: 'modified' }], partial: false });
  bb.getDiff.mockResolvedValue({ ok: true, text: DIFF });
  bb.getFileAtCommit.mockResolvedValue({ ok: true, text: '' });
});

test('failing block rule blocks with code, title and reason', async () => {
  const r = await run(event);
  expect(r.success).toBe(false);
  expect(r.message).toContain('PF-1 Title PF-1: src/a.js line 2 contains "console.log", which this rule doesn\'t allow');
  expect(r.message).not.toContain('/console\\.log/');
  expect(bridge.postRuleEvents).toHaveBeenCalledWith([{ ruleCode: 'PF-1', type: 'hit', ref: '{repo}/pr/7@abc' }]);
});

test('owner approval lifts the block', async () => {
  bb.getPullRequest.mockResolvedValue(pr(['someone', 'owner-1']));
  expect(await run(event)).toEqual({ success: true });
});

test('approvals without the owner keep the block', async () => {
  bb.getPullRequest.mockResolvedValue(pr(['someone']));
  expect((await run(event)).success).toBe(false);
});

test('rule without owner is not lifted by approvals', async () => {
  bridge.getBridgedRules.mockResolvedValue({ ok: true, rules: [rule('PF-1', 'block', { ownerAccount: null })] });
  bb.getPullRequest.mockResolvedValue(pr([undefined, null]));
  expect((await run(event)).success).toBe(false);
});

test('failing warn rule passes', async () => {
  bridge.getBridgedRules.mockResolvedValue({ ok: true, rules: [rule('PF-1', 'warn')] });
  expect(await run(event)).toEqual({ success: true });
  expect(bridge.postRuleEvents).not.toHaveBeenCalled();
});

test('one hit per blocking rule; a logging rejection keeps the block', async () => {
  bridge.getBridgedRules.mockResolvedValue({
    ok: true,
    rules: [rule('PF-1', 'block'), rule('PF-2', 'block'), rule('PF-3', 'warn')],
  });
  bridge.postRuleEvents.mockRejectedValue(new Error('down'));
  const r = await run(event);
  expect(r.success).toBe(false);
  expect(bridge.postRuleEvents.mock.calls[0][0].map((e) => [e.ruleCode, e.type])).toEqual([
    ['PF-1', 'hit'],
    ['PF-2', 'hit'],
  ]);
});

test('a throwing postRuleEvents keeps the block', async () => {
  bridge.postRuleEvents.mockImplementation(() => {
    throw new Error('sync');
  });
  expect((await run(event)).success).toBe(false);
});

test('message from many long reasons stays within 1000 chars', async () => {
  const rules = Array.from({ length: 30 }, (_, i) => rule(`PF-${i}`, 'block', { title: 'x'.repeat(200) }));
  bridge.getBridgedRules.mockResolvedValue({ ok: true, rules });
  const r = await run(event);
  expect(r.success).toBe(false);
  expect(r.message.length).toBeLessThanOrEqual(1000);
});

const degraded = { success: true, message: expect.stringContaining("couldn't check") };

test.each([
  ['bridge error', () => bridge.getBridgedRules.mockResolvedValue({ ok: false, rules: [], message: 'Rules bridge not configured' })],
  ['client ok: false', () => bb.getDiff.mockResolvedValue({ ok: false, message: 'Bitbucket returned 500' })],
  ['partial diffstat', () => bb.getDiffstat.mockResolvedValue({ ok: true, files: [], partial: true })],
  ['thrown error', () => bb.getPullRequest.mockRejectedValue(new Error('boom'))],
  ['missing ids', () => {}, {}],
])('%s passes with a couldn\'t check message', async (_, arrange, ev = event) => {
  arrange();
  expect(await run(ev)).toEqual(degraded);
});

test('timeout passes with a couldn\'t check message', async () => {
  vi.useFakeTimers();
  bridge.getBridgedRules.mockReturnValue(new Promise(() => {}));
  const p = run(event);
  await vi.advanceTimersByTimeAsync(9000);
  expect(await p).toEqual({ success: true, message: expect.stringContaining('it took too long') });
});

test('a slow evaluation inside the time limit still blocks', async () => {
  vi.useFakeTimers();
  bridge.getBridgedRules.mockReturnValue(
    new Promise((resolve) => setTimeout(() => resolve({ ok: true, rules: [rule('PF-1', 'block')] }), 6000)),
  );
  const p = run(event);
  await vi.advanceTimersByTimeAsync(6000);
  expect((await p).success).toBe(false);
});
