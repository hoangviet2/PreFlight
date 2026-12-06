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
  createRule: vi.fn(async (r) => r),
  getRuleByCode: vi.fn(),
  listRules: vi.fn(async () => [{ code: 'PF-7', isDemo: true }, { code: 'X-1', isDemo: false }]),
  deleteDemoRules: vi.fn(async () => {}),
}));

const requestJira = vi.fn();
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira }) },
  route: (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] === undefined ? '' : encodeURIComponent(v[i])), ''),
}));

vi.mock('../src/graph/publish.js', () => ({ getPublishError: vi.fn(async () => null) }));
const { getPublishError } = await import('../src/graph/publish.js');
const db = await import('../src/db/rules.js');
const { handler } = await import('../src/resolvers/jira-admin-page.js');
const context = { accountId: 'me', localId: 'ari:cloud:ecosystem::extension/app1/env1/static/jira-admin-page' };
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const project = { key: 'PAY', name: 'Pay', issueTypes: [{ id: '1', name: 'Bug' }, { id: '2', name: 'Task' }, { id: '3', name: 'Sub', subtask: true }] };

// Routes fake Jira by path; `issues` is what JQL search returns, `onCreate` answers POST /issue.
function jira({ admin = true, issues = [], onCreate } = {}) {
  let n = 0;
  requestJira.mockImplementation(async (path, init) => {
    if (path.includes('mypermissions')) return reply({ permissions: { ADMINISTER: { havePermission: admin } } });
    if (path.includes('project/search')) return reply({ values: [project] });
    if (path.includes('search/jql')) return reply({ issues });
    if (init?.method === 'DELETE') return reply(null, 204);
    if (init?.method === 'POST') return onCreate ? onCreate(++n) : reply({ key: `PAY-${++n}` });
    throw new Error(`unexpected ${path}`);
  });
}
const creates = () => requestJira.mock.calls.filter(([, init]) => init?.method === 'POST');

beforeEach(() => vi.clearAllMocks());

describe('admin page resolvers', () => {
  test('non-admins are refused by every resolver', async () => {
    jira({ admin: false });
    for (const name of ['listProjects', 'loadDemoData', 'removeDemoData']) {
      expect(await handler[name]({ payload: { projectKey: 'PAY' }, context })).toMatchObject({ forbidden: true });
    }
    expect(creates()).toHaveLength(0);
    expect(db.deleteDemoRules).not.toHaveBeenCalled();
  });

  test('load creates 4 issues and 3 valid demo draft rules', async () => {
    jira();
    db.getRuleByCode.mockResolvedValue(null);
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(res.failed).toEqual([]);
    expect(res.created.map((c) => c.key ?? c.code)).toEqual(['PAY-1', 'PAY-2', 'PAY-3', 'PAY-4', 'PF-7', 'PF-3', 'PF-11']);
    expect(res.created[0].url).toBe('/browse/PAY-1');
    expect(res.created[4].url).toBe('/jira/apps/app1/env1');
    const first = JSON.parse(creates()[0][1].body).fields;
    expect(first).toMatchObject({ project: { key: 'PAY' }, issuetype: { id: '1' }, labels: ['incident', 'preflight-demo'] });
    expect(first.description.type).toBe('doc');
    expect(JSON.parse(creates()[1][1].body).fields.issuetype.id).toBe('2');
    expect(db.createRule).toHaveBeenCalledWith(expect.objectContaining({ code: 'PF-7', status: 'draft', isDemo: true }));
    expect(db.createRule.mock.calls[0][0].sources[0]).toEqual({ sourceType: 'jira', sourceRef: 'PAY-219' });
  });

  test('second load with everything present creates nothing and skips all', async () => {
    jira({ issues: [{ key: 'PAY-9' }] });
    db.getRuleByCode.mockResolvedValue({ code: 'x' });
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(creates()).toHaveLength(0);
    expect(db.createRule).not.toHaveBeenCalled();
    expect(res.created).toEqual([]);
    expect(res.skipped).toHaveLength(7);
  });

  test('one failed issue create still returns the other results', async () => {
    jira({ onCreate: (n) => (n === 2 ? reply({}, 400) : reply({ key: `PAY-${n}` })) });
    db.getRuleByCode.mockResolvedValue(null);
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(res.failed).toHaveLength(1);
    expect(res.created).toHaveLength(6);
  });

  test('load rejects a project the user cannot see', async () => {
    jira();
    expect((await handler.loadDemoData({ payload: { projectKey: 'NOPE' }, context })).error).toBeTruthy();
    expect(creates()).toHaveLength(0);
  });

  test('getGraphStatus returns the saved failure or null, admins only', async () => {
    jira();
    expect(await handler.getGraphStatus({ context })).toEqual({ failure: null });
    getPublishError.mockResolvedValueOnce({ message: 'boom', at: 't' });
    expect(await handler.getGraphStatus({ context })).toEqual({ failure: { message: 'boom', at: 't' } });
    jira({ admin: false });
    expect(await handler.getGraphStatus({ context })).toMatchObject({ forbidden: true });
  });

  test('remove deletes only label-matched issues and demo rules', async () => {
    jira({ issues: [{ key: 'PAY-1' }, { key: 'PAY-2' }] });
    const res = await handler.removeDemoData({ context });
    const search = requestJira.mock.calls.find(([p]) => p.includes('search/jql'))[0];
    expect(decodeURIComponent(search)).toContain('jql=labels = preflight-demo&');
    const deleted = requestJira.mock.calls.filter(([, i]) => i?.method === 'DELETE').map(([p]) => p);
    expect(deleted).toEqual(['/rest/api/3/issue/PAY-1', '/rest/api/3/issue/PAY-2']);
    expect(db.deleteDemoRules).toHaveBeenCalled();
    expect(res.created.map((c) => c.key ?? c.code)).toEqual(['PAY-1', 'PAY-2', 'PF-7']);
  });
});
