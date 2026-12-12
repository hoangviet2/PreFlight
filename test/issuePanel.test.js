import { beforeEach, describe, expect, test, vi } from 'vitest';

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
vi.mock('../src/db/rules.js', () => ({
  getRuleById: vi.fn(),
  listDraftRulesForIssue: vi.fn(async () => []),
  updateRule: vi.fn(async (id, f) => ({ id, ...f })),
}));
vi.mock('@forge/api', () => ({ default: {}, route: () => '' }));
vi.mock('../src/graph/publish.js', () => ({ publishRule: vi.fn(async () => {}) }));

const db = await import('../src/db/rules.js');
const { handler } = await import('../src/resolvers/jira-issue-panel.js');
const context = { accountId: 'ctx-user', extension: { issue: { key: 'OPS-1' } } };
const draft = { id: 'r1', title: 'T', why: 'W', status: 'draft' };

beforeEach(() => vi.clearAllMocks());

describe('issue panel resolvers', () => {
  test('listDraftRules loads the drafts of the context issue', async () => {
    db.listDraftRulesForIssue.mockResolvedValue([{ id: 'r1' }]);
    db.getRuleById.mockResolvedValue({ ...draft, sources: [] });
    const res = await handler.listDraftRules({ context });
    expect(db.listDraftRulesForIssue).toHaveBeenCalledWith('OPS-1');
    expect(res.rules).toEqual([{ ...draft, sources: [] }]);
  });

  test('listDraftRules without an issue key returns an error', async () => {
    const res = await handler.listDraftRules({ context: { accountId: 'ctx-user' } });
    expect(res.error).toBeTruthy();
    expect(db.listDraftRulesForIssue).not.toHaveBeenCalled();
  });

  test('approveRule still returns the approved rule when publishing throws', async () => {
    db.getRuleById.mockResolvedValue(draft);
    const { publishRule } = await import('../src/graph/publish.js');
    publishRule.mockRejectedValueOnce(new Error('graph down'));
    const res = await handler.approveRule({ payload: { id: 'r1' }, context });
    expect(res.rule).toMatchObject({ id: 'r1', status: 'approved' });
  });

  test('approveRule records the approver and time', async () => {
    db.getRuleById.mockResolvedValue(draft);
    await handler.approveRule({ payload: { id: 'r1' }, context });
    expect(db.updateRule).toHaveBeenCalledWith('r1', expect.objectContaining({ status: 'approved', approvedBy: 'ctx-user', ownerAccount: 'ctx-user' }));
    expect(db.updateRule.mock.calls[0][1].approvedAt).toBeTruthy();
  });

  test('rejectRule sets rejected', async () => {
    db.getRuleById.mockResolvedValue(draft);
    await handler.rejectRule({ payload: { id: 'r1' }, context });
    expect(db.updateRule).toHaveBeenCalledWith('r1', { status: 'rejected' });
  });

  test('updateCheck with invalid input returns errors and writes nothing', async () => {
    db.getRuleById.mockResolvedValue(draft);
    const res = await handler.updateCheck({ payload: { id: 'r1', paths: ['src/[x'], mustContain: ['x'], action: 'warn' }, context });
    expect(res.errors.length).toBeGreaterThan(0);
    expect(db.updateRule).not.toHaveBeenCalled();
  });

  test('actions on a non-draft rule are refused', async () => {
    db.getRuleById.mockResolvedValue({ ...draft, status: 'approved' });
    for (const name of ['approveRule', 'rejectRule', 'updateCheck']) {
      const res = await handler[name]({ payload: { id: 'r1', paths: ['src/**'], action: 'warn' }, context });
      expect(res).toEqual({ error: 'Only draft rules can be changed.' });
    }
    expect(db.updateRule).not.toHaveBeenCalled();
  });
});
