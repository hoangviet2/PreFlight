import api, { route } from '@forge/api';

const TIMEOUT_MS = 10000;
const MAX_FILES = 50;
const MAX_BYTES = 300 * 1024;
const ORIGIN = 'https://api.bitbucket.org';

// route rejects '/' inside a parameter, so join one route per path segment.
const segments = (path, encode) =>
  path.split('/').map((s) => route`${encode ? encodeURIComponent(s) : s}`).reduce((a, s) => route`${a}/${s}`);

async function request(send, notFound, json = false) {
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    });
    const res = await Promise.race([send(), timeout]);
    if (res.status === 404) return { ok: false, status: 404, message: notFound };
    if (!res.ok) return { ok: false, status: res.status, message: `Bitbucket returned ${res.status}, partial check` };
    // Body is read here too, so a broken body is caught like any other failure.
    return { ok: true, res, body: await Promise.race([json ? res.json() : res.text(), timeout]) };
  } catch (e) {
    if (e.message === 'timeout') return { ok: false, message: 'Bitbucket did not respond in time, partial check' };
    return { ok: false, message: 'Could not reach Bitbucket, partial check' };
  } finally {
    clearTimeout(timer);
  }
}

// Returns route for a trusted `next` link, or null.
function nextRoute(next) {
  let url;
  try {
    url = new URL(next);
  } catch {
    return null;
  }
  if (url.origin !== ORIGIN || !url.pathname.startsWith('/2.0/repositories/')) return null;
  return route`/${segments(url.pathname.slice(1))}?${url.searchParams}`;
}

export async function getPullRequest(workspace, repo, prId) {
  const r = await request(
    () => api.asApp().requestBitbucket(route`/2.0/repositories/${workspace}/${repo}/pullrequests/${prId}`),
    'Pull request not found',
    true,
  );
  if (!r.ok) return r;
  const approvers = (r.body?.participants ?? []).filter((p) => p.approved).map((p) => p.user?.account_id);
  return { ok: true, sourceCommit: r.body?.source?.commit?.hash, approvers };
}

export async function getDiffstat(workspace, repo, prId) {
  const files = [];
  let send = () =>
    api.asApp().requestBitbucket(route`/2.0/repositories/${workspace}/${repo}/pullrequests/${prId}/diffstat`);
  for (;;) {
    const r = await request(send, 'Pull request not found', true);
    if (!r.ok) return r;
    const page = r.body;
    for (const v of page.values || []) {
      if (files.length === MAX_FILES) return { ok: true, files, partial: true };
      const path = v.status === 'removed' ? v.old?.path : v.new?.path;
      files.push({ path, status: v.status });
    }
    if (!page.next) break;
    const next = nextRoute(page.next);
    if (!next || files.length === MAX_FILES) return { ok: true, files, partial: true };
    send = () => api.asApp().requestBitbucket(route`${next}`);
  }
  return { ok: true, files, partial: false };
}

export async function getDiff(workspace, repo, prId) {
  const r = await request(
    () => api.asApp().requestBitbucket(route`/2.0/repositories/${workspace}/${repo}/pullrequests/${prId}/diff`),
    'Pull request not found',
  );
  if (!r.ok) return r;
  return { ok: true, text: r.body };
}

export async function getFileAtCommit(workspace, repo, commit, path) {
  const r = await request(
    () =>
      api.asApp().requestBitbucket(route`/2.0/repositories/${workspace}/${repo}/src/${commit}/${segments(path, true)}`),
    'File not found',
  );
  if (!r.ok) return r;
  const skipped = { ok: true, skipped: true, partial: true };
  if (Number(r.res.headers.get('content-length')) > MAX_BYTES) return skipped;
  if (Buffer.byteLength(r.body) > MAX_BYTES) return skipped;
  return { ok: true, text: r.body };
}

const commentInit = (method, raw) => ({
  method,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify({ content: { raw } }),
});

export async function postPrComment(workspace, repo, prId, raw) {
  const r = await request(
    () =>
      api
        .asApp()
        .requestBitbucket(route`/2.0/repositories/${workspace}/${repo}/pullrequests/${prId}/comments`, commentInit('POST', raw)),
    'Pull request not found',
    true,
  );
  if (!r.ok) return r;
  return { ok: true, id: r.body?.id };
}

export async function updatePrComment(workspace, repo, prId, commentId, raw) {
  const r = await request(
    () =>
      api
        .asApp()
        .requestBitbucket(
          route`/2.0/repositories/${workspace}/${repo}/pullrequests/${prId}/comments/${commentId}`,
          commentInit('PUT', raw),
        ),
    'Comment not found',
    true,
  );
  if (!r.ok) return r;
  return { ok: true, id: r.body?.id };
}
