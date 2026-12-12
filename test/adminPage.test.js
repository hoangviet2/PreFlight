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
const requestConfluence = vi.fn();
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira, requestConfluence }) },
  route: (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] === undefined ? '' : encodeURIComponent(v[i])), ''),
}));

vi.mock('../src/graph/publish.js', () => ({ getPublishError: vi.fn(async () => null), hasConnection: vi.fn(async () => true) }));
const { getPublishError, hasConnection } = await import('../src/graph/publish.js');
const db = await import('../src/db/rules.js');
const { handler, pageAction } = await import('../src/resolvers/jira-admin-page.js');
const context = { accountId: 'me', localId: 'ari:cloud:ecosystem::extension/app1/env1/static/jira-admin-page' };
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const project = { key: 'PAY', name: 'Pay', issueTypes: [{ id: '1', name: 'Bug' }, { id: '2', name: 'Task' }, { id: '3', name: 'Sub', subtask: true }] };

// Routes fake Jira by path; `issues` is what JQL search returns, `onCreate` answers POST /issue, `failDelete` gets a 403.
function jira({ admin = true, issues = [], onCreate, failDelete } = {}) {
  let n = 0;
  requestJira.mockImplementation(async (path, init) => {
    if (path.includes('mypermissions')) return reply({ permissions: { ADMINISTER: { havePermission: admin } } });
    if (path.includes('project/search')) return reply({ values: [project] });
    if (path.includes('search/jql')) return reply({ issues });
    if (init?.method === 'DELETE') return failDelete && path.endsWith(failDelete) ? reply({}, 403) : reply(null, 204);
    if (init?.method === 'POST') return onCreate ? onCreate(++n) : reply({ key: `PAY-${++n}` });
    throw new Error(`unexpected ${path}`);
  });
}
const creates = () => requestJira.mock.calls.filter(([, init]) => init?.method === 'POST');

// Fake Confluence: `pages` is what the label search returns (a page's `body` is served by GET /pages/{id}); `space` null means no space.
function confluence({ pages = [], space = { id: 's1' }, failDelete } = {}) {
  let n = 0;
  requestConfluence.mockImplementation(async (path, init) => {
    if (path.includes('/spaces')) return reply({ results: space ? [space] : [] });
    if (path.includes('content/search')) return reply({ results: pages.map(({ id, title }) => ({ id, title })) });
    if (path.includes('body-format=storage')) {
      const page = pages.find((p) => path.includes(`/pages/${p.id}?`));
      return reply({ id: page.id, body: { storage: { value: page.body ?? '' } }, version: { number: 4 } });
    }
    if (init?.method === 'PUT') return reply({});
    if (init?.method === 'DELETE') return path.endsWith(failDelete) ? reply({}, 403) : reply(null, 204);
    if (path.endsWith('/label')) return reply({});
    if (path.endsWith('/pages')) return reply({ id: `${++n}` });
    throw new Error(`unexpected ${path}`);
  });
}
const pageCreates = () => requestConfluence.mock.calls.filter(([p]) => p.endsWith('/pages'));
const pageUpdates = () => requestConfluence.mock.calls.filter(([, i]) => i?.method === 'PUT');
const TITLES = ['Postmortem — Double charge, Oct 2026', 'Postmortem — Provider timeouts, Sep 2026', 'Postmortem — JPY refunds, Nov 2026'];
const linked = (key) => `<p>Linked issue: <a href="/browse/${key}">${key}</a></p><p>x</p>`;

beforeEach(() => {
  vi.clearAllMocks();
  requestConfluence.mockRejectedValue(new Error('missing scope'));
});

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
    expect(db.createRule).toHaveBeenCalledWith(expect.objectContaining({ code: 'PF-7', status: 'draft', isDemo: true, ownerAccount: 'me' }));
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

  test('getGraphStatus returns the saved failure or null and whether a connection exists, admins only', async () => {
    jira();
    expect(await handler.getGraphStatus({ context })).toEqual({ failure: null, noConnection: false });
    getPublishError.mockResolvedValueOnce({ message: 'boom', at: 't' });
    hasConnection.mockResolvedValueOnce(false);
    expect(await handler.getGraphStatus({ context })).toEqual({ failure: { message: 'boom', at: 't' }, noConnection: true });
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

  test('remove reports a 403 issue delete as a missing Delete issues permission and keeps going', async () => {
    jira({ issues: [{ key: 'PAY-1' }, { key: 'PAY-2' }], failDelete: '/PAY-2' });
    const res = await handler.removeDemoData({ context });
    expect(res.failed).toContainEqual({ item: 'PAY-2', error: 'You need the Delete issues permission in PAY' });
    expect(res.created.map((c) => c.key ?? c.code)).toEqual(['PAY-1', 'PF-7']);
    expect(db.deleteDemoRules).toHaveBeenCalled();
  });

  test('load with Confluence creates 3 labelled postmortems linked to issues and no rules', async () => {
    jira();
    confluence();
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(res.confluence).toBeUndefined();
    expect(res.failed).toEqual([]);
    expect(res.created.filter((c) => c.kind === 'page')).toHaveLength(3);
    expect(db.createRule).not.toHaveBeenCalled();
    const bodies = pageCreates().map(([, i]) => JSON.parse(i.body));
    expect(bodies[0]).toMatchObject({ spaceId: 's1', title: 'Postmortem — Double charge, Oct 2026' });
    expect(bodies.map((b) => b.body.value.match(/href="\/browse\/(PAY-\d)"/)[1])).toEqual(['PAY-1', 'PAY-2', 'PAY-3']);
    const labels = requestConfluence.mock.calls.filter(([p]) => p.endsWith('/label'));
    expect(labels).toHaveLength(3);
    expect(JSON.parse(labels[0][1].body).map((l) => l.name)).toEqual(['postmortem', 'preflight-demo']);
  });

  test('pageAction skips only a page already linked to the key', () => {
    expect(pageAction(linked('PAY-1'), 'PAY-1')).toBe('skip');
    expect(pageAction(linked('DESIGN-8'), 'PAY-1')).toBe('update');
    expect(pageAction('<p>no link</p>', 'PAY-1')).toBe('update');
    expect(pageAction('', 'PAY-1')).toBe('update');
    expect(pageAction(undefined, 'PAY-1')).toBe('update');
  });

  test('second load with existing pages skips them and creates none', async () => {
    jira({ issues: [{ key: 'PAY-9' }] });
    confluence({ pages: TITLES.map((title, i) => ({ id: `${i}`, title, body: linked('PAY-9') })) });
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(pageCreates()).toHaveLength(0);
    expect(pageUpdates()).toHaveLength(0);
    expect(res.skipped.filter((s) => s.kind === 'page')).toHaveLength(3);
    expect(res.updated).toEqual([]);
    expect(db.createRule).not.toHaveBeenCalled();
  });

  test('load into another project re-points existing pages to its issues', async () => {
    jira();
    confluence({ pages: TITLES.map((title, i) => ({ id: `${i}`, title, body: linked('DESIGN-8') })) });
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(res.confluence).toBeUndefined();
    expect(pageCreates()).toHaveLength(0);
    expect(res.updated).toEqual(TITLES.map((key) => ({ kind: 'page', key })));
    expect(res.skipped.filter((s) => s.kind === 'page')).toHaveLength(0);
    const puts = pageUpdates();
    expect(puts.map(([p]) => p)).toEqual(['/wiki/api/v2/pages/0', '/wiki/api/v2/pages/1', '/wiki/api/v2/pages/2']);
    const bodies = puts.map(([, i]) => JSON.parse(i.body));
    expect(bodies[0]).toMatchObject({ id: '0', status: 'current', title: TITLES[0], version: { number: 5 } });
    expect(bodies.map((b) => b.body.value.match(/href="\/browse\/(PAY-\d)"/)[1])).toEqual(['PAY-1', 'PAY-2', 'PAY-3']);
    expect(bodies.every((b) => b.version.number === 5)).toBe(true);
    expect(requestConfluence.mock.calls.filter(([p]) => p.endsWith('/label'))).toHaveLength(0);
  });

  test('no Confluence space: message, issues still created, 3 pre-made rules', async () => {
    jira();
    confluence({ space: null });
    db.getRuleByCode.mockResolvedValue(null);
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(res.confluence).toMatch(/no Confluence space/);
    expect(res.created.filter((c) => c.kind === 'issue')).toHaveLength(4);
    expect(res.created.filter((c) => c.kind === 'rule').map((c) => c.note)).toEqual(['pre-made', 'pre-made', 'pre-made']);
    expect(db.createRule).toHaveBeenCalledTimes(3);
  });

  test('Confluence call throwing also falls back to pre-made rules', async () => {
    jira();
    db.getRuleByCode.mockResolvedValue(null);
    const res = await handler.loadDemoData({ payload: { projectKey: 'PAY' }, context });
    expect(res.confluence).toBe('missing scope');
    expect(db.createRule).toHaveBeenCalledTimes(3);
  });

  test('remove deletes demo pages, reports a failed page, still removes issues and rules', async () => {
    jira({ issues: [{ key: 'PAY-1' }] });
    const [a, b] = ['Postmortem — Double charge, Oct 2026', 'Postmortem — JPY refunds, Nov 2026'];
    confluence({ pages: [{ id: '10', title: a }, { id: '11', title: b }, { id: '12', title: 'Hand-labelled page' }], failDelete: '/11' });
    const res = await handler.removeDemoData({ context });
    const search = requestConfluence.mock.calls.find(([p]) => p.includes('content/search'))[0];
    expect(decodeURIComponent(search)).toContain('label = "preflight-demo"');
    expect(res.created.map((c) => c.key ?? c.code)).toEqual([a, 'PAY-1', 'PF-7']);
    expect(res.failed).toEqual([{ item: b, error: 'Confluence returned 403' }]);
    const deleted = requestConfluence.mock.calls.filter(([, i]) => i?.method === 'DELETE').map(([p]) => p);
    expect(deleted).toEqual(['/wiki/api/v2/pages/10', '/wiki/api/v2/pages/11']);
    expect(db.deleteDemoRules).toHaveBeenCalled();
  });

  test('remove reports a Confluence failure as one item', async () => {
    jira({ issues: [] });
    const res = await handler.removeDemoData({ context });
    expect(res.failed).toEqual([{ item: 'Confluence pages', error: 'missing scope' }]);
    expect(db.deleteDemoRules).toHaveBeenCalled();
  });
});
