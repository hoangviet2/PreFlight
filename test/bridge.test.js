import { test, expect, vi, beforeEach } from 'vitest';

const fetch = vi.fn();
const store = new Map();
const secrets = new Map();
const listRules = vi.fn();
const getRuleByCode = vi.fn();
const getRuleById = vi.fn();
const addRuleEventOnce = vi.fn();
const requestBitbucket = vi.fn();
vi.mock('@forge/api', () => ({
  fetch,
  default: { asUser: () => ({ requestBitbucket }) },
  route: (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] ?? ''), ''),
}));
const owner = (permission) => requestBitbucket.mockResolvedValue({ ok: true, json: async () => ({ permission }) });
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k) => store.get(k),
    set: async (k, v) => void store.set(k, v),
    getSecret: async (k) => secrets.get(k),
    setSecret: async (k, v) => void secrets.set(k, v),
  },
}));
vi.mock('../src/db/rules.js', () => ({ listRules, getRuleByCode, getRuleById, addRuleEventOnce }));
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

const { sign, verify } = await import('../src/bridge/sign.js');
const { rulesWebtrigger } = await import('../src/bridge/webtrigger.js');
const { getBridgeConfig, getBridgedRules, postRuleEvents, NOT_CONNECTED } = await import('../bitbucket/src/bridge/fetchRules.js');
const settings = await import('../bitbucket/src/resolvers/bitbucket-settings.js');

const SECRET = 'test-secret';
const RULES = [{ id: 1, title: 'No raw SQL', ownerAccount: 'owner-1' }];
const SOURCES = [{ sourceType: 'incident', sourceRef: 'INC-1', url: 'https://example.atlassian.net/browse/INC-1' }];
const FULL = [{ ...RULES[0], targets: [{ pathGlob: 'src/**' }], sources: SOURCES }];

beforeEach(() => {
  fetch.mockReset();
  listRules.mockReset().mockResolvedValue(RULES);
  getRuleById.mockReset().mockImplementation(async (id) => FULL.find((r) => r.id === id) ?? null);
  getRuleByCode.mockReset().mockImplementation(async (code) => (code === 'PF-1' ? { id: 'r1', code } : null));
  addRuleEventOnce.mockReset().mockResolvedValue(true);
  store.clear();
  secrets.clear();
  process.env.PREFLIGHT_BRIDGE_SECRET = SECRET;
  process.env.PREFLIGHT_BRIDGE_URL = 'https://abc.hello.atlassian-dev.net/x1/xyz';
});

test('verify accepts a valid signature', () => {
  const now = Date.now();
  expect(verify(SECRET, String(now), 'body', sign(SECRET, String(now), 'body'), now)).toBe(true);
});

test('verify rejects tampered body, tampered signature, stale timestamp and missing secret', () => {
  const now = Date.now();
  const ts = String(now);
  const sig = sign(SECRET, ts, 'body');
  expect(verify(SECRET, ts, 'body!', sig, now)).toBe(false);
  expect(verify(SECRET, ts, 'body', sig.replace(/^./, sig[0] === 'a' ? 'b' : 'a'), now)).toBe(false);
  expect(verify(SECRET, ts, 'body', 'zz', now)).toBe(false);
  expect(verify(SECRET, ts, 'body', sig, now + 5 * 60 * 1000 + 1)).toBe(false);
  expect(verify('', ts, 'body', sig, now)).toBe(false);
  expect(verify(undefined, ts, 'body', sig, now)).toBe(false);
});

const req = (ts, sig) => ({ body: '', headers: { 'x-preflight-timestamp': [ts], 'x-preflight-signature': [sig] } });

test('webtrigger returns 401 without rules for bad, stale or missing signatures', async () => {
  const ts = String(Date.now());
  const stale = String(Date.now() - 6 * 60 * 1000);
  for (const r of [req(ts, sign('wrong', ts, '')), req(stale, sign(SECRET, stale, '')), { body: '', headers: {} }]) {
    const res = await rulesWebtrigger(r);
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain('No raw SQL');
  }
  expect(listRules).not.toHaveBeenCalled();
  expect(getRuleById).not.toHaveBeenCalled();
});

test('webtrigger returns 200 with a verifiable signed body including rule sources', async () => {
  const ts = String(Date.now());
  const res = await rulesWebtrigger(req(ts, sign(SECRET, ts, '')));
  expect(res.statusCode).toBe(200);
  expect(listRules).toHaveBeenCalledWith({ status: 'approved' });
  expect(getRuleById).toHaveBeenCalledWith(1);
  expect(JSON.parse(res.body)).toEqual({ rules: FULL });
  expect(JSON.parse(res.body).rules[0].ownerAccount).toBe('owner-1');
  expect(JSON.parse(res.body).rules[0].sources).toEqual(SOURCES);
  const h = res.headers;
  expect(verify(SECRET, h['x-preflight-timestamp'][0], res.body, h['x-preflight-signature'][0])).toBe(true);
});

test('webtrigger records Bitbucket contact only for a validly signed request', async () => {
  const ts = String(Date.now());
  expect((await rulesWebtrigger(req(ts, sign('wrong', ts, '')))).statusCode).toBe(401);
  expect(store.has('bitbucket-connected')).toBe(false);
  expect((await rulesWebtrigger(req(ts, sign(SECRET, ts, '')))).statusCode).toBe(200);
  expect(store.get('bitbucket-connected')).toBe(true);
});

test('webtrigger still answers 200 when recording Bitbucket contact fails', async () => {
  const { kvs } = await import('@forge/kvs');
  const set = vi.spyOn(kvs, 'set').mockRejectedValueOnce(new Error('kvs down'));
  const ts = String(Date.now());
  const res = await rulesWebtrigger(req(ts, sign(SECRET, ts, '')));
  expect(set).toHaveBeenCalledWith('bitbucket-connected', true);
  expect(res.statusCode).toBe(200);
  expect(JSON.parse(res.body)).toEqual({ rules: FULL });
  set.mockRestore();
});

test('webtrigger returns a generic 500 when the database fails', async () => {
  listRules.mockRejectedValue(new Error('db password leaked'));
  const ts = String(Date.now());
  const res = await rulesWebtrigger(req(ts, sign(SECRET, ts, '')));
  expect(res.statusCode).toBe(500);
  expect(res.body).not.toContain('leaked');
});

test('webtrigger leaves out rules that getRuleById no longer finds, keeping list order', async () => {
  listRules.mockResolvedValue([{ id: 2, title: 'Gone' }, ...RULES]);
  const ts = String(Date.now());
  const res = await rulesWebtrigger(req(ts, sign(SECRET, ts, '')));
  expect(res.statusCode).toBe(200);
  expect(getRuleById).toHaveBeenCalledWith(2);
  expect(JSON.parse(res.body)).toEqual({ rules: FULL });
});

test('webtrigger returns a generic 500 when getRuleById fails', async () => {
  getRuleById.mockRejectedValue(new Error('db password leaked'));
  const ts = String(Date.now());
  const res = await rulesWebtrigger(req(ts, sign(SECRET, ts, '')));
  expect(res.statusCode).toBe(500);
  expect(res.body).toBe('Could not load rules');
  expect(res.body).not.toContain('leaked');
});

const signedRes = (body, secret = SECRET) => {
  const ts = String(Date.now());
  return {
    status: 200,
    headers: new Headers({ 'x-preflight-timestamp': ts, 'x-preflight-signature': sign(secret, ts, body) }),
    text: async () => body,
  };
};

test('getBridgedRules signs the request and caches on success', async () => {
  fetch.mockResolvedValue(signedRes(JSON.stringify({ rules: RULES })));
  expect(await getBridgedRules()).toEqual({ ok: true, rules: RULES });
  const [url, opts] = fetch.mock.calls[0];
  expect(url).toBe(process.env.PREFLIGHT_BRIDGE_URL);
  expect(verify(SECRET, opts.headers['x-preflight-timestamp'], '', opts.headers['x-preflight-signature'])).toBe(true);
  expect(store.get('bridged-rules').rules).toEqual(RULES);
  expect(store.get('bridged-rules').fetchedAt).toBeTruthy();
});

test('getBridgedRules returns cached rules with stale message on fetch error and bad signature', async () => {
  store.set('bridged-rules', { rules: RULES, fetchedAt: 'x' });
  fetch.mockRejectedValue(new Error('boom'));
  expect(await getBridgedRules()).toEqual({ ok: false, rules: RULES, message: 'Rules may be stale' });
  fetch.mockReset().mockResolvedValue(signedRes(JSON.stringify({ rules: [] }), 'wrong'));
  expect(await getBridgedRules()).toEqual({ ok: false, rules: RULES, message: 'Rules may be stale' });
  fetch.mockReset().mockResolvedValue({ status: 401, headers: new Headers(), text: async () => '' });
  expect(await getBridgedRules()).toEqual({ ok: false, rules: RULES, message: 'Rules may be stale' });
});

test('getBridgedRules reports not configured when env vars are missing', async () => {
  delete process.env.PREFLIGHT_BRIDGE_URL;
  expect(await getBridgedRules()).toEqual({ ok: false, rules: [], message: NOT_CONNECTED });
  process.env.PREFLIGHT_BRIDGE_URL = 'https://x';
  delete process.env.PREFLIGHT_BRIDGE_SECRET;
  expect(await getBridgedRules()).toEqual({ ok: false, rules: [], message: NOT_CONNECTED });
  expect(fetch).not.toHaveBeenCalled();
});

const post = (body, secret = SECRET) => {
  const ts = String(Date.now());
  return { method: 'POST', body, headers: { 'x-preflight-timestamp': [ts], 'x-preflight-signature': [sign(secret, ts, body)] } };
};
const ev = (extra = {}) => ({ ruleCode: 'PF-1', type: 'hit', ref: '{repo}/pr/7@abc', ...extra });

test('POST with a bad signature is 401', async () => {
  const res = await rulesWebtrigger(post(JSON.stringify({ events: [ev()] }), 'wrong'));
  expect(res.statusCode).toBe(401);
  expect(addRuleEventOnce).not.toHaveBeenCalled();
  expect(listRules).not.toHaveBeenCalled();
  expect(getRuleById).not.toHaveBeenCalled();
});

test('POST rejects invalid bodies with 400 and no insert', async () => {
  const bad = [
    'not json',
    JSON.stringify({}),
    JSON.stringify({ events: [] }),
    JSON.stringify({ events: Array.from({ length: 51 }, () => ev()) }),
    JSON.stringify({ events: [ev(), ev({ type: 'near_miss' })] }),
    JSON.stringify({ events: [ev({ ref: 'x'.repeat(201) })] }),
    JSON.stringify({ events: [ev({ ref: '' })] }),
    JSON.stringify({ events: [ev({ ruleCode: 'x'.repeat(65) })] }),
    JSON.stringify({ events: [ev({ ruleCode: 5 })] }),
    JSON.stringify({ events: [null] }),
  ];
  for (const body of bad) expect((await rulesWebtrigger(post(body))).statusCode).toBe(400);
  expect(addRuleEventOnce).not.toHaveBeenCalled();
});

test('POST stores events as system, skips unknown codes and returns signed { inserted }', async () => {
  const body = JSON.stringify({ events: [ev({ actorType: 'ai', actorId: 'evil', extra: 1 }), ev({ ruleCode: 'NOPE' })] });
  const res = await rulesWebtrigger(post(body));
  expect(res.statusCode).toBe(200);
  expect(JSON.parse(res.body)).toEqual({ inserted: 1 });
  expect(addRuleEventOnce).toHaveBeenCalledTimes(1);
  expect(addRuleEventOnce).toHaveBeenCalledWith({ ruleId: 'r1', type: 'hit', actorType: 'system', actorId: null, ref: '{repo}/pr/7@abc' });
  const h = res.headers;
  expect(verify(SECRET, h['x-preflight-timestamp'][0], res.body, h['x-preflight-signature'][0])).toBe(true);
  expect(listRules).not.toHaveBeenCalled();
  expect(getRuleById).not.toHaveBeenCalled();
});

test('POST returns a generic 500 when the database fails', async () => {
  addRuleEventOnce.mockRejectedValue(new Error('db password leaked'));
  const res = await rulesWebtrigger(post(JSON.stringify({ events: [ev()] })));
  expect(res.statusCode).toBe(500);
  expect(res.body).not.toContain('leaked');
});

test('GET with method set still returns rules', async () => {
  const ts = String(Date.now());
  const res = await rulesWebtrigger({ ...req(ts, sign(SECRET, ts, '')), method: 'GET' });
  expect(JSON.parse(res.body)).toEqual({ rules: FULL });
});

test('postRuleEvents sends a signed POST and never throws', async () => {
  fetch.mockResolvedValue({ status: 200 });
  expect(await postRuleEvents([ev()])).toEqual({ ok: true });
  const [url, opts] = fetch.mock.calls[0];
  expect(url).toBe(process.env.PREFLIGHT_BRIDGE_URL);
  expect(opts.method).toBe('POST');
  expect(JSON.parse(opts.body)).toEqual({ events: [ev()] });
  expect(verify(SECRET, opts.headers['x-preflight-timestamp'], opts.body, opts.headers['x-preflight-signature'])).toBe(true);
  fetch.mockReset().mockRejectedValue(new Error('boom'));
  expect(await postRuleEvents([ev()])).toEqual({ ok: false });
  fetch.mockReset();
  expect(await postRuleEvents([])).toEqual({ ok: false });
  delete process.env.PREFLIGHT_BRIDGE_URL;
  expect(await postRuleEvents([ev()])).toEqual({ ok: false });
  expect(fetch).not.toHaveBeenCalled();
});

test('webtrigger uses the stored secret, and the env secret only when none is stored', async () => {
  const ts = String(Date.now());
  secrets.set('bridge-secret', 'stored');
  expect((await rulesWebtrigger(req(ts, sign('stored', ts, '')))).statusCode).toBe(200);
  expect((await rulesWebtrigger(req(ts, sign(SECRET, ts, '')))).statusCode).toBe(401);
  secrets.clear();
  expect((await rulesWebtrigger(req(ts, sign(SECRET, ts, '')))).statusCode).toBe(200);
});

test('validateBridgeUrl accepts only https web trigger hosts', () => {
  expect(settings.validateBridgeUrl('https://abc.hello.atlassian-dev.net/x/y')).toBe(true);
  for (const bad of [
    'http://abc.hello.atlassian-dev.net/x',
    'https://evil.com',
    'https://hello.atlassian-dev.net.evil.com',
    'https://u:p@x.hello.atlassian-dev.net',
    'https://x.hello.atlassian-dev.net:8443/x',
    'not a url',
  ]) {
    expect(settings.validateBridgeUrl(bad), bad).toBe(false);
  }
});

test('bridge config prefers storage, falls back to env, and getBridgedRules fetches the stored URL', async () => {
  expect(await getBridgeConfig()).toEqual({ url: process.env.PREFLIGHT_BRIDGE_URL, secret: SECRET });
  store.set('bridge-url', 'https://stored.hello.atlassian-dev.net/x');
  expect(await getBridgeConfig()).toEqual({ url: process.env.PREFLIGHT_BRIDGE_URL, secret: SECRET });
  secrets.set('bridge-secret', 'stored');
  expect(await getBridgeConfig()).toEqual({ url: 'https://stored.hello.atlassian-dev.net/x', secret: 'stored' });
  fetch.mockResolvedValue(signedRes(JSON.stringify({ rules: RULES }), 'stored'));
  expect(await getBridgedRules()).toEqual({ ok: true, rules: RULES });
  expect(fetch.mock.calls[0][0]).toBe('https://stored.hello.atlassian-dev.net/x');
});

test('settings save validates input and get never returns the secret', async () => {
  const { handler } = settings;
  const context = { extension: { workspace: { uuid: '{ws}' } } };
  owner('owner');
  expect(await handler.getSettings({})).toEqual({ url: null, secretSet: false });
  expect((await handler.saveSettings({ context, payload: { url: 'https://evil.com', secret: 's' } })).error).toBeTruthy();
  expect((await handler.saveSettings({ context, payload: { url: 'https://a.hello.atlassian-dev.net/x', secret: '' } })).error).toBeTruthy();
  expect((await handler.saveSettings({ context, payload: { url: 'https://a.hello.atlassian-dev.net/x', secret: 'x'.repeat(257) } })).error).toBeTruthy();
  expect(store.size + secrets.size).toBe(0);
  const saved = await handler.saveSettings({ context, payload: { url: 'https://a.hello.atlassian-dev.net/x', secret: 'topsecret' } });
  const got = await handler.getSettings({});
  expect(got).toEqual({ url: 'https://a.hello.atlassian-dev.net/x', secretSet: true });
  expect(saved).toEqual(got);
  expect(JSON.stringify(got)).not.toContain('topsecret');
  expect(secrets.get('bridge-secret')).toBe('topsecret');
});

test('settings save rejects non-admins and writes nothing', async () => {
  const context = { extension: { workspace: { uuid: '{ws}' } } };
  owner('member');
  const payload = { url: 'https://a.hello.atlassian-dev.net/x', secret: 's' };
  expect((await settings.handler.saveSettings({ context, payload })).error).toMatch(/admins/);
  expect((await settings.handler.saveSettings({ context: {}, payload })).error).toMatch(/admins/);
  requestBitbucket.mockResolvedValue({ ok: false });
  expect((await settings.handler.saveSettings({ context, payload })).error).toMatch(/admins/);
  expect(store.size + secrets.size).toBe(0);
  expect(String(requestBitbucket.mock.calls[0][0])).toBe('/2.0/user/workspaces/{ws}/permission');
});
