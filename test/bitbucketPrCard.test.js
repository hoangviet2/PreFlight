import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('@forge/resolver', () => ({
  default: class {
    fns = {};
    define(name, fn) {
      this.fns[name] = fn;
    }
    getDefinitions() {
      return this.fns;
    }
  },
}));
vi.mock('../bitbucket/src/bridge/fetchRules.js', async (orig) => ({
  NOT_CONNECTED: (await orig()).NOT_CONNECTED,
  getBridgedRules: vi.fn(),
  postRuleEvents: vi.fn(),
}));
vi.mock('../bitbucket/src/bitbucket/client.js', () => ({
  getPullRequest: vi.fn(),
  getDiffstat: vi.fn(),
  getDiff: vi.fn(),
  getFileAtCommit: vi.fn(),
}));

const bridge = await import('../bitbucket/src/bridge/fetchRules.js');
const bb = await import('../bitbucket/src/bitbucket/client.js');
const { handler } = await import('../bitbucket/src/resolvers/bitbucket-pr-card.js');

const context = { extension: { workspace: { uuid: '{ws}' }, repository: { uuid: '{repo}' }, pullRequest: { id: 7 } } };
const rule = (code, files, extra) => ({ code, check: { action: 'block', files, ...extra } });
const RULES = [
  rule('PF-1', ['src/**'], { must_not_contain: ['TODO'] }),
  rule('PF-2', ['src/**'], { must_not_contain: ['console\\.log'] }),
  rule('PF-3', ['docs/**'], { must_not_contain: ['x'] }),
];
const DIFF = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,0 +1,2 @@\n+ok\n+console.log(1)\n';
const run = (payload = {}) => handler.getPrChecks({ payload, context });

beforeEach(() => {
  vi.clearAllMocks();
  bridge.getBridgedRules.mockResolvedValue({ ok: true, rules: RULES });
  bridge.postRuleEvents.mockResolvedValue({ ok: true });
  bb.getPullRequest.mockResolvedValue({ ok: true, sourceCommit: 'abc' });
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [{ path: 'src/a.js', status: 'modified' }], partial: false });
  bb.getDiff.mockResolvedValue({ ok: true, text: DIFF });
  bb.getFileAtCommit.mockResolvedValue({ ok: true, text: '' });
});

test('failing rules first, summary count, only matching rules', async () => {
  const r = await run();
  expect(r.status).toBe('ok');
  expect(r.rules.map((x) => [x.rule.code, x.outcome])).toEqual([['PF-2', 'FAIL'], ['PF-1', 'PASS']]);
  expect(r.rules[0].reasons).toEqual(['src/a.js line 2 contains "console.log", which this rule doesn\'t allow']);
  expect(r.summary).toBe('1 failed, 0 warnings, 1 passed');
});

test('summary counts warnings and errors apart from failures', async () => {
  const hit = (code, action, pattern = 'console') => ({ code, check: { action, files: ['src/**'], must_not_contain: [pattern] } });
  const summary = async (...rules) => {
    bridge.getBridgedRules.mockResolvedValue({ ok: true, rules });
    return (await run()).summary;
  };
  expect(await summary(hit('A', 'warn'), hit('B', 'block'), hit('C', 'warn'))).toBe('1 failed, 2 warnings, 0 passed');
  expect(await summary(hit('A', 'warn'))).toContain('1 warning,');
  expect(await summary(hit('A', 'warn'), hit('B', 'block', '('))).toBe('0 failed, 1 warning, 0 passed, 1 could not be checked');
});

test('identical reasons within a rule show once', async () => {
  bridge.getBridgedRules.mockResolvedValue({ ok: true, rules: [rule('PF-1', ['src/**'], { must_not_contain: ['console.log', 'log\\b'] })] });
  expect((await run()).rules[0].reasons).toEqual(["src/a.js line 2 has code this rule doesn't allow"]);
});

test('empty when no rule matches the changed files', async () => {
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [{ path: 'img/x.png', status: 'added' }], partial: false });
  expect((await run()).status).toBe('empty');
});

test('too large when diffstat is partial', async () => {
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [], partial: true });
  expect(await run()).toEqual({ status: 'too_large', message: expect.stringContaining('too large') });
});

test('client error gives a friendly error', async () => {
  bb.getDiff.mockResolvedValue({ ok: false, message: 'Bitbucket returned 500, partial check' });
  const r = await run();
  expect(r.status).toBe('error');
  expect(r.message).not.toMatch(/500|Error/);
});

test('bridge not configured with no cache points to the Preflight settings page', async () => {
  bridge.getBridgedRules.mockResolvedValue({ ok: false, rules: [], message: bridge.NOT_CONNECTED });
  const r = await run();
  expect(r.status).toBe('error');
  expect(r.message).toMatch(/Workspace settings > Preflight settings/);
});

test('stale cached rules proceed with a warning', async () => {
  bridge.getBridgedRules.mockResolvedValue({ ok: false, rules: RULES, message: 'Rules may be stale' });
  const r = await run();
  expect(r.status).toBe('ok');
  expect(r.message).toBe('Rules may be stale');
});

test('ids come from context, not payload', async () => {
  await run({ workspace: 'evil', repo: 'evil', prId: 999, extension: {} });
  for (const fn of [bb.getPullRequest, bb.getDiffstat, bb.getDiff]) expect(fn).toHaveBeenCalledWith('{ws}', '{repo}', 7);
});

test('real PR card context: workspace comes from context.workspaceId, wrapped in braces', async () => {
  await handler.getPrChecks({ payload: {}, context: { workspaceId: 'ws', extension: { repository: { uuid: '{repo}' }, pullRequest: { id: 7 } } } });
  expect(bb.getPullRequest).toHaveBeenCalledWith('{ws}', '{repo}', 7);
});

test('ok card posts shown for every rule and hit only for non-PASS', async () => {
  await run();
  const ref = '{repo}/pr/7@abc';
  expect(bridge.postRuleEvents).toHaveBeenCalledWith([
    { ruleCode: 'PF-2', type: 'shown', ref },
    { ruleCode: 'PF-2', type: 'hit', ref },
    { ruleCode: 'PF-1', type: 'shown', ref },
  ]);
});

test('logging failures do not change the card', async () => {
  const good = await run();
  bridge.postRuleEvents.mockRejectedValue(new Error('boom'));
  expect(await run()).toEqual(good);
  bridge.postRuleEvents.mockResolvedValue({ ok: false });
  expect(await run()).toEqual(good);
});

test('empty, too_large and error cards post nothing', async () => {
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [{ path: 'img/x.png', status: 'added' }], partial: false });
  await run();
  bb.getDiffstat.mockResolvedValue({ ok: true, files: [], partial: true });
  await run();
  bb.getDiff.mockResolvedValue({ ok: false, message: 'x' });
  await run();
  expect(bridge.postRuleEvents).not.toHaveBeenCalled();
});
