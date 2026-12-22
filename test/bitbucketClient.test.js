import { test, expect, vi, beforeEach } from 'vitest';

const requestBitbucket = vi.fn();
vi.mock('@forge/api', async (orig) => ({
  ...(await orig()),
  default: { asApp: () => ({ requestBitbucket }) },
}));

const { getPullRequest, getDiffstat, getDiff, getFileAtCommit, postPrComment, updatePrComment } = await import('../bitbucket/src/bitbucket/client.js');

const res = (body, { status = 200, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(headers),
  json: async () => body,
  text: async () => body,
});
const files = (from, n) => Array.from({ length: n }, (_, i) => ({ status: 'modified', new: { path: `f${from + i}.js` } }));

beforeEach(() => {
  requestBitbucket.mockReset();
});

test('getPullRequest returns the source commit hash and approvers', async () => {
  const participants = [
    { approved: true, user: { account_id: 'a1' } },
    { approved: false, user: { account_id: 'a2' } },
  ];
  requestBitbucket.mockResolvedValue(res({ source: { commit: { hash: 'abc123' } }, participants }));
  expect(await getPullRequest('ws', 'repo', 7)).toEqual({ ok: true, sourceCommit: 'abc123', approvers: ['a1'] });
  expect(requestBitbucket.mock.calls[0][0].value).toBe('/2.0/repositories/ws/repo/pullrequests/7');
});

test('getDiffstat follows next and caps at 50 files', async () => {
  requestBitbucket
    .mockResolvedValueOnce(res({ values: files(0, 30), next: 'https://api.bitbucket.org/2.0/repositories/ws/repo/pullrequests/7/diffstat?page=2' }))
    .mockResolvedValueOnce(res({ values: files(30, 30) }));
  const r = await getDiffstat('ws', 'repo', 7);
  expect(r.ok).toBe(true);
  expect(r.files.length).toBe(50);
  expect(r.partial).toBe(true);
  expect(requestBitbucket.mock.calls[1][0].value).toBe('/2.0/repositories/ws/repo/pullrequests/7/diffstat?page=2');
});

test('getDiffstat uses old.path for removed files and stops on a foreign next link', async () => {
  requestBitbucket.mockResolvedValueOnce(
    res({ values: [{ status: 'removed', old: { path: 'gone.js' }, new: null }], next: 'https://evil.example/2.0/repositories/x' }),
  );
  expect(await getDiffstat('ws', 'repo', 7)).toEqual({ ok: true, files: [{ path: 'gone.js', status: 'removed' }], partial: true });
  expect(requestBitbucket).toHaveBeenCalledTimes(1);
});

test('getDiff returns the text', async () => {
  requestBitbucket.mockResolvedValue(res('diff --git a b'));
  expect(await getDiff('ws', 'repo', 7)).toEqual({ ok: true, text: 'diff --git a b' });
});

test('getFileAtCommit encodes each path segment', async () => {
  requestBitbucket.mockResolvedValue(res('content'));
  expect(await getFileAtCommit('ws', 'repo', 'abc', 'src/my file.js')).toEqual({ ok: true, text: 'content' });
  expect(requestBitbucket.mock.calls[0][0].value).toBe('/2.0/repositories/ws/repo/src/abc/src/my%20file.js');
});

test('getFileAtCommit skips files over 300 KB', async () => {
  requestBitbucket.mockResolvedValue(res('x', { headers: { 'content-length': '307201' } }));
  expect(await getFileAtCommit('ws', 'repo', 'abc', 'big.js')).toEqual({ ok: true, skipped: true, partial: true });
  requestBitbucket.mockResolvedValue(res('x'.repeat(307201)));
  expect(await getFileAtCommit('ws', 'repo', 'abc', 'big.js')).toEqual({ ok: true, skipped: true, partial: true });
});

test('getFileAtCommit rejects path traversal without throwing', async () => {
  const r = await getFileAtCommit('ws', 'repo', 'abc', '../secret');
  expect(r.ok).toBe(false);
  expect(requestBitbucket).not.toHaveBeenCalled();
});

test('a 404 returns a friendly not-found result', async () => {
  requestBitbucket.mockResolvedValue(res(null, { status: 404 }));
  expect(await getPullRequest('ws', 'repo', 7)).toEqual({ ok: false, status: 404, message: 'Pull request not found' });
});

test('a network error returns ok: false', async () => {
  requestBitbucket.mockRejectedValue(new Error('ECONNRESET'));
  expect((await getDiff('ws', 'repo', 7)).ok).toBe(false);
});

test('a request that never resolves times out', async () => {
  vi.useFakeTimers();
  requestBitbucket.mockReturnValue(new Promise(() => {}));
  const p = getDiff('ws', 'repo', 7);
  await vi.advanceTimersByTimeAsync(10000);
  const r = await p;
  vi.useRealTimers();
  expect(r.ok).toBe(false);
  expect(r.message).toContain('did not respond in time');
});

test('postPrComment POSTs the raw markdown and returns the new id', async () => {
  requestBitbucket.mockResolvedValue(res({ id: 42 }, { status: 201 }));
  expect(await postPrComment('ws', 'repo', 7, '**Preflight**')).toEqual({ ok: true, id: 42 });
  const [r, init] = requestBitbucket.mock.calls[0];
  expect(r.value).toBe('/2.0/repositories/ws/repo/pullrequests/7/comments');
  expect(init.method).toBe('POST');
  expect(init.body).toBe('{"content":{"raw":"**Preflight**"}}');
});

test('updatePrComment PUTs the stored comment; a 404 comes back with its status', async () => {
  requestBitbucket.mockResolvedValue(res({ id: 42 }));
  expect(await updatePrComment('ws', 'repo', 7, 42, 'x')).toEqual({ ok: true, id: 42 });
  const [r, init] = requestBitbucket.mock.calls[0];
  expect(r.value).toBe('/2.0/repositories/ws/repo/pullrequests/7/comments/42');
  expect(init.method).toBe('PUT');
  expect(init.body).toBe('{"content":{"raw":"x"}}');
  requestBitbucket.mockResolvedValue(res(null, { status: 404 }));
  expect(await updatePrComment('ws', 'repo', 7, 42, 'x')).toMatchObject({ ok: false, status: 404 });
});
