import { test, expect, vi, beforeEach } from 'vitest';

const fetch = vi.fn();
const store = new Map();
const listRules = vi.fn();
vi.mock('@forge/api', () => ({ fetch }));
vi.mock('@forge/kvs', () => ({
  kvs: { get: async (k) => store.get(k), set: async (k, v) => void store.set(k, v) },
}));
vi.mock('../src/db/rules.js', () => ({ listRules }));

const { sign, verify } = await import('../src/bridge/sign.js');
const { rulesWebtrigger } = await import('../src/bridge/webtrigger.js');
const { getBridgedRules } = await import('../bitbucket/src/bridge/fetchRules.js');

const SECRET = 'test-secret';
const RULES = [{ id: 1, title: 'No raw SQL' }];

beforeEach(() => {
  fetch.mockReset();
  listRules.mockReset().mockResolvedValue(RULES);
  store.clear();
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
});

test('webtrigger returns 200 with a verifiable signed body', async () => {
  const ts = String(Date.now());
  const res = await rulesWebtrigger(req(ts, sign(SECRET, ts, '')));
  expect(res.statusCode).toBe(200);
  expect(listRules).toHaveBeenCalledWith({ status: 'approved' });
  expect(JSON.parse(res.body)).toEqual({ rules: RULES });
  const h = res.headers;
  expect(verify(SECRET, h['x-preflight-timestamp'][0], res.body, h['x-preflight-signature'][0])).toBe(true);
});

test('webtrigger returns a generic 500 when the database fails', async () => {
  listRules.mockRejectedValue(new Error('db password leaked'));
  const ts = String(Date.now());
  const res = await rulesWebtrigger(req(ts, sign(SECRET, ts, '')));
  expect(res.statusCode).toBe(500);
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
  expect(await getBridgedRules()).toEqual({ ok: false, rules: [], message: 'Rules bridge not configured' });
  process.env.PREFLIGHT_BRIDGE_URL = 'https://x';
  delete process.env.PREFLIGHT_BRIDGE_SECRET;
  expect(await getBridgedRules()).toEqual({ ok: false, rules: [], message: 'Rules bridge not configured' });
  expect(fetch).not.toHaveBeenCalled();
});
