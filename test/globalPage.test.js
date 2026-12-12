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
  listAllRuleEvents: vi.fn(async () => []),
  listRules: vi.fn(async () => []),
  updateRule: vi.fn(async (id, f) => ({ id, ...f })),
}));

const requestJira = vi.fn();
const requestTeamworkGraph = vi.fn();
const secrets = new Map();
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira, requestTeamworkGraph }) },
  route: (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] ?? ''), ''),
  webTrigger: { getUrl: async (key) => `https://x.hello.atlassian-dev.net/${key}` },
}));
const store = new Map();
const kvsGet = vi.fn(async (k) => store.get(k));
vi.mock('@forge/kvs', () => ({
  kvs: { get: kvsGet, getSecret: async (k) => secrets.get(k), setSecret: async (k, v) => void secrets.set(k, v) },
}));
vi.mock('../src/graph/publish.js', () => ({ publishRule: vi.fn(async () => {}), unpublishRule: vi.fn(async () => {}) }));
const admin = (yes) =>
  requestJira.mockResolvedValue({ ok: true, json: async () => ({ permissions: { ADMINISTER: { havePermission: yes } } }) });

const db = await import('../src/db/rules.js');
const { unpublishRule } = await import('../src/graph/publish.js');
const { handler, toRelatedWork } = await import('../src/resolvers/jira-global-page.js');
const context = { accountId: 'ctx-user' };
const valid = { title: 'T', why: 'W', paths: ['src/**'], mustContain: ['x'], action: 'warn' };

beforeEach(() => vi.clearAllMocks());

describe('global page resolvers', () => {
  test('getNearMisses summarizes all rule events and is wrapped in safe', async () => {
    expect(await handler.getNearMisses({})).toEqual({ total: 0, human: 0, ai: 0, byRule: {} });
    db.listAllRuleEvents.mockRejectedValueOnce(new Error('db down'));
    expect((await handler.getNearMisses({})).error).toBeTruthy();
  });

  test('create with invalid glob or regex returns field errors and writes nothing', async () => {
    const res = await handler.createRule({ payload: { ...valid, paths: ['src/[x'], mustContain: ['('] }, context });
    expect(res.errors.map((e) => e.field)).toEqual(['paths[0]', 'mustContain[0]']);
    expect(db.createRule).not.toHaveBeenCalled();
  });

  test('create maps the validated rule to a draft', async () => {
    const res = await handler.createRule({ payload: valid, context });
    expect(res.rule.check).toEqual({ files: ['src/**'], must_contain: ['x'], must_not_contain: [], action: 'warn' });
    expect(res.rule.createdBy).toBe('ctx-user');
    expect(res.rule.ownerAccount).toBe('ctx-user');
  });

  test('create uses the picked owner', async () => {
    const res = await handler.createRule({ payload: { ...valid, ownerAccount: 'picked' }, context });
    expect(res.rule.ownerAccount).toBe('picked');
  });

  test('setOwner updates the owner on any status and rejects bad input', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'approved', ownerAccount: 'ctx-user' });
    expect(await handler.setOwner({ payload: { id: 'r1', ownerAccount: 'new' }, context })).toEqual({ rule: { id: 'r1', ownerAccount: 'new' } });
    expect((await handler.setOwner({ payload: { id: 'r1', ownerAccount: '' }, context })).error).toBeTruthy();
    db.getRuleById.mockResolvedValue(null);
    expect(await handler.setOwner({ payload: { id: 'x', ownerAccount: 'new' }, context })).toEqual({ error: 'Rule not found.' });
    expect(db.updateRule).toHaveBeenCalledTimes(1);
  });

  test('setOwner refuses non-owners unless they are Jira admins', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'approved', ownerAccount: 'someone-else' });
    admin(false);
    const res = await handler.setOwner({ payload: { id: 'r1', ownerAccount: 'ctx-user' }, context });
    expect(res).toMatchObject({ forbidden: true, error: 'Only the rule owner or a Jira admin can change the owner.' });
    expect(db.updateRule).not.toHaveBeenCalled();
    admin(true);
    expect((await handler.setOwner({ payload: { id: 'r1', ownerAccount: 'ctx-user' }, context })).rule.ownerAccount).toBe('ctx-user');
  });

  test('retireRule moves an approved rule to stale and unpublishes it for its owner', async () => {
    const rule = { id: 'r1', status: 'approved', ownerAccount: 'ctx-user' };
    db.getRuleById.mockResolvedValue(rule);
    expect(await handler.retireRule({ payload: { id: 'r1' }, context })).toEqual({ rule: { id: 'r1', status: 'stale' } });
    expect(db.updateRule).toHaveBeenCalledWith('r1', { status: 'stale' });
    expect(unpublishRule).toHaveBeenCalledWith(rule);
  });

  test('retireRule lets a Jira admin retire, refuses other non-owners', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'approved', ownerAccount: 'someone-else' });
    admin(false);
    expect(await handler.retireRule({ payload: { id: 'r1' }, context })).toEqual({
      error: 'Only the rule owner or a Jira admin can retire a rule.',
      forbidden: true,
    });
    expect(db.updateRule).not.toHaveBeenCalled();
    admin(true);
    expect((await handler.retireRule({ payload: { id: 'r1' }, context })).rule.status).toBe('stale');
  });

  test('retireRule refuses non-approved rules and bad ids', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'draft', ownerAccount: 'ctx-user' });
    expect(await handler.retireRule({ payload: { id: 'r1' }, context })).toEqual({ error: 'Only approved rules can be retired.' });
    expect(await handler.retireRule({ payload: {}, context })).toEqual({ error: 'Missing rule id.' });
    db.getRuleById.mockResolvedValue(null);
    expect(await handler.retireRule({ payload: { id: 'x' }, context })).toEqual({ error: 'Rule not found.' });
    expect(db.updateRule).not.toHaveBeenCalled();
    expect(unpublishRule).not.toHaveBeenCalled();
  });

  test('listRules reports whether the caller is a Jira admin', async () => {
    admin(true);
    expect(await handler.listRules({ payload: {}, context })).toEqual({ rules: [], isAdmin: true, bitbucketConnected: false });
  });

  test('listRules reports Bitbucket connected once the key is set, and when reading it fails', async () => {
    admin(false);
    db.listRules.mockResolvedValueOnce([{ id: 'r1' }]);
    db.getRuleById.mockResolvedValue({ id: 'r1' });
    store.set('bitbucket-connected', true);
    expect(await handler.listRules({ payload: {}, context })).toEqual({ rules: [{ id: 'r1' }], isAdmin: false, bitbucketConnected: true });
    store.clear();
    db.listRules.mockResolvedValueOnce([{ id: 'r1' }]);
    kvsGet.mockRejectedValueOnce(new Error('kvs down'));
    expect(await handler.listRules({ payload: {}, context })).toEqual({ rules: [{ id: 'r1' }], isAdmin: false, bitbucketConnected: true });
  });

  test('approve uses context accountId and a timestamp, ignoring the payload', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'draft' });
    await handler.approveRule({ payload: { id: 'r1', accountId: 'attacker' }, context });
    expect(db.updateRule).toHaveBeenCalledWith('r1', {
      status: 'approved',
      approvedBy: 'ctx-user',
      approvedAt: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
      ownerAccount: 'ctx-user',
    });
  });

  test('approve makes the approver the owner of an ownerless draft', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'draft', ownerAccount: null });
    const res = await handler.approveRule({ payload: { id: 'r1' }, context });
    expect(db.updateRule).toHaveBeenCalledWith('r1', expect.objectContaining({ status: 'approved', approvedBy: 'ctx-user', ownerAccount: 'ctx-user' }));
    expect(res.rule.ownerAccount).toBe('ctx-user');
  });

  test('approve keeps an existing owner', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'draft', ownerAccount: 'carlos' });
    await handler.approveRule({ payload: { id: 'r1' }, context });
    expect(db.updateRule.mock.calls[0][1]).not.toHaveProperty('ownerAccount');
  });

  test('a Jira admin can set an owner on an ownerless approved rule', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'approved', ownerAccount: null });
    admin(true);
    expect(await handler.setOwner({ payload: { id: 'r1', ownerAccount: 'new' }, context })).toEqual({ rule: { id: 'r1', ownerAccount: 'new' } });
    admin(false);
    expect(await handler.setOwner({ payload: { id: 'r1', ownerAccount: 'new' }, context })).toMatchObject({ forbidden: true });
  });

  test('approve, reject and edit refuse non-draft rules', async () => {
    db.getRuleById.mockResolvedValue({ id: 'r1', status: 'approved' });
    for (const name of ['approveRule', 'rejectRule', 'updateCheck']) {
      expect((await handler[name]({ payload: { id: 'r1', ...valid }, context })).error).toMatch(/draft/);
    }
    expect(db.updateRule).not.toHaveBeenCalled();
  });

  const rules = { d1: { id: 'd1', status: 'draft' }, d2: { id: 'd2', status: 'draft' }, a1: { id: 'a1', status: 'approved' } };
  const byId = () => db.getRuleById.mockImplementation(async (id) => rules[id] ?? null);

  test('approveRules approves each draft as the context user', async () => {
    byId();
    const res = await handler.approveRules({ payload: { ids: ['d1', 'd2', 'd1'], accountId: 'attacker' }, context });
    expect(res).toEqual({ succeeded: ['d1', 'd2'], failed: [] });
    for (const id of ['d1', 'd2'])
      expect(db.updateRule).toHaveBeenCalledWith(id, {
        status: 'approved',
        approvedBy: 'ctx-user',
        approvedAt: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
        ownerAccount: 'ctx-user',
      });
    expect(db.updateRule).toHaveBeenCalledTimes(2);
  });

  test('batch failures do not stop the rest', async () => {
    for (const [name, status] of [['approveRules', 'approved'], ['rejectRules', 'rejected']]) {
      vi.clearAllMocks();
      byId();
      db.updateRule.mockRejectedValueOnce(new Error('boom'));
      const res = await handler[name]({ payload: { ids: ['d2', 'd1', 'a1', 'nope'] }, context });
      expect(res.succeeded).toEqual(['d1']);
      expect(res.failed).toEqual([
        { id: 'd2', error: expect.any(String) },
        { id: 'a1', error: expect.stringMatching(/draft/) },
        { id: 'nope', error: expect.stringMatching(/not found/) },
      ]);
      expect(db.updateRule).toHaveBeenCalledTimes(2);
      expect(db.updateRule).toHaveBeenLastCalledWith('d1', expect.objectContaining({ status }));
    }
  });

  test('batch rejects bad payloads without updating', async () => {
    byId();
    for (const ids of ['d1', [], Array.from({ length: 51 }, (_, i) => `r${i}`), ['d1', 3], ['d1', '']]) {
      for (const name of ['approveRules', 'rejectRules'])
        expect((await handler[name]({ payload: { ids }, context })).error).toBeTruthy();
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

describe('bridge settings', () => {
  beforeEach(() => secrets.clear());

  test('admin gets the URL and a stable secret; regenerate replaces it', async () => {
    admin(true);
    const first = await handler.getBridgeSettings({ context });
    expect(first.url).toBe('https://x.hello.atlassian-dev.net/rules-bridge');
    expect(first.secret).toMatch(/^[0-9a-f]{64}$/);
    expect((await handler.getBridgeSettings({ context })).secret).toBe(first.secret);
    const next = await handler.regenerateBridgeSecret({ context });
    expect(next.secret).not.toBe(first.secret);
    expect((await handler.getBridgeSettings({ context })).secret).toBe(next.secret);
  });

  test('non-admin gets { error } and no secret, and nothing is generated', async () => {
    admin(false);
    for (const fn of ['getBridgeSettings', 'regenerateBridgeSecret']) {
      const res = await handler[fn]({ context });
      expect(res).toMatchObject({ error: expect.any(String), forbidden: true });
      expect(res).not.toHaveProperty('secret');
      expect(res).not.toHaveProperty('url');
    }
    expect(secrets.size).toBe(0);
    expect(String(requestJira.mock.calls[0][0])).toContain('mypermissions?permissions=ADMINISTER');
  });
});

describe('related work', () => {
  const rule = { id: 'r1', sources: [{ sourceType: 'jira', sourceRef: 'ABC-1' }, { sourceType: 'jira', sourceRef: 'bad ref' }] };
  const ctx = { cloudId: 'c1' };
  beforeEach(() => {
    db.getRuleById.mockResolvedValue(rule);
    requestJira.mockResolvedValue({ ok: true, json: async () => ({ id: '10001' }) });
  });

  test('toRelatedWork drops malformed, non-https and duplicate nodes and caps at 5', () => {
    expect(toRelatedWork(null)).toEqual([]);
    expect(toRelatedWork({ edges: 'x' })).toEqual([]);
    const edges = [{ node: { url: 'http://x', title: 'a' } }, null, ...Array.from({ length: 7 }, (_, i) => ({ node: { url: `https://x/${i % 6}`, title: `t${i}` } }))];
    const out = toRelatedWork({ edges });
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ key: 'PR', summary: 't0', url: 'https://x/0' });
  });

  test('passes issue ARIs only as variables and maps PRs to the rule', async () => {
    requestTeamworkGraph.mockResolvedValue({ ok: true, json: async () => ({ data: { w0: { edges: [{ node: { title: 'Fix', url: 'https://bb/pr/1' } }] } } }) });
    const res = await handler.getRelatedWork({ payload: { ruleIds: ['r1'] }, context: ctx });
    const [query, variables] = requestTeamworkGraph.mock.calls[0];
    expect(variables).toEqual({ id0: 'ari:cloud:jira:c1:issue/10001' });
    expect(query).not.toContain('ari:');
    expect(query).not.toContain('ABC-1');
    expect(res).toEqual({ related: { r1: [{ key: 'PR', summary: 'Fix', url: 'https://bb/pr/1' }] } });
  });

  test('a rejected or slow graph call gives empty related work', async () => {
    requestTeamworkGraph.mockRejectedValue(new Error('403'));
    expect(await handler.getRelatedWork({ payload: { ruleIds: ['r1'] }, context: ctx })).toEqual({ related: {} });
    vi.useFakeTimers();
    requestTeamworkGraph.mockReturnValue(new Promise(() => {}));
    const pending = handler.getRelatedWork({ payload: { ruleIds: ['r1'] }, context: ctx });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toEqual({ related: {} });
    vi.useRealTimers();
  });
});
