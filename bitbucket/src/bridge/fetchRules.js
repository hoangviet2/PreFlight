import { fetch } from '@forge/api';
import { kvs } from '@forge/kvs';
import { sign, verify } from '../../../src/bridge/sign.js';

const TIMEOUT_MS = 10000;
const CACHE_KEY = 'bridged-rules';

async function cached(message) {
  let rules = [];
  try {
    rules = (await kvs.get(CACHE_KEY))?.rules ?? [];
  } catch {
    // Cache unavailable: fall back to no rules.
  }
  return { ok: false, rules, message };
}

// Bitbucket side: fetches approved rules from the Jira web trigger, caching the last good result.
export async function getBridgedRules() {
  const url = process.env.PREFLIGHT_BRIDGE_URL;
  const secret = process.env.PREFLIGHT_BRIDGE_SECRET;
  if (!url || !secret) return cached('Rules bridge not configured');
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    });
    const timestamp = String(Date.now());
    const res = await Promise.race([
      fetch(url, {
        method: 'GET',
        headers: { 'x-preflight-timestamp': timestamp, 'x-preflight-signature': sign(secret, timestamp, '') },
      }),
      timeout,
    ]);
    if (res.status !== 200) return cached('Rules may be stale');
    const body = await Promise.race([res.text(), timeout]);
    const ok = verify(
      secret,
      res.headers.get('x-preflight-timestamp'),
      body,
      res.headers.get('x-preflight-signature'),
    );
    if (!ok) return cached('Rules may be stale');
    const { rules } = JSON.parse(body);
    if (!Array.isArray(rules)) return cached('Rules may be stale');
    await kvs.set(CACHE_KEY, { rules, fetchedAt: new Date().toISOString() });
    return { ok: true, rules };
  } catch {
    return cached('Rules may be stale');
  } finally {
    clearTimeout(timer);
  }
}

// Bitbucket side: posts rule events to the Jira web trigger. Never throws.
export async function postRuleEvents(events) {
  const url = process.env.PREFLIGHT_BRIDGE_URL;
  const secret = process.env.PREFLIGHT_BRIDGE_SECRET;
  if (!url || !secret || !events?.length) return { ok: false };
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    });
    const timestamp = String(Date.now());
    const body = JSON.stringify({ events });
    const res = await Promise.race([
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-preflight-timestamp': timestamp,
          'x-preflight-signature': sign(secret, timestamp, body),
        },
        body,
      }),
      timeout,
    ]);
    return { ok: res.status === 200 };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}
