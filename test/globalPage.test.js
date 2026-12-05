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
  createRule: vi.fn(async (r) => ({ id: 'new', ...r })),
  getRuleById: vi.fn(),
  listRules: vi.fn(async () => []),
  updateRule: vi.fn(async (id, f) => ({ id, ...f })),
}));

const db = await import('../src/db/rules.js');
const { handler } = await import('../src/resolvers/jira-global-page.js');
const context = { accountId: 'ctx-user' };
const valid = { title: 'T', why: 'W', paths: ['src/**'], mustContain: ['x'], action: 'warn' };

beforeEach(() => vi.clearAllMocks());

describe('global page resolvers', () => {
  test('create with invalid glob or regex returns field errors and writes nothing', async () => {
    const res = await handler.createRule({ payload: { ...valid, paths: ['src/[x'], mustContain: ['('] }, context });
    expect(res.errors.map((e) => e.field)).toEqual(['paths[0]', 'mustContain[0]']);
    expect(db.createRule).not.toHaveBeenCalled();
  });

  test('create maps the validated rule to a draft', async () => {
    const res = await handler.createRule({ payload: valid, context });
    expect(res.rule.check).toEqual({ files: ['src/**'], must_contain: ['x'], must_not_contain: [], action: 'warn' });
    expect(res.rule.createdBy).toBe('ctx-user');
  });

  test('approve uses context accountId and a timestamp, ignoring the payload', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'draft' });
    await handler.approveRule({ payload: { id: 'r1', accountId: 'attacker' }, context });
    expect(db.updateRule).toHaveBeenCalledWith('r1', {
      status: 'approved',
      approvedBy: 'ctx-user',
      approvedAt: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
    });
  });

  test('approve, reject and edit refuse non-draft rules', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'approved' });
    for (const name of ['approveRule', 'rejectRule', 'updateCheck']) {
      expect((await handler[name]({ payload: { id: 'r1', ...valid }, context })).error).toMatch(/draft/);
    }
    expect(db.updateRule).not.toHaveBeenCalled();
  });

  test('invalid check edit returns field errors', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'draft', title: 'T', why: 'W' });
    const res = await handler.updateCheck({ payload: { id: 'r1', paths: ['a{'], action: 'warn' }, context });
    expect(res.errors[0].field).toBe('paths[0]');
    expect(db.updateRule).not.toHaveBeenCalled();
  });

  test('db failure returns a message instead of throwing', async () => {
    db.listRules.mockRejectedValueOnce(new Error('boom'));
    expect((await handler.listRules({ payload: {}, context })).error).toBeTruthy();
  });
});
